import { AUDIO_LIMITS } from '../lib/constants'
import { normalizeAudioSettings } from '../lib/audio'
import { detectTempo } from './tempo'

/*
 * Browser-side audio. Decoding and mixing happen locally and never touch a
 * server. The bed is decoded at 48 kHz, mixed offline to exactly the take's
 * length, and either encoded as AAC for the MP4 muxer or played live through
 * the preview transport.
 */
export const BED_SAMPLE_RATE = 48000
export const AAC_CONFIG = {
  codec: 'mp4a.40.2',
  sampleRate: BED_SAMPLE_RATE,
  numberOfChannels: 2,
  bitrate: 192_000,
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function offlineConstructor() {
  if (typeof window === 'undefined') return null
  return window.OfflineAudioContext || window.webkitOfflineAudioContext || null
}

function liveConstructor() {
  if (typeof window === 'undefined') return null
  return window.AudioContext || window.webkitAudioContext || null
}

// Safari shipped both callback and promise versions of decodeAudioData. Settle
// once from whichever answers first.
function decodeWith(context, data) {
  return new Promise((resolve, reject) => {
    let settled = false
    const done = (buffer) => {
      if (settled) return
      settled = true
      resolve(buffer)
    }
    const fail = (error) => {
      if (settled) return
      settled = true
      reject(error instanceof Error ? error : new Error('This track could not be decoded.'))
    }
    try {
      const result = context.decodeAudioData(data, done, fail)
      if (result?.then) result.then(done, fail)
    } catch (error) {
      fail(error)
    }
  })
}

async function readDuration(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const audio = document.createElement('audio')
    audio.preload = 'metadata'
    let settled = false
    const finish = (error, value) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      audio.removeEventListener('loadedmetadata', onLoad)
      audio.removeEventListener('durationchange', onLoad)
      audio.removeEventListener('error', onError)
      audio.removeAttribute('src')
      audio.load()
      URL.revokeObjectURL(url)
      if (error) reject(error)
      else resolve(value)
    }
    const onLoad = () => {
      const duration = Number.isFinite(audio.duration) ? audio.duration : 0
      if (duration > 0) finish(null, duration)
    }
    const onError = () =>
      finish(new Error('This track could not be read. Try an MP3, WAV or M4A file.'))
    const timer = setTimeout(
      () => finish(new Error('Timed out while reading this track.')),
      15000,
    )
    audio.addEventListener('loadedmetadata', onLoad)
    audio.addEventListener('durationchange', onLoad)
    audio.addEventListener('error', onError, { once: true })
    audio.src = url
    audio.load()
  })
}

export async function decodeAudioFile(file, { sampleRate = BED_SAMPLE_RATE } = {}) {
  if (!file) throw new Error('The track could not be read.')
  const Offline = offlineConstructor()
  if (Offline) {
    try {
      const context = new Offline(1, 1, sampleRate)
      return await decodeWith(context, await file.arrayBuffer())
    } catch {
      // Fall through to a live context: some browsers only decode a format on
      // their shared audio graph.
    }
  }
  const Ctor = liveConstructor()
  if (!Ctor) throw new Error('This browser cannot decode audio.')
  const context = new Ctor()
  try {
    return await decodeWith(context, await file.arrayBuffer())
  } catch {
    throw new Error('This track could not be decoded. Try an MP3, WAV or M4A file.')
  } finally {
    context.close?.().catch?.(() => {})
  }
}

export function computePeaks(buffer, buckets = 132) {
  const count = Math.max(8, buckets)
  const length = buffer.length
  const values = []
  let loudest = 0

  for (let bucket = 0; bucket < count; bucket += 1) {
    const start = Math.floor((bucket * length) / count)
    const end = Math.max(start + 1, Math.floor(((bucket + 1) * length) / count))
    const stride = Math.max(1, Math.floor((end - start) / 500))
    let peak = 0
    for (let channel = 0; channel < buffer.numberOfChannels; channel += 1) {
      const data = buffer.getChannelData(channel)
      for (let index = start; index < end; index += stride) {
        const value = Math.abs(data[index])
        if (value > peak) peak = value
      }
    }
    values.push(peak)
    if (peak > loudest) loudest = peak
  }

  const scale = loudest > 0 ? 1 / loudest : 1
  return values.map((value) => Math.round(Math.min(1, value * scale) * 100) / 100)
}

