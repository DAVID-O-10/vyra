import { clamp } from '../lib/format'
import { easeOutCubic } from './random'

const DISPLAY = '"Space Grotesk Variable", "Space Grotesk", sans-serif'
const SANS = '"Inter Variable", Inter, sans-serif'
const MONO = '"Space Mono", monospace'

export const DEFAULT_TYPE_STYLE = 'plate'

export const TYPE_STYLES = [
  {
    id: 'plate',
    label: 'Plate',
    note: 'Typewriter mono',
    sample: 'a#',
  },
  {
    id: 'editorial',
    label: 'Editorial',
    note: 'Quiet grotesk',
    sample: 'Aa',
  },
  {
    id: 'monument',
    label: 'Monument',
    note: 'Uppercase scale',
    sample: 'AA',
  },
  {
    id: 'terminal',
    label: 'Terminal',
    note: 'Caps mono',
    sample: 'A#',
  },
]

export function resolveTypeStyle(value) {
  return TYPE_STYLES.some((style) => style.id === value) ? value : DEFAULT_TYPE_STYLE
}

// The supporting line, unless a voice says otherwise: tracked mono caps, the
// technical counterweight to the headline.
const BASE_SUBTITLE = {
  family: MONO,
  weight: 700,
  transform: 'uppercase',
  tracking: 0.15,
  scale: 0.058,
  leading: 1.55,
  trim: 0.26,
}

const STYLE_DEFS = {
  // Taken from the reference wall: a typewriter mono, set in sentence case and
  // letterspaced, quiet enough that the picture carries the frame. The title
  // sits above the film and the caption below it, both on the matte.
  plate: {
    family: MONO,
    weight: 400,
    transform: 'none',
    tracking: 0.11,
    leading: 1.42,
    scale: 1,
    reveal: 'rise',
    travel: 0.55,
    stagger: 0.045,
    subtitle: {
      family: MONO,
      weight: 400,
      transform: 'none',
      tracking: 0.09,
      scale: 0.086,
      leading: 1.45,
      trim: 0.3,
    },
  },
  editorial: {
    family: DISPLAY,
    weight: 500,
    transform: 'none',
    tracking: -0.026,
    leading: 1.02,
    scale: 1,
    reveal: 'rise',
    travel: 0.92,
    stagger: 0.075,
  },
  monument: {
    family: DISPLAY,
    weight: 700,
    transform: 'uppercase',
    tracking: -0.05,
    leading: 0.94,
    scale: 1.04,
    reveal: 'rise',
    travel: 1.12,
    stagger: 0.11,
  },
  terminal: {
    family: MONO,
    weight: 700,
    transform: 'uppercase',
    tracking: 0.008,
    leading: 1.08,
    scale: 0.82,
    reveal: 'wipe',
    travel: 0,
    stagger: 0.055,
  },
}

export async function ensureFonts() {
  if (!document.fonts) return
  try {
    await Promise.all([
      document.fonts.load(`500 64px ${DISPLAY}`),
      document.fonts.load(`700 64px ${DISPLAY}`),
      document.fonts.load(`400 16px ${SANS}`),
      document.fonts.load(`400 16px ${MONO}`),
      document.fonts.load(`700 16px ${MONO}`),
    ])
    await document.fonts.ready
  } catch {
    // Canvas falls back to system fonts if a face is unavailable.
  }
}

function wrapLines(ctx, text, maxWidth) {
  // A sub-pixel tolerance, so a line that misses the measure by a rounding
  // error is not moved onto a line of its own.
  const limit = maxWidth + 0.75
  const words = String(text).split(/\s+/).filter(Boolean)
  if (!words.length) return []
  const all = []
  let current = ''
  for (const word of words) {
    const next = current ? `${current} ${word}` : word
    if (ctx.measureText(next).width <= limit) {
      current = next
      continue
    }
    if (current) all.push(current)
    current = ''
    if (ctx.measureText(word).width <= limit) {
      current = word
      continue
    }
    // Break a single word that cannot fit on its own line.
    let chunk = ''
    for (const character of word) {
      const trial = chunk + character
      if (chunk && ctx.measureText(trial).width > limit) {
        all.push(chunk)
        chunk = character
      } else {
        chunk = trial
      }
    }
    current = chunk
  }
  if (current) all.push(current)
  return all
}

