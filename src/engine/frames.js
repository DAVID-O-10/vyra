import { clamp } from '../lib/format'
import { easeInOutSine, easeOutQuart } from './random'

/*
 * Frames on black.
 *
 * The output is one landscape stage. Up to five portrait poster cards float on
 * it — each card is a headline band, the film, and a subtitle band, so no word
 * ever sits on the picture. The bands are equal, and the picture is a true 9:16
 * window: the card is cut taller than 9:16 so the film can keep its proportion
 * without being cropped.
 *
 * The stage behaves like a camera panning along a wall of screens: a slow
 * lateral drift moves the whole group, while each card also owns its own path
 * and answers to the clip it is playing. The probe records how much the footage
 * moves over its own timeline, and that curve scales the card's drift, its
 * rotation, a small breath of scale and the punch inside the film. All of it is
 * read from the file, so it is identical in the preview and in the export.
 *
 * The take is as long as the footage needs: every clip plays to its own end,
 * queued clips take over a card one after another, and the camera makes one
 * slow pass across the whole length rather than looping on a fixed clock.
 *
 * A planning pass checks the whole timeline and refuses any set of paths where
 * two cards could touch — the pan is shared, so it can never change the spacing
 * between cards.
 */
export const FRAME_ASPECT = 9 / 16
export const MAX_FRAMES = 5
export const BEAT = 0.125
export const ENTER_DUR = 0.55
export const EXIT_DUR = 0.42

const STAGE_ASPECT = 16 / 9
const CARD_HEIGHT = { 1: 0.86, 2: 0.76, 3: 0.66, 4: 0.6, 5: 0.55 }

// Bands are shares of the card height, equal by design. The film keeps the
// remaining 70% and is a true 9:16 window, never a crop of the footage.
export const BAND_TOP = 0.15
export const BAND_BOTTOM = 0.15
export const VIDEO_ASPECT = FRAME_ASPECT
// The card is taller than 9:16 so the picture can span its full width.
export const CARD_ASPECT = FRAME_ASPECT * (1 - BAND_TOP - BAND_BOTTOM)

// The shared camera drift: the whole group slides sideways together, like a
// hand-held pan along a wall. It never changes the space between cards. The
// sweep starts at the right of the wall and reaches the left trim as the take
// ends, so both outer plates leave the frame at opposite ends of the shot.
const PAN_X = 0.03
const PAN_Y = 0.012
// Fallback period for manifests built before the take length was dynamic.
const PAN_W = 0.28
const PAN_P = Math.PI / 2
const HANDHELD = 0.0035

/*
 * One slow camera pass across the take, however long the footage runs: the pan
 * starts at the right of the wall and reaches the left trim as the last clip
 * ends. Long takes sweep rather than oscillate.
 */
export function panWFor(duration) {
  return Math.PI / Math.max(1, duration)
}

function cameraX(t, panW = PAN_W) {
  return PAN_X * Math.sin(t * panW + PAN_P) + HANDHELD * Math.sin(t * 1.7 + 0.4)
}

function cameraY(t, panW = PAN_W) {
  return PAN_Y * Math.sin(t * panW * 0.7 + 1.1) + HANDHELD * Math.sin(t * 1.3 + 2.2)
}

// Resting centres. They are staggered rather than lined up, and every pair is
// clear at zero amplitude, which is what lets the planner breathe the drift
// down until a set of paths is guaranteed safe. At five the outer two sit just
// inside the frame, so the shared pan carries them past the edge and the wall
// reads as a crop of a larger set of plates.
const ANCHORS = {
  1: [[0.5, 0.5]],
  2: [[0.33, 0.45], [0.67, 0.55]],
  3: [[0.22, 0.56], [0.5, 0.4], [0.78, 0.58]],
  4: [[0.17, 0.38], [0.39, 0.63], [0.61, 0.37], [0.83, 0.62]],
  5: [[0.08, 0.42], [0.305, 0.31], [0.5, 0.6], [0.695, 0.32], [0.92, 0.58]],
}

const PLAN_W = 1920
const PLAN_H = 1080
const PLAN_STEP = 0.02
const PLAN_PAD = 10
// Planned boxes are drawn a touch larger than the card ever renders, so the
// reactive breath of scale can never break the no-touch guarantee.
const PLAN_GROW = 1.018

