import { COMPOSITION } from '../lib/constants'
import { resolveFormat } from '../lib/formats'
import { clamp } from '../lib/format'
import { hashString, mulberry32, range } from './random'
import { BEAT, MAX_FRAMES, beatAt, planCards } from './frames'
import { DEFAULT_TYPE_STYLE } from './typography'

/*
 * One landscape stage, five portrait cards.
 *
 * Clips are scored, then dealt into the paths in order. The first five open the
 * stage; every clip after that waits in line. A card plays its clip once, and
 * when that clip runs out the card leaves and the next clip in line takes the
 * same path. Nothing about the timing is shared: each card owns its own clip,
 * its own in-point and its own slow curve across the black field.
 *
 * Paths are planned before any clip is placed, so restyling or regrading (which
 * rebuilds the manifest with the same seed) can never move a single card.
 */

const HOLD_TAIL = 1.3
const HANDOVER = 0.5

export function scoreClip(clip) {
  const orientation =
    clip.orientation === 'portrait' ? 1 : clip.orientation === 'square' ? 0.72 : 0.5
  const duration = clamp(clip.duration / 12, 0.2, 1)
  const brightness = 1 - Math.min(1, Math.abs((clip.brightness ?? 0.45) - 0.46) / 0.46)
  const detail = clamp(clip.detail ?? 0.5, 0, 1)
  const motion = clamp(clip.motion ?? 0.45, 0, 1)
  return orientation * 0.28 + duration * 0.14 + brightness * 0.2 + detail * 0.22 + motion * 0.16
}

export function buildComposition({
  clips,
  headline,
  subtitle,
  nonce = 0,
  typeStyle = DEFAULT_TYPE_STYLE,
  look = 'natural',
}) {
  if (!clips.length) throw new Error('Add at least one clip to compose.')

  const format = resolveFormat('landscape')
  const signature = clips
    .map((clip) => `${clip.name}:${clip.size}:${Math.round(clip.duration * 10)}`)
    .join('|')
  const seed = hashString(`${signature}::${headline}::${subtitle}::${nonce}`)
  const random = mulberry32(seed)

  const ranked = [...clips].sort((a, b) => {
    const diff = scoreClip(b) - scoreClip(a)
    return diff !== 0 ? diff : a.name.localeCompare(b.name)
  })

  const frameCount = Math.min(MAX_FRAMES, ranked.length)
  const paths = planCards(frameCount, random)
  const ranks = [...paths.keys()].sort(
    (a, b) => Math.abs(paths[a].x - 0.5) - Math.abs(paths[b].x - 0.5),
  )

  const segments = []
  const makeSegment = (clip, pathIndex, enterAt) => {
    const path = paths[pathIndex]
    const headroom = Math.max(0, clip.duration - 1.2)
    const inPoint = headroom > 0.05 ? range(random, 0, Math.min(headroom, 1.6)) : 0
    const playable = Math.max(0.9, clip.duration - inPoint)
    const segment = {
      id: `frame-${segments.length}`,
      lane: pathIndex,
      assetId: clip.id,
      enterAt: +enterAt.toFixed(3),
      exitAt: null,
      inPoint: +inPoint.toFixed(3),
      playable: +playable.toFixed(3),
      // The clip's own motion curve: the card follows it while this clip runs.
      motionCurve: Array.isArray(clip.curve) ? clip.curve : null,
      motionSpan: +clip.duration.toFixed(3),
      x: path.x,
      y: path.y,
      w: path.w,
      h: path.h,
      ax: path.ax,
      ay: path.ay,
      wx: path.wx,
      wy: path.wy,
      px: path.px,
      py: path.py,
      ax2: path.ax2,
      ay2: path.ay2,
      wx2: path.wx2,
      wy2: path.wy2,
      px2: path.px2,
      py2: path.py2,
      spin: path.spin,
      sw: path.sw,
      sp: path.sp,
      // How far this plate runs past the frame over the take; the type is set
      // against it so a bleed can never crop a word.
      bleedLeft: path.bleedLeft ?? 0,
      bleedRight: path.bleedRight ?? 0,
    }
    segments.push(segment)
    return segment
  }

  for (let path = 0; path < frameCount; path += 1) {
    const enterAt = 0.05 + ranks.indexOf(path) * BEAT
    makeSegment(ranked[path], path, enterAt)
  }

  // The rolling queue: whichever running card runs out first hands its path to
  // the next clip in line, and so on until the clips are spent.
  let next = frameCount
  while (next < ranked.length) {
    let pick = null
    for (const segment of segments) {
      if (segment.exitAt != null) continue
      const end = segment.enterAt + segment.playable
      if (!pick || end < pick.end) pick = { segment, end }
    }
    if (!pick) break

    const enterAt = beatAt(pick.end + HANDOVER)
    if (enterAt > COMPOSITION.duration - HOLD_TAIL) break

    pick.segment.exitAt = +Math.min(pick.end, COMPOSITION.duration - 0.75).toFixed(3)
    makeSegment(ranked[next], pick.segment.lane, Math.min(enterAt, COMPOSITION.duration - 0.9))
    next += 1
  }

  return {
    id: `vyra-${seed.toString(36)}`,
    seed,
    format: format.id,
    formatLabel: format.ratioLabel,
    stage: 'frames-on-black',
    typeStyle,
    look,
    duration: COMPOSITION.duration,
    fps: COMPOSITION.fps,
    width: format.width,
    height: format.height,
    intensity: COMPOSITION.intensity,
    text: {
      headline: headline.trim(),
      subtitle: subtitle.trim(),
    },
    frames: segments,
    frameCount,
    swaps: segments.filter((segment) => segment.exitAt != null).length,
    createdAt: Date.now(),
  }
}