function truncateLines(ctx, lines, maxWidth, maxLines) {
  if (lines.length <= maxLines) return lines
  const cut = lines.slice(0, maxLines)
  let last = cut[maxLines - 1]
  while (last.length > 1 && ctx.measureText(`${last}…`).width > maxWidth) {
    last = last.slice(0, -1)
  }
  cut[maxLines - 1] = `${last.trimEnd()}…`
  return cut
}

function fitHeadline(ctx, text, maxWidth, maxHeight, baseSize, maxLines, style) {
  let size = baseSize
  const minSize = Math.max(7, Math.round(baseSize * 0.52))
  let lines = []
  let truncated = false
  for (;;) {
    ctx.font = `${style.weight} ${size}px ${style.family}`
    ctx.letterSpacing = `${size * style.tracking}px`
    lines = wrapLines(ctx, text, maxWidth)
    truncated = lines.length > maxLines
    const tooTall = lines.length * size * style.leading > maxHeight
    if ((!truncated && !tooTall) || size <= minSize) break
    size = Math.max(minSize, size - 1)
  }
  return {
    size,
    lines: truncated ? truncateLines(ctx, lines, maxWidth, maxLines) : lines,
  }
}

function revealLine(ctx, {
  text,
  x,
  y,
  lineHeight,
  maxWidth,
  progress,
  mode,
  travel,
  opacity,
}) {
  if (progress <= 0) return
  const pad = Math.max(1, lineHeight * 0.08)
  const offset = (1 - progress) * lineHeight * travel
  ctx.save()
  ctx.beginPath()
  if (mode === 'wipe') {
    const width = Math.max(1, ctx.measureText(text).width * progress)
    ctx.rect(x, y - pad, width, lineHeight + pad * 2)
    ctx.globalAlpha = opacity
  } else {
    ctx.rect(x - 2, y - lineHeight * 0.18, maxWidth + 4, lineHeight * 1.36)
    ctx.globalAlpha = progress * opacity
  }
  ctx.clip()
  ctx.fillText(text, x, y + offset)
  ctx.restore()
}

/*
 * One type system, repeated inside every floating card. The card is a poster:
 * the headline sits in the matte directly above the film and the subtitle
 * directly below it, both at the same small gap, so no word is ever set on the
 * picture and neither line floats away from it. Both scale from the card's
 * width, and the whole card — film, bands and words — travels and rotates as
 * one object.
 *
 * Coordinates here are local to the card centre, with the rotation already
 * applied by the caller.
 */
