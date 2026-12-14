import { AUDIO_LIMITS } from './constants'
import { clamp } from './format'
import { normalizeBeat } from './beat'

/*
 * One optional music bed. The picture never depends on it: with no track the
 * take is silent and every frame behaves exactly as before. When a track is
 * present its settings travel in the manifest, so the preview, the export and
 * a future server render all describe the same bed.
 */
export const AUDIO_EXTENSIONS = /\.(mp3|wav|wave|m4a|aac|ogg|oga|opus|flac)$/i

export const AUDIO_DEFAULTS = {
  trimStart: 0,
  loop: true,
  volume: 1,
  fadeIn: 0.4,
  fadeOut: 0.6,
}

export function validateAudioFile(file) {
  if (!file) return 'The track could not be read.'
  const looksLikeAudio =
    (file.type && file.type.startsWith('audio/')) || AUDIO_EXTENSIONS.test(file.name || '')
  if (!looksLikeAudio) {
    return 'Not an audio file. Use MP3, WAV or M4A.'
  }
  if (file.size === 0) {
    return 'File is empty.'
  }
  if (file.size > AUDIO_LIMITS.maxBytes) {
    return 'Track is larger than 50 MB.'
  }
  return null
}

export function describeAudio(audio) {
  if (!audio) return null
  return {
    id: audio.id,
    name: audio.name,
    duration: Number(audio.duration) || 0,
    trimStart: Number(audio.trimStart) || 0,
    loop: audio.loop !== false,
    volume: Number.isFinite(audio.volume) ? audio.volume : AUDIO_DEFAULTS.volume,
    fadeIn: Number.isFinite(audio.fadeIn) ? audio.fadeIn : AUDIO_DEFAULTS.fadeIn,
    fadeOut: Number.isFinite(audio.fadeOut) ? audio.fadeOut : AUDIO_DEFAULTS.fadeOut,
    // The detected beat grid, or null when the track has no clear pulse. It is
    // part of the descriptor so preview, export and a server render agree.
    beat: normalizeBeat(audio.beat),
  }
}

export function audioSettings(audio) {
  if (!audio) return {}
  return {
    trimStart: audio.trimStart,
    loop: audio.loop,
    volume: audio.volume,
    fadeIn: audio.fadeIn,
    fadeOut: audio.fadeOut,
  }
}

/*
 * Clamp the bed to the take. Trim start is kept inside the track, fades are
 * kept inside the take, and a loop segment is never shorter than a blink.
 */
export function normalizeAudioSettings(descriptor, trackDuration, takeDuration) {
  const track = Math.max(0.05, Number(trackDuration) || 0)
  const take = Math.max(0, Number(takeDuration) || 0)
  const source = descriptor ?? {}
  return {
    trimStart: clamp(
      Number.isFinite(source.trimStart) ? source.trimStart : AUDIO_DEFAULTS.trimStart,
      0,
      Math.max(0, track - 0.05),
    ),
    loop: source.loop !== false,
    volume: clamp(
      Number.isFinite(source.volume) ? source.volume : AUDIO_DEFAULTS.volume,
      0,
      1,
    ),
    fadeIn: clamp(
      Number.isFinite(source.fadeIn) ? source.fadeIn : AUDIO_DEFAULTS.fadeIn,
      0,
      take,
    ),
    fadeOut: clamp(
      Number.isFinite(source.fadeOut) ? source.fadeOut : AUDIO_DEFAULTS.fadeOut,
      0,
      take,
    ),
    trackDuration: track,
    takeDuration: take,
  }
}

/*
 * Where the bed should be at a given point in the take. The trimmed remainder
 * of the track is what loops, so a bed trimmed to start at 0:12 loops from
 * 0:12 rather than jumping back to the top.
 */
export function bedOffset(takeTime, descriptor, trackDuration) {
  const settings = normalizeAudioSettings(descriptor, trackDuration, 0)
  const length = Math.max(0.05, settings.trackDuration - settings.trimStart)
  if (settings.loop) {
    const wrapped = ((Math.max(0, takeTime) % length) + length) % length
    return settings.trimStart + wrapped
  }
  const position = settings.trimStart + Math.max(0, takeTime)
  return position < settings.trackDuration - 0.02 ? position : null
}

/*
 * The same gain curve in the preview, the client mixdown and the recorder
 * fallback: fade up, hold, and fade down so the bed lands on the take's final
 * frame. If both fades are longer than the take they meet in the middle.
 */
export function audioGainAt(takeTime, descriptor, takeDuration) {
  if (!descriptor) return 0
  const take = Math.max(0, Number(takeDuration) || 0)
  if (take <= 0) return 0
  const volume = clamp(
    Number.isFinite(descriptor.volume) ? descriptor.volume : AUDIO_DEFAULTS.volume,
    0,
    1,
  )
  const fadeIn = clamp(
    Number.isFinite(descriptor.fadeIn) ? descriptor.fadeIn : AUDIO_DEFAULTS.fadeIn,
    0,
    take,
  )
  const fadeOut = clamp(
    Number.isFinite(descriptor.fadeOut) ? descriptor.fadeOut : AUDIO_DEFAULTS.fadeOut,
    0,
    take,
  )
  const t = clamp(takeTime, 0, take)
  const rising = fadeIn > 0 ? clamp(t / fadeIn, 0, 1) : 1
  const falling = fadeOut > 0 ? clamp((take - t) / fadeOut, 0, 1) : 1
  return volume * Math.min(rising, falling)
}