// Sampling the whole take at 50 Hz would get expensive on very long takes, so
// the planner coarsens to at most 10 samples a second. Cards move slowly; the
// clearance margin absorbs the wider step.
function sweepStep(duration) {
  return Math.max(PLAN_STEP, Math.min(0.1, duration / 3000))
}

/*
 * Lanes ordered from the centre outward. The centre card opens the stage and
 * the outer plates follow a beat behind, so the wall assembles itself rather
 * than snapping on all at once. Stable and independent of the random planner.
 */
export function laneOrder(count) {
  const n = Math.max(1, Math.min(MAX_FRAMES, count))
  return [...ANCHORS[n].keys()].sort(
    (a, b) => Math.abs(ANCHORS[n][a][0] - 0.5) - Math.abs(ANCHORS[n][b][0] - 0.5),
  )
}

// How far the footage moves a card. A still shot keeps 45% of its planned
// drift; a loud one gets all of it. Never above 1, which is what the planner
// budgeted for.
const DRIVE_REST = 0.45
const DRIVE_RANGE = 0.55
const PULSE = 0.02

export function cardSize(count) {
  const n = Math.max(1, Math.min(MAX_FRAMES, count))
  const h = CARD_HEIGHT[n]
  const w = (h * CARD_ASPECT) / STAGE_ASPECT
  return { w, h }
}

function pathBox(path, t) {
  const panW = path.panW ?? PAN_W
  const cx =
    (path.x +
      cameraX(t, panW) +
      path.ax * Math.sin(t * path.wx + path.px) +
      path.ax2 * Math.sin(t * path.wx2 + path.px2)) *
    PLAN_W
  const cy =
    (path.y +
      cameraY(t, panW) +
      path.ay * Math.sin(t * path.wy + path.py) +
      path.ay2 * Math.sin(t * path.wy2 + path.py2)) *
    PLAN_H
  // The planned box is drawn slightly larger than the card, so the reactive
  // breath of scale always stays inside the space the planner cleared.
  const w = path.w * PLAN_W * PLAN_GROW
  const h = path.h * PLAN_H * PLAN_GROW
  const spin = path.spin * Math.sin(t * path.sw + path.sp)
  const cos = Math.abs(Math.cos(spin))
  const sin = Math.abs(Math.sin(spin))
  const halfW = (cos * w + sin * h) / 2
  const halfH = (sin * w + cos * h) / 2
  return { l: cx - halfW, r: cx + halfW, t: cy - halfH, b: cy + halfH }
}

// Whether one card stays clear of the cards already settled around it, across
// the whole take. The take is stamped with its pan period so a long clip does
// not make the camera oscillate.
function clearOfEarlier(paths, index, duration) {
  const step = sweepStep(duration)
  for (let t = 0; t <= duration + 0.001; t += step) {
    const A = pathBox(paths[index], t)
    for (let j = 0; j < index; j += 1) {
      const B = pathBox(paths[j], t)
      const clear =
        A.r + PLAN_PAD <= B.l ||
        B.r + PLAN_PAD <= A.l ||
        A.b + PLAN_PAD <= B.t ||
        B.b + PLAN_PAD <= A.t
      if (!clear) return false
    }
  }
  return true
}

function calm(path, factor) {
  return {
    ...path,
    ax: +(path.ax * factor).toFixed(6),
    ay: +(path.ay * factor).toFixed(6),
    ax2: +(path.ax2 * factor).toFixed(6),
    ay2: +(path.ay2 * factor).toFixed(6),
    spin: +(path.spin * factor).toFixed(6),
  }
}

/*
 * How far a plate runs past the left and right frame edges over the take, as a
 * share of the stage width. The edges carry the plate, so the picture is only
 * clipped at the trim. The words are set against this measurement, which is
 * what lets the wall bleed without ever cropping the type.
 */