function drawFrameText(ctx, { segment, box }, text, style, t, W) {
  const { w, h, bandTop, bandBottom } = box
  const enteredAt = segment?.enterAt ?? 0
  const top = -h / 2
  const bottom = h / 2
  const videoTop = top + bandTop
  const videoBottom = bottom - bandBottom
  const pad = Math.max(4, w * 0.085)
  const margin = Math.max(3, w * 0.028)
  // The plate may leave the frame; the words may not. The type column is
  // measured against the worst crop this path takes, so it never reflows as
  // the camera moves, and it is smaller than the plate only when the plate is
  // genuinely cropped.
  const bleedLeft = (segment?.bleedLeft ?? 0) * W
  const bleedRight = (segment?.bleedRight ?? 0) * W
  const shiftMaxLeft = Math.max(0, bleedLeft - (pad - margin))
  const shiftMaxRight = Math.max(0, bleedRight - (pad - margin))
  const maxWidth = Math.max(16, w - pad * 2 - shiftMaxLeft - shiftMaxRight)
  // While the plate is out, the column steps inward so the visible margin
  // stays constant instead of collapsing to the trim. The plate's rotated
  // half-width is used so the shift answers to the real crop, not the card's
  // nominal one.
  const rotation = box.rotation ?? 0
  const cosR = Math.abs(Math.cos(rotation))
  const sinR = Math.abs(Math.sin(rotation))
  const edgeHalf = (w / 2) * cosR + (h / 2) * sinR
  const overflowLeft = Math.max(0, edgeHalf - box.cx)
  const shift = clamp(overflowLeft - (pad - margin), 0, shiftMaxLeft)
  const textX = -w / 2 + pad + shift
  // The same air above and below the film, so the type frames the picture.
  const gap = Math.max(3, pad * 0.3)
  const energy = box.energy ?? 0.45

  // A hairline seats the film in the matte without tinting it.
  ctx.strokeStyle = 'rgba(244, 245, 250, 0.16)'
  ctx.lineWidth = Math.max(1, w * 0.006)
  ctx.strokeRect(-w / 2, videoTop, w, videoBottom - videoTop)

  const geo = {
    bandTop,
    bandBottom,
    videoTop,
    videoBottom,
    headlineTop: null,
    headlineBottom: null,
    subtitleTop: null,
    subtitleBottom: null,
    // The words travel with the card's rotation, so the reported column is the
    // rotated extent: never inside the frame only because the maths forgot the
    // tilt.
    textLeft: box.cx + textX * cosR - (h / 2) * sinR,
    textRight: box.cx + (textX + maxWidth) * cosR + (h / 2) * sinR,
    column: maxWidth,
    shift,
  }

  if (text.headline) {
    const headlineText =
      style.transform === 'uppercase' ? text.headline.toUpperCase() : text.headline
    // The block is set against the film and grows upward: the air between the
    // card's top edge and the picture is the only height it may use.
    const room = Math.max(w * 0.08, videoTop - gap - (top + pad * 0.3))
    const { size, lines } = fitHeadline(
      ctx,
      headlineText,
      maxWidth,
      room,
      Math.max(9, Math.round(w * 0.105 * style.scale)),
      3,
      style,
    )
    const lineHeight = size * style.leading
    const headlineTop = videoTop - gap - lines.length * lineHeight

    ctx.fillStyle = '#F4F5FA'
    ctx.font = `${style.weight} ${size}px ${style.family}`
    ctx.letterSpacing = `${size * style.tracking}px`

    lines.forEach((line, index) => {
      const progress = easeOutCubic(
        clamp((t - enteredAt - 0.2 - index * style.stagger) / 0.6, 0, 1),
      )
      revealLine(ctx, {
        text: line,
        x: textX,
        y: headlineTop + index * lineHeight,
        lineHeight,
        maxWidth,
        progress,
        mode: style.reveal,
        travel: style.travel,
        opacity: 1,
      })
    })

    ctx.globalAlpha = 1
    geo.headlineTop = headlineTop
    geo.headlineBottom = headlineTop + lines.length * lineHeight
    geo.headlineSize = size
    geo.headlineLines = lines.length
  }

  if (text.subtitle) {
    const sub = { ...BASE_SUBTITLE, ...(style.subtitle ?? {}) }
    const copy = sub.transform === 'uppercase' ? text.subtitle.toUpperCase() : text.subtitle
    // The supporting line lives in the lower band, so it shrinks to fit rather
    // than spilling past the card.
    const band = Math.max(10, bottom - videoBottom - gap)
    let size = Math.max(7, Math.round(w * sub.scale))
    const minSize = Math.max(5, Math.round(size * 0.7))
    let lines = []
    for (;;) {
      ctx.font = `${sub.weight} ${size}px ${sub.family}`
      ctx.letterSpacing = `${size * sub.tracking}px`
      lines = wrapLines(ctx, copy, maxWidth)
      const fits = lines.length <= 2 && lines.length * size * sub.leading <= band
      if (fits || size <= minSize) break
      size -= 1
    }
    const lineHeight = size * sub.leading
    lines = truncateLines(ctx, lines, maxWidth, 2)
    // Set tight under the film, then breathe downward. The cap height is
    // discounted so the visible gap matches the headline's.
    const baseTop = videoBottom + gap - size * sub.trim

    ctx.fillStyle = '#F4F5FA'
    lines.forEach((line, index) => {
      const progress = easeOutCubic(
        clamp((t - enteredAt - 0.44 - index * 0.06) / 0.55, 0, 1),
      )
      revealLine(ctx, {
        text: line,
        x: textX,
        y: baseTop + index * lineHeight,
        lineHeight,
        maxWidth,
        progress,
        mode: style.reveal === 'wipe' ? 'wipe' : 'rise',
        travel: 0.6,
        opacity: 1,
      })
    })

    geo.subtitleTop = baseTop
    geo.subtitleBottom = baseTop + lines.length * lineHeight
    geo.subtitleSize = size
    geo.subtitleLines = lines.length
  }

  // The short violet rule closes the poster under the caption, the way the
  // reference wall runs its tiny credits. Its length rides the energy of the
  // clip, so the card carries a live read of its own footage.
  const markWidth = Math.max(6, w * 0.17)
  const markHeight = Math.max(1, w * 0.009)
  const markY = (geo.subtitleBottom ?? bottom - pad) + pad * 0.32
  const markProgress = easeOutCubic(clamp((t - enteredAt - 0.12) / 0.5, 0, 1))
  const markLive = markWidth * (0.62 + 0.38 * energy)
  ctx.globalAlpha = markProgress
  ctx.fillStyle = '#8057FF'
  ctx.fillRect(textX, markY, Math.max(1, markLive * markProgress), markHeight)

  return geo
}

