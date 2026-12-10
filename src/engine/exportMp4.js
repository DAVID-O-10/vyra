import { ArrayBufferTarget, Muxer } from 'mp4-muxer'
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

function pickRecorder() {
  if (typeof MediaRecorder === 'undefined') return null
  for (const mime of MP4_RECORDER_TYPES) {
    if (MediaRecorder.isTypeSupported(mime)) return { mimeType: mime, extension: 'mp4' }
  }
  for (const mime of WEBM_RECORDER_TYPES) {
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

async function encodeMp4({ renderer, manifest, codec, onProgress, signal }) {
  const { width, height, fps, duration } = manifest
  const muxer = new Muxer({
    target: new ArrayBufferTarget(),
    video: { codec: 'avc', width, height, frameRate: fps },
    fastStart: 'in-memory',
  })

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

async function recordStream({ renderer, manifest, mimeType, extension, onProgress, signal }) {
  const { fps, duration } = manifest
  if (typeof MediaRecorder === 'undefined') {
    throw new Error('This browser cannot encode video. Use Chrome or Edge for MP4 export.')
  }

  const stream = renderer.canvas.captureStream(fps)
  const chunks = []
  const recorder = new MediaRecorder(stream, {
    mimeType,
    videoBitsPerSecond: BITRATE,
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

  const clockStart = performance.now()
  await new Promise((resolve) => {
    const tick = () => {
      if (signal?.aborted) {
        resolve()
        return
      }
      const elapsed = Math.min((performance.now() - clockStart) / 1000, duration)
      renderer.draw(elapsed)
      onProgress?.(elapsed / duration)
      if (elapsed < duration) requestAnimationFrame(tick)
      else resolve()
    }
    requestAnimationFrame(tick)
  })

  recorder.stop()
  await stopped
  renderer.pause()

  if (signal?.aborted) throw new DOMException('Export cancelled.', 'AbortError')

  return {
    blob: new Blob(chunks, { type: extension === 'mp4' ? 'video/mp4' : 'video/webm' }),
    extension,
  }
}

export async function exportComposition({ manifest, sources, onProgress, signal }) {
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