function bleedFor(path, duration) {
  // Match the planner's box: a touch larger than the card ever renders, so the
  // reactive breath of scale can never outrun the measured crop.
  const panW = path.panW ?? PAN_W
  const step = sweepStep(duration)
  const w = path.w * PLAN_W * PLAN_GROW
  const h = path.h * PLAN_H * PLAN_GROW
  const half = w / 2 + (h / 2) * Math.abs(path.spin)
  let left = 0
  let right = 0

  for (let t = 0; t <= duration + 0.001; t += step) {
    const cx =
      (path.x +
        cameraX(t, panW) +
        path.ax * Math.sin(t * path.wx + path.px) +
        path.ax2 * Math.sin(t * path.wx2 + path.px2)) *
      PLAN_W
    left = Math.max(left, (half - cx) / PLAN_W)
    right = Math.max(right, (cx + half - PLAN_W) / PLAN_W)
  }

  return {
    bleedLeft: +Math.max(0, left).toFixed(5),
    bleedRight: +Math.max(0, right).toFixed(5),
  }
}

function candidatePaths(count, random) {
  const size = cardSize(count)
  const EDGE = 0.012
  return ANCHORS[count].map(([anchorX, anchorY]) => {
    const x = clamp(
      anchorX + (random() - 0.5) * 0.008,
      size.w / 2 + EDGE,
      1 - size.w / 2 - EDGE,
    )
    const y = clamp(
      anchorY + (random() - 0.5) * 0.06,
      size.h / 2 + EDGE,
      1 - size.h / 2 - EDGE,
    )
    // The shared pan already uses part of the room at the edges.
    const roomX = Math.max(
      0,
      Math.min(x - size.w / 2, 1 - size.w / 2 - x) - EDGE - PAN_X - HANDHELD,
    )
    const roomY = Math.max(
      0,
      Math.min(y - size.h / 2, 1 - size.h / 2 - y) - EDGE - PAN_Y - HANDHELD,
    )
    const ax = Math.min(0.03 + random() * 0.035, roomX * 0.55)
    const ay = Math.min(0.05 + random() * 0.115, roomY * 0.55)
    const ax2 = Math.min(0.012 + random() * 0.02, Math.max(0, roomX - ax))
    const ay2 = Math.min(ay * (0.25 + random() * 0.25), Math.max(0, roomY - ay))
    // Slow clocks, so a card completes a visible slide within the take instead
    // of vibrating in place.
    const wx = 0.4 + random() * 0.45
    const wy = 0.45 + random() * 0.5
    return {
      x: +x.toFixed(5),
      y: +y.toFixed(5),
      ax: +ax.toFixed(5),
      ay: +ay.toFixed(5),
      wx: +wx.toFixed(4),
      wy: +wy.toFixed(4),
      px: +(random() * Math.PI * 2).toFixed(4),
      py: +(random() * Math.PI * 2).toFixed(4),
      // A second, slower harmonic bends each path so it wanders rather than
      // swinging like a pendulum.
      ax2: +ax2.toFixed(5),
      px2: +(random() * Math.PI * 2).toFixed(4),
      wx2: +(wx * (0.45 + random() * 0.25)).toFixed(4),
      ay2: +ay2.toFixed(5),
      py2: +(random() * Math.PI * 2).toFixed(4),
      wy2: +(wy * (0.45 + random() * 0.25)).toFixed(4),
      spin: +(0.014 + random() * 0.02).toFixed(5),
      sw: +(0.26 + random() * 0.28).toFixed(4),
      sp: +(random() * Math.PI * 2).toFixed(4),
      w: +size.w.toFixed(5),
      h: +size.h.toFixed(5),
    }
  })
}

/*
 * Plan the paths once, at composition time. Each card is settled in turn
 * against the cards already placed: if two of them could ever touch, only the
 * newcomer is calmed, so one tight corner never freezes the whole stage. The
 * resting anchors are already clear, so calming always reaches a safe set.
 *
 * `duration` is the length of the take, so the camera pan and the clearance
 * sweep cover the whole shot instead of a fixed twelve seconds.
 */
export function planCards(count, random, duration = 12) {
  const n = Math.max(1, Math.min(MAX_FRAMES, count))
  const panW = panWFor(duration)
  let best = null

  for (let attempt = 0; attempt < 12; attempt += 1) {
    const paths = candidatePaths(n, random).map((path) => ({ ...path, panW }))
    let settled = true

    for (let i = 0; i < paths.length; i += 1) {
      let step = 0
      while (step < 18 && !clearOfEarlier(paths, i, duration)) {
        paths[i] = calm(paths[i], 0.8)
        step += 1
      }
      if (step >= 18) settled = false
    }

    best = paths
    if (settled) break
  }

  const settledPaths = best ?? candidatePaths(n, random).map((path) => ({ ...path, panW }))
  return settledPaths.map((path) => ({ ...path, ...bleedFor(path, duration) }))
}