export function drawTypography(
  ctx,
  { width: W, height: H, text, formatLabel = '16:9', typeStyle = DEFAULT_TYPE_STYLE, frames = [] },
  t,
) {
  if (!W || !H) return []
  const style = STYLE_DEFS[resolveTypeStyle(typeStyle)]
  const geo = []

  ctx.save()
  ctx.textBaseline = 'top'
  ctx.textAlign = 'left'

  for (const frame of frames) {
    const { box } = frame
    if (!box || box.opacity <= 0.003) continue
    ctx.save()
    ctx.globalAlpha = box.opacity
    ctx.translate(box.cx, box.cy)
    ctx.rotate(box.rotation)
    ctx.beginPath()
    ctx.rect(-box.w / 2, -box.h / 2, box.w, box.h)
    ctx.clip()
    geo.push({
      id: frame.segment?.id ?? null,
      lane: frame.segment?.lane ?? null,
      assetId: frame.segment?.assetId ?? null,
      box: {
        x: box.cx - box.w / 2,
        y: box.cy - box.h / 2,
        w: box.w,
        h: box.h,
        cx: box.cx,
        cy: box.cy,
        rotation: box.rotation,
      },
      ...drawFrameText(ctx, frame, text, style, t, W),
    })
    ctx.restore()
  }

  // Stage footer, outside the cards.
  const margin = Math.round(W * 0.021)
  const metaSize = Math.max(7, Math.round(Math.min(W, H) * 0.0155))
  const metaProgress = easeOutCubic(clamp((t - 0.9) / 0.7, 0, 1))
  ctx.font = `400 ${metaSize}px ${MONO}`
  ctx.letterSpacing = `${metaSize * 0.12}px`
  ctx.globalAlpha = 0.34 * metaProgress
  ctx.fillStyle = '#F4F5FA'
  ctx.fillText('VYRA', margin, H - margin - metaSize)
  ctx.textAlign = 'right'
  ctx.letterSpacing = `${metaSize * 0.16}px`
  ctx.fillText(`${formatLabel} · 1080P · 30FPS`, W - margin, H - margin - metaSize)

  ctx.restore()
  return geo
}
