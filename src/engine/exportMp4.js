import { ArrayBufferTarget, Muxer } from 'mp4-muxer'
import { audioGainAt, bedOffset, normalizeAudioSettings } from '../lib/audio'
import { canEncodeAac, decodeAudioFile, encodeAacBed, renderBed } from './audio'
import { CompositionRenderer } from './renderer'

const CODECS = ['avc1.640028', 'avc1.4D0028', 'avc1.42E028']
const BITRATE = 9_000_000

const MP4_RECORDER_TYPES = [
  'video/mp4;codecs=avc1.42E01E',
  'video/mp4;codecs=avc1',
  'video/mp4',
]
const WEBM_RECORDER_TYPES = [
  'video/webm;codecs=vp9',
  'video/webm;codecs=vp8',
  'video/webm',
]
// A music bed needs a recorder that names the audio codec; a generic container
// could quietly drop the track, which is worse than refusing.
const MP4_AUDIO_RECORDER_TYPES = [
  'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
  'video/mp4;codecs=avc1,mp4a.40.2',
]
const WEBM_AUDIO_RECORDER_TYPES = [
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
]

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function pickCodec(width, height, fps) {
  if (typeof window === 'undefined' || !('VideoEncoder' in window)) return null
  for (const codec of CODECS) {
    try {
      const support = await window.VideoEncoder.isConfigSupported({
        codec,
        width,
        height,
        bitrate: BITRATE,
        framerate: fps,
      })
      if (support?.supported) return codec
    } catch {
      // Try the next profile.
    }
  }
  return null
}

function pickRecorder({ audio = false } = {}) {
  if (typeof MediaRecorder === 'undefined') return null
  const mp4 = audio ? MP4_AUDIO_RECORDER_TYPES : MP4_RECORDER_TYPES
  const webm = audio ? WEBM_AUDIO_RECORDER_TYPES : WEBM_RECORDER_TYPES
  for (const mime of mp4) {
    if (MediaRecorder.isTypeSupported(mime)) return { mimeType: mime, extension: 'mp4' }
  }
  for (const mime of webm) {
    if (MediaRecorder.isTypeSupported(mime)) return { mimeType: mime, extension: 'webm' }
  }
  return null
}

/*
 * What this browser can actually produce. WebCodecs gives a clean MP4; Safari
 * and some mobile browsers only expose MP4 through MediaRecorder, and anything
 * older falls back to WebM or an honest "unsupported" message.
 */
export function getExportCapability() {
  if (typeof window === 'undefined') {
    return { supported: true, mp4: true, path: 'webcodecs', extension: 'mp4' }
  }
  if ('VideoEncoder' in window) {
    return { supported: true, mp4: true, path: 'webcodecs', extension: 'mp4' }
  }
  const recorder = pickRecorder()
  if (!recorder) return { supported: false, mp4: false, path: null, extension: null }
  return {
    supported: true,
    mp4: recorder.extension === 'mp4',
    path: 'recorder',
    extension: recorder.extension,
    mimeType: recorder.mimeType,
  }
}

async function encodeMp4({ renderer, manifest, codec, audioFile, onProgress, signal }) {
  const { width, height, fps, duration } = manifest

  // Mix the bed first, at exactly the take's length, so the muxer knows its
  // audio track from the start and an audio failure stops the export before
  // minutes of frames are encoded.
  let bed = null
  if (manifest.audio) {
    if (!audioFile) throw new Error('The music track could not be found. Add it again.')
    const decoded = await decodeAudioFile(audioFile)
    bed = await renderBed({ buffer: decoded, descriptor: manifest.audio, duration })
  }

  const muxer = new Muxer({
    target: new ArrayBufferTarget(),
    video: { codec: 'avc', width, height, frameRate: fps },
    ...(bed
      ? {
          audio: {
            codec: 'aac',
            numberOfChannels: bed.numberOfChannels,
            sampleRate: bed.sampleRate,
          },
        }
      : {}),
    fastStart: 'in-memory',
  })

  if (bed) {
    await encodeAacBed({ buffer: bed, muxer, signal })
  }

  let encoderFailure = null
  const encoder = new VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error: (error) => {
      encoderFailure = error
    },
  })
  encoder.configure({
    codec,
    width,
    height,
    bitrate: BITRATE,
    framerate: fps,
  })

  const totalFrames = Math.round(duration * fps)
  let frameIndex = 0

  // Deterministic render: every output frame asks the clips for the exact time
  // it represents. Playback speed, tab throttling and encoder backpressure can
  // no longer shift the picture against the timeline.
  renderer.pause()
  await renderer.seekTo(0, { force: true })
  await wait(140)

  while (frameIndex < totalFrames) {
    if (signal?.aborted) throw new DOMException('Export cancelled.', 'AbortError')
    if (encoderFailure) throw new Error('The video encoder stopped unexpectedly.')

    const t = Math.min(frameIndex / fps, duration - 0.001)
    await renderer.seekTo(t)
    renderer.draw(t)
    const frame = new VideoFrame(renderer.canvas, {
      timestamp: Math.round((frameIndex * 1e6) / fps),
      duration: Math.round(1e6 / fps),
    })
    encoder.encode(frame, { keyFrame: frameIndex % (fps * 2) === 0 })
    frame.close()
    frameIndex += 1

    if (encoder.encodeQueueSize > 10) await wait(8)
    onProgress?.(frameIndex / totalFrames)
  }

  onProgress?.(1)
  await encoder.flush()
  encoder.close()
  muxer.finalize()

  return {
    blob: new Blob([muxer.target.buffer], { type: 'video/mp4' }),
    extension: 'mp4',
  }
}