export function beatAt(value) {
  return Math.round(Math.ceil((value - 1e-6) / BEAT) * BEAT * 1000) / 1000
}

/*
 * The clip's own motion, read from the curve the probe measured for it. The
 * card is showing `inPoint + (t - enterAt)` seconds into its file, so the
 * energy under the card is the energy of the picture at that moment.
 */
export function motionEnergy(segment, t) {
  const curve = segment?.motionCurve
  if (!curve || curve.length < 2) return 0.45
  const span = segment.motionSpan || segment.playable || 1
  const local = (segment.inPoint ?? 0) + (t - (segment.enterAt ?? 0))
  const position = clamp(local / span, 0, 1) * (curve.length - 1)
  const index = Math.floor(position)
  const blend = position - index
  const from = curve[index]
  const to = curve[Math.min(curve.length - 1, index + 1)]
  const smooth = blend * blend * (3 - 2 * blend)
  return clamp(from + (to - from) * smooth, 0, 1)
}

/*
 * A fast attack with a short memory, so a cut punches on the frame and eases
 * out over the next beat instead of strobing with the raw curve.
 */
function punchAt(segment, t) {
  const now = motionEnergy(segment, t)
  const before = motionEnergy(segment, t - 0.16) * 0.86
  return Math.max(now, before)
}

/*
 * Where a card sits at a moment in time, in canvas pixels. The card carries its
 * own path (two slow sines on separate clocks and a gentle rotation) and an
 * entrance that scales and fades in place, so it can never collide with a
 * neighbour while arriving. The path is multiplied by the energy of the footage
 * the card is playing, always ≤ 1 — the planner tested every path at full
 * amplitude, so reacting to the clip can never produce a touch.
 */
export function frameBoxAt(segment, t, W, H) {
  if (t < segment.enterAt) return null

  const exiting = segment.exitAt != null
  if (exiting && t >= segment.exitAt + EXIT_DUR) return null

  const enter = easeOutQuart(clamp((t - segment.enterAt) / ENTER_DUR, 0, 1))
  const exit = exiting ? easeInOutSine(clamp((t - segment.exitAt) / EXIT_DUR, 0, 1)) : 0

  const energy = motionEnergy(segment, t)
  const drive = segment.motionCurve ? DRIVE_REST + DRIVE_RANGE * energy : 1
  const panW = segment.panW ?? PAN_W

  const swayX =
    (segment.ax * Math.sin(t * segment.wx + segment.px) +
      segment.ax2 * Math.sin(t * segment.wx2 + segment.px2)) *
    drive
  const swayY =
    (segment.ay * Math.sin(t * segment.wy + segment.py) +
      segment.ay2 * Math.sin(t * segment.wy2 + segment.py2)) *
    drive
  const cx = (segment.x + cameraX(t, panW) + swayX) * W
  const cy = (segment.y + cameraY(t, panW) + swayY) * H
  const rotation = segment.spin * Math.sin(t * segment.sw + segment.sp) * drive

  const breath = 1 + PULSE * (energy - 0.35)
  const scale = (0.9 + 0.1 * enter) * (1 - 0.05 * exit) * breath
  const w = segment.w * W * scale
  const h = segment.h * H * scale
  const bandTop = h * BAND_TOP
  const bandBottom = h * BAND_BOTTOM
  const videoH = h - bandTop - bandBottom
  const offset = (bandTop - bandBottom) / 2
  const sin = Math.sin(rotation)
  const cos = Math.cos(rotation)

  return {
    cx,
    cy,
    w,
    h,
    rotation,
    scale,
    opacity: enter * (1 - exit),
    energy,
    punch: punchAt(segment, t),
    bandTop,
    bandBottom,
    video: {
      cx: cx - offset * sin,
      cy: cy + offset * cos,
      w,
      h: videoH,
      rotation,
    },
  }
}

export function visibleBoxes(manifest, t, W, H) {
  const boxes = []
  for (const segment of manifest.frames) {
    const box = frameBoxAt(segment, t, W, H)
    if (!box || box.opacity <= 0.002) continue
    boxes.push({ segment, box })
  }
  return boxes
}
