import { COMPOSITION } from '../lib/constants'
import { describeAudio } from '../lib/audio'
import { nextBeatAt, normalizeBeat } from '../lib/beat'
import { resolveFormat } from '../lib/formats'
import { clamp } from '../lib/format'
import { hashString, mulberry32 } from './random'
import { BEAT, MAX_FRAMES, beatAt, laneOrder, planCards } from './frames'
import { DEFAULT_TYPE_STYLE } from './typography'

/*
 * One landscape stage, five portrait cards.
 *
 * Clips are scored, then dealt into the lanes in order. The first five open the
 * stage; every clip after that waits in line. A card plays its clip from the
 * first frame to the last, and when that clip runs out the next clip in line
 * takes the same lane. Nothing about the timing is shared: each card owns its
 * own clip and its own slow curve across the black field.
 *
 * The take is as long as the footage needs. Every clip plays to its own end, so
 * the composition stops on the last frame of the last clip — there is no fixed
 * twelve-second window and no clip is cut short. A lane that runs out early
 * fades its card away; the wall thins until one card is left to close the shot.
 *
 * Paths are planned before any clip is placed, so restyling or regrading (which
 * rebuilds the manifest with the same seed) can never move a single card.
 */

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
  audio = null,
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
  const lanes = frameCount
  const order = laneOrder(frameCount)

  /*
   * When the bed has a clear pulse, the wall assembles on the music: the centre
   * card opens on the first beat that is audible in the take, and each plate
   * follows one beat later. Handovers land on beats too, so a lane waits for
   * the next pulse instead of cutting in just after the picture ends. With no
   * track — or a track with no detectable pulse — the original sixteenth-note
   * stagger is used and the take is exactly as before.
   */
  const beat = normalizeBeat(audio?.beat)
  const bed = beat
    ? {
        duration: Number(audio?.duration) || 0,
        trimStart: Number(audio?.trimStart) || 0,
        loop: audio?.loop !== false,
      }
    : null

  const enterOn = (time) => {
    if (beat) {
      const next = nextBeatAt(time, beat, bed)
      if (next != null) return +next.toFixed(3)
    }
    return beatAt(time)
  }

  const laneEnter = new Map()
  let opening = 0
  order.forEach((lane, index) => {
    if (beat) {
      // 1 ms past the previous entrance reaches the following beat, not the
      // same one, even when the bed wraps between cards.
      opening = index === 0 ? enterOn(0) : enterOn(opening + 0.001)
    } else {
      opening = 0.05 + index * BEAT
    }
    laneEnter.set(lane, opening)
  })

  /*
   * Deal every clip onto a lane before planning the paths. The schedule depends
   * only on clip lengths, so the take length is known before the planner sweeps
   * the timeline. The first card in each lane opens the stage; each later clip
   * takes the lane that finishes first, so nothing waits behind a long clip
   * while a shorter lane is free.
   */
  const slots = []
  const byLane = new Map()
  const laneBusy = new Map()

  const deal = (clip, lane, enterAt) => {
    const previous = byLane.get(lane)
    if (previous) {
      previous.replaced = true
      previous.exitAt = +previous.end.toFixed(3)
    }
    const slot = {
      clip,
      lane,
      enterAt: +enterAt.toFixed(3),
      end: +(enterAt + Math.max(0.1, clip.duration)).toFixed(3),
      exitAt: null,
      replaced: false,
    }
    slots.push(slot)
    byLane.set(lane, slot)
    laneBusy.set(lane, slot.end)
  }

  for (let lane = 0; lane < lanes; lane += 1) {
    deal(ranked[lane], lane, laneEnter.get(lane))
  }

  for (let next = lanes; next < ranked.length; next += 1) {
    let lane = order[0]
    for (const candidate of order) {
      if (laneBusy.get(candidate) < laneBusy.get(lane)) lane = candidate
    }
    deal(ranked[next], lane, enterOn(laneBusy.get(lane) + HANDOVER))
  }

  const takeEnd = Math.max(...slots.map((slot) => slot.end))
  const duration = +(takeEnd + COMPOSITION.tail).toFixed(3)

  /*
   * A card whose clip ends before the take does, with nothing queued behind it,
   * fades out on its own. The card that defines the end is left alone, so the
   * global fade to black closes the shot over its final frames.
   */
  for (const slot of slots) {
    if (slot.replaced || slot.exitAt != null) continue
    if (slot.end < takeEnd - 1e-3) slot.exitAt = +slot.end.toFixed(3)
  }

  const paths = planCards(frameCount, random, duration)

  const segments = slots.map((slot, index) => {
    const path = paths[slot.lane]
    // Every clip plays from 0:00 to its own end. Nothing is trimmed, and the
    // card hands over only after the picture has finished.
    const playable = Math.max(0.1, slot.clip.duration)
    return {
      id: `frame-${index}`,
      lane: slot.lane,
      assetId: slot.clip.id,
      enterAt: slot.enterAt,
      exitAt: slot.exitAt,
      inPoint: 0,
      playable: +playable.toFixed(3),
      // The clip's own motion curve: the card follows it while this clip runs.
      motionCurve: Array.isArray(slot.clip.curve) ? slot.clip.curve : null,
      motionSpan: +slot.clip.duration.toFixed(3),
      // One slow camera pass across the whole take, shared by preview and export.
      panW: path.panW,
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
  })

  return {
    id: `vyra-${seed.toString(36)}`,
    seed,
    format: format.id,
    formatLabel: format.ratioLabel,
    stage: 'frames-on-black',
    typeStyle,
    look,
    // Music is optional and independent of the arrangement: the same seed and
    // paths are used whether a bed is attached or not.
    audio: describeAudio(audio),
    duration,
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
    swaps: slots.filter((slot) => slot.replaced).length,
    createdAt: Date.now(),
  }
}