async function recordStream({
  renderer,
  manifest,
  mimeType,
  extension,
  audioFile,
  onProgress,
  signal,
}) {
  const { fps, duration } = manifest
  if (typeof MediaRecorder === 'undefined') {
    throw new Error('This browser cannot encode video. Use Chrome or Edge for MP4 export.')
  }

  let audio = null
  if (manifest.audio) {
    if (!audioFile) throw new Error('The music track could not be found. Add it again.')
    const buffer = await decodeAudioFile(audioFile)
    const Ctor =
      typeof window === 'undefined'
        ? null
        : window.AudioContext || window.webkitAudioContext
    if (!Ctor) throw new Error('This browser cannot play audio.')
    const context = new Ctor()
    const destination = context.createMediaStreamDestination()
    const gain = context.createGain()
    gain.connect(destination)
    const settings = normalizeAudioSettings(manifest.audio, buffer.duration, duration)
    const source = context.createBufferSource()
    source.buffer = buffer
    if (settings.loop) {
      source.loop = true
      source.loopStart = settings.trimStart
      source.loopEnd = buffer.duration
    }
    source.connect(gain)
    audio = { context, destination, gain, source, buffer }
  }

  const videoStream = renderer.canvas.captureStream(fps)
  const stream = audio
    ? new MediaStream([
        ...videoStream.getVideoTracks(),
        ...audio.destination.stream.getAudioTracks(),
      ])
    : videoStream

  const chunks = []
  const recorder = new MediaRecorder(stream, {
    mimeType,
    videoBitsPerSecond: BITRATE,
    audioBitsPerSecond: 192_000,
  })
  recorder.ondataavailable = (event) => {
    if (event.data?.size) chunks.push(event.data)
  }
  const stopped = new Promise((resolve) => {
    recorder.onstop = resolve
  })

  renderer.startAt(0)
  await wait(220)
  recorder.start(200)

  if (audio) {
    await audio.context.resume().catch(() => {})
    audio.gain.gain.value = audioGainAt(0, manifest.audio, duration)
    const offset = bedOffset(0, manifest.audio, audio.buffer.duration)
    if (offset != null) audio.source.start(0, offset)
  }

  const clockStart = performance.now()
  await new Promise((resolve) => {
    const tick = () => {
      if (signal?.aborted) {
        resolve()
        return
      }
      const elapsed = Math.min((performance.now() - clockStart) / 1000, duration)
      renderer.draw(elapsed)
      if (audio) {
        audio.gain.gain.value = audioGainAt(elapsed, manifest.audio, duration)
      }
      onProgress?.(elapsed / duration)
      if (elapsed < duration) requestAnimationFrame(tick)
      else resolve()
    }
    requestAnimationFrame(tick)
  })

  recorder.stop()
  await stopped
  renderer.pause()
  if (audio) {
    try {
      audio.source.stop()
    } catch {
      // The source may have ended naturally.
    }
    audio.context.close?.().catch?.(() => {})
  }

  if (signal?.aborted) throw new DOMException('Export cancelled.', 'AbortError')

  return {
    blob: new Blob(chunks, { type: extension === 'mp4' ? 'video/mp4' : 'video/webm' }),
    extension,
  }
}

export async function exportComposition({
  manifest,
  sources,
  audioFile = null,
  onProgress,
  signal,
}) {
  const capability = getExportCapability()
  if (!capability.supported) {
    throw new Error(
      'This browser cannot encode video. Use Chrome, Edge, or the latest Safari.',
    )
  }

  const renderer = new CompositionRenderer({
    width: manifest.width,
    height: manifest.height,
  })

  try {
    onProgress?.(0)
    await renderer.prepare(manifest, sources)

    if (manifest.audio) {
      const aac = capability.path === 'webcodecs' ? await canEncodeAac() : false
      if (capability.path === 'webcodecs' && aac) {
        const codec = await pickCodec(manifest.width, manifest.height, manifest.fps)
        if (codec) {
          return await encodeMp4({
            renderer,
            manifest,
            codec,
            audioFile,
            onProgress,
            signal,
          })
        }
      }
      const recorder = pickRecorder({ audio: true })
      if (!recorder) {
        throw new Error(
          'This browser cannot add music to the export. Remove the track, or use Chrome or Edge.',
        )
      }
      return await recordStream({
        renderer,
        manifest,
        mimeType: recorder.mimeType,
        extension: recorder.extension,
        audioFile,
        onProgress,
        signal,
      })
    }

    if (capability.path === 'webcodecs') {
      const codec = await pickCodec(manifest.width, manifest.height, manifest.fps)
      if (codec) {
        return await encodeMp4({ renderer, manifest, codec, onProgress, signal })
      }
    }

    const recorder = pickRecorder()
    if (!recorder) {
      throw new Error('This browser cannot encode video. Use Chrome or Edge for MP4 export.')
    }
    return await recordStream({
      renderer,
      manifest,
      mimeType: recorder.mimeType,
      extension: recorder.extension,
      onProgress,
      signal,
    })
  } finally {
    renderer.destroy()
  }
}

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.rel = 'noopener'
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}