export async function analyzeAudioFile(file) {
  const duration = await readDuration(file)
  if (duration > AUDIO_LIMITS.maxDuration) {
    throw new Error('Track is longer than 10 minutes.')
  }
  if (duration < 0.5) {
    throw new Error('Track is too short. Use at least one second.')
  }
  const buffer = await decodeAudioFile(file)
  if (buffer.duration > AUDIO_LIMITS.maxDuration) {
    throw new Error('Track is longer than 10 minutes.')
  }
  return {
    id: crypto.randomUUID(),
    name: file.name,
    size: file.size,
    type: file.type,
    duration: buffer.duration || duration,
    sampleRate: buffer.sampleRate,
    channels: buffer.numberOfChannels,
    peaks: computePeaks(buffer),
    // Tempo is read once from the decoded file and travels with the track.
    beat: detectTempo(buffer),
    file,
    buffer,
  }
}

function scheduleEnvelope(param, settings, duration) {
  const volume = settings.volume
  const fadeIn = Math.min(settings.fadeIn, duration)
  const fadeOut = Math.min(settings.fadeOut, duration)
  const holdUntil = Math.max(fadeIn, duration - fadeOut)

  param.setValueAtTime(fadeIn > 0 ? 0 : volume, 0)
  if (fadeIn > 0) param.linearRampToValueAtTime(volume, fadeIn)
  if (fadeOut > 0) {
    param.setValueAtTime(volume, holdUntil)
    param.linearRampToValueAtTime(0, duration)
  }
}

/*
 * Render the bed offline to exactly the take length, with the trim, loop,
 * level and fades applied. This is the single source of truth for the exported
 * audio, and it matches the live preview gain curve.
 */
export async function renderBed({ buffer, descriptor, duration, sampleRate = BED_SAMPLE_RATE }) {
  const Offline = offlineConstructor()
  if (!Offline) throw new Error('This browser cannot mix audio.')
  const frames = Math.max(1, Math.ceil(duration * sampleRate))
  const context = new Offline(2, frames, sampleRate)
  const settings = normalizeAudioSettings(descriptor, buffer.duration, duration)

  const source = context.createBufferSource()
  source.buffer = buffer
  if (settings.loop) {
    source.loop = true
    source.loopStart = settings.trimStart
    source.loopEnd = buffer.duration
  }

  const gain = context.createGain()
  source.connect(gain)
  gain.connect(context.destination)
  scheduleEnvelope(gain.gain, settings, duration)
  source.start(0, settings.trimStart)

  return context.startRendering()
}

export async function canEncodeAac(sampleRate = BED_SAMPLE_RATE) {
  if (typeof window === 'undefined' || !('AudioEncoder' in window)) return false
  try {
    const support = await window.AudioEncoder.isConfigSupported({
      ...AAC_CONFIG,
      sampleRate,
    })
    return Boolean(support?.supported)
  } catch {
    return false
  }
}

/*
 * AAC chunks straight into mp4-muxer. The muxer was opened with a matching
 * audio track, so these chunks become a real second track in the file rather
 * than a silent placeholder.
 */
export async function encodeAacBed({ buffer, muxer, signal, onProgress }) {
  if (typeof window === 'undefined' || !('AudioEncoder' in window)) {
    throw new Error('This browser cannot encode audio.')
  }
  const config = {
    ...AAC_CONFIG,
    sampleRate: buffer.sampleRate,
    numberOfChannels: buffer.numberOfChannels,
  }
  const support = await window.AudioEncoder.isConfigSupported(config)
  if (!support?.supported) throw new Error('This browser cannot encode audio.')

  let failure = null
  const encoder = new window.AudioEncoder({
    output: (chunk, meta) => {
      if (failure) return
      try {
        muxer.addAudioChunk(chunk, meta)
      } catch (error) {
        failure = error
      }
    },
    error: (error) => {
      failure = error
    },
  })
  encoder.configure(config)

  try {
    const channels = buffer.numberOfChannels
    const chunkFrames = Math.round(buffer.sampleRate * 0.1)
    for (let offset = 0; offset < buffer.length; offset += chunkFrames) {
      if (signal?.aborted) throw new DOMException('Export cancelled.', 'AbortError')
      if (failure) throw failure
      const frames = Math.min(chunkFrames, buffer.length - offset)
      const data = new Float32Array(frames * channels)
      for (let channel = 0; channel < channels; channel += 1) {
        data.set(
          buffer.getChannelData(channel).subarray(offset, offset + frames),
          channel * frames,
        )
      }
      const audioData = new window.AudioData({
        format: 'f32-planar',
        sampleRate: buffer.sampleRate,
        numberOfFrames: frames,
        numberOfChannels: channels,
        timestamp: Math.round((offset / buffer.sampleRate) * 1e6),
        data,
      })
      encoder.encode(audioData)
      audioData.close()
      if (encoder.encodeQueueSize > 24) await wait(4)
      onProgress?.(offset / buffer.length)
    }
    await encoder.flush()
    if (failure) throw failure
    if (signal?.aborted) throw new DOMException('Export cancelled.', 'AbortError')
  } finally {
    try {
      encoder.close()
    } catch {
      // Already closed after a failure.
    }
  }
}
