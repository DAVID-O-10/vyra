import { LIMITS } from '../lib/constants'

const VIDEO_EXTENSIONS = /\.(mp4|m4v|mov|webm|ogv|ogg|mkv)$/i

export function validateFile(file, clipCount) {
  if (clipCount >= LIMITS.maxClips) {
    return `Limit of ${LIMITS.maxClips} clips reached.`
  }
  if (!file) return 'The file could not be read.'
  const looksLikeVideo =
    (file.type && file.type.startsWith('video/')) || VIDEO_EXTENSIONS.test(file.name || '')
  if (!looksLikeVideo) {
    return 'Not a video file. Use MP4, MOV or WebM.'
  }
  if (file.size > LIMITS.maxBytes) {
    return 'File is larger than 200 MB.'
  }
  if (file.size === 0) {
    return 'File is empty.'
  }
  return null
}

function createVideo(src) {
  const video = document.createElement('video')
  video.preload = 'auto'
  video.muted = true
  video.playsInline = true
  video.setAttribute('playsinline', '')
  video.src = src
  return video
}

function waitFor(video, event, timeout = 12000) {
  return new Promise((resolve, reject) => {
    let settled = false
    const finish = (error) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      video.removeEventListener(event, onEvent)
      video.removeEventListener('error', onError)
      if (error) reject(error)
      else resolve()
    }
    const onEvent = () => finish()
    const onError = () =>
      finish(
        new Error(
          'This file could not be decoded. Try an MP4 (H.264) or WebM clip.',
        ),
      )
    const timer = setTimeout(
      () => finish(new Error('Timed out while reading this clip.')),
      timeout,
    )
    video.addEventListener(event, onEvent, { once: true })
    video.addEventListener('error', onError, { once: true })
  })
}

function seek(video, time) {
  return new Promise((resolve) => {
    if (Math.abs(video.currentTime - time) < 0.02 && video.readyState >= 2) {
      resolve()
      return
    }
    let settled = false
    const finish = () => {
      if (settled) return
      settled = true
      video.removeEventListener('seeked', finish)
      clearTimeout(timer)
      resolve()
    }
    const timer = setTimeout(finish, 4000)
    video.addEventListener('seeked', finish, { once: true })
    try {
      video.currentTime = time
    } catch {
      finish()
    }
  })
}

function drawCover(ctx, video, width, height) {
  const sourceAspect = video.videoWidth / video.videoHeight
  const targetAspect = width / height
  let sw = video.videoWidth
  let sh = video.videoHeight
  let sx = 0
  let sy = 0
  if (sourceAspect > targetAspect) {
    sw = video.videoHeight * targetAspect
    sx = (video.videoWidth - sw) / 2
  } else {
    sh = video.videoWidth / targetAspect
    sy = (video.videoHeight - sh) / 2
  }
  ctx.drawImage(video, sx, sy, sw, sh, 0, 0, width, height)
}

async function captureThumbnail(video, duration) {
  const target = Math.min(Math.max(0.05, duration * 0.22), Math.max(0.05, duration - 0.08))
  await seek(video, target)
  const width = 320
  const height = 200
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  try {
    drawCover(ctx, video, width, height)
    return canvas.toDataURL('image/jpeg', 0.7)
  } catch {
    return null
  }
}

export async function probeClip(file) {
  const src = URL.createObjectURL(file)
  const video = createVideo(src)
  try {
    await waitFor(video, 'loadedmetadata')
    if (video.readyState < 2) {
      await waitFor(video, 'loadeddata').catch(() => {})
    }
    if (!video.videoWidth || !video.videoHeight) {
      throw new Error('No video stream found in this file.')
    }
    let duration = Number.isFinite(video.duration) ? video.duration : 0
    if (!duration) {
      await waitFor(video, 'durationchange', 4000).catch(() => {})
      duration = Number.isFinite(video.duration) ? video.duration : 0
    }
    if (duration < LIMITS.minDuration) {
      throw new Error('Clip is too short. Use at least 1 second.')
    }
    if (duration > LIMITS.maxDuration) {
      throw new Error('Clip is longer than 2 minutes.')
    }
    if (!video.videoWidth) {
      throw new Error('No video stream found in this file.')
    }
    const thumb = await captureThumbnail(video, duration).catch(() => null)
    const aspect = video.videoWidth / video.videoHeight
    return {
      id: crypto.randomUUID(),
      name: file.name,
      size: file.size,
      type: file.type,
      file,
      src,
      width: video.videoWidth,
      height: video.videoHeight,
      duration,
      aspect,
      orientation: aspect > 1.15 ? 'landscape' : aspect < 0.87 ? 'portrait' : 'square',
      thumb,
      brightness: 0.45,
      detail: 0.5,
      motion: 0.5,
      curve: null,
      analysed: false,
    }
  } catch (error) {
    URL.revokeObjectURL(src)
    video.removeAttribute('src')
    video.load()
    throw error instanceof Error ? error : new Error('This clip could not be read.')
  } finally {
    video.remove()
  }
}

export async function analyzeClip(clip) {
  const video = createVideo(clip.src)
  try {
    await waitFor(video, 'loadeddata', 15000)
    const size = 48
    const canvas = document.createElement('canvas')
    canvas.width = size
    canvas.height = size
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) throw new Error('Canvas is unavailable in this browser.')

    const points = [0.06, 0.2, 0.34, 0.48, 0.62, 0.76, 0.92]
    const frames = []
    for (const point of points) {
      await seek(video, Math.max(0.04, clip.duration * point))
      ctx.drawImage(video, 0, 0, size, size)
      const { data } = ctx.getImageData(0, 0, size, size)
      const luma = new Float32Array(size * size)
      let sum = 0
      for (let i = 0, j = 0; i < data.length; i += 4, j += 1) {
        const value = (0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]) / 255
        luma[j] = value
        sum += value
      }
      const mean = sum / luma.length
      let variance = 0
      for (let i = 0; i < luma.length; i += 1) {
        const diff = luma[i] - mean
        variance += diff * diff
      }
      frames.push({ luma, mean, deviation: Math.sqrt(variance / luma.length) })
    }

    // The average tells us how lively the clip is overall; the per-step values
    // become a motion curve, so a card can follow its own footage: settling on
    // a still, reacting when the shot moves or cuts.
    const steps = []
    let motionSum = 0
    for (let i = 1; i < frames.length; i += 1) {
      let diff = 0
      for (let j = 0; j < frames[i].luma.length; j += 1) {
        diff += Math.abs(frames[i].luma[j] - frames[i - 1].luma[j])
      }
      const step = diff / frames[i].luma.length
      motionSum += step
      steps.push(Math.min(1, step * 6))
    }
    const motion = Math.min(1, (motionSum / Math.max(1, frames.length - 1)) * 6)
    const curve = steps.length ? [...steps, steps[steps.length - 1]] : null
    const brightness =
      frames.reduce((total, frame) => total + frame.mean, 0) / Math.max(1, frames.length)
    const detail = Math.min(
      1,
      (frames.reduce((total, frame) => total + frame.deviation, 0) / Math.max(1, frames.length)) *
        2.4,
    )

    return { motion, brightness, detail, curve, analysed: true }
  } catch {
    return { motion: 0.45, brightness: 0.45, detail: 0.5, curve: null, analysed: false }
  } finally {
    video.pause()
    video.removeAttribute('src')
    video.load()
    video.remove()
  }
}

export function releaseClip(clip) {
  if (clip?.src) URL.revokeObjectURL(clip.src)
}
