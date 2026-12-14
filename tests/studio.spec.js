import fs from 'node:fs'
import path from 'node:path'
import { expect, test } from '@playwright/test'
import { buildComposition } from '../src/engine/arrange.js'
import { detectTempo } from '../src/engine/tempo.js'
import { audioGainAt, bedOffset, normalizeAudioSettings } from '../src/lib/audio.js'
import { nextBeatAt, normalizeBeat } from '../src/lib/beat.js'

const CLIP = path.resolve('tests/fixtures/sample.mp4')
const HEADLINE = 'EVERY FRAME A MEMORY'
const SUBTITLE = 'Shot on the edge of daylight'
const STAGE = { width: 960, height: 540 }

function readTkhdDimensions(buffer) {
  const marker = buffer.indexOf(Buffer.from('tkhd'))
  if (marker < 0) throw new Error('No tkhd box in the exported file.')
  const start = marker - 4
  const size = buffer.readUInt32BE(start)
  const end = start + size
  return {
    width: Math.round(buffer.readUInt32BE(end - 8) / 65536),
    height: Math.round(buffer.readUInt32BE(end - 4) / 65536),
  }
}

function readMvhdDuration(buffer) {
  const marker = buffer.indexOf(Buffer.from('mvhd'))
  if (marker < 0) throw new Error('No mvhd box in the exported file.')
  const start = marker - 4
  const version = buffer.readUInt8(start + 8)
  if (version === 1) {
    const timescale = buffer.readUInt32BE(start + 28)
    const duration = Number(buffer.readBigUInt64BE(start + 32))
    return duration / timescale
  }
  const timescale = buffer.readUInt32BE(start + 20)
  const duration = buffer.readUInt32BE(start + 24)
  return duration / timescale
}

async function openStudio(page) {
  await page.goto('/')
  await page.getByRole('button', { name: /start a composition/i }).first().click()
  await expect(
    page.getByRole('heading', { name: /create a cinematic composition/i }),
  ).toBeVisible()
}

async function fillBrief(page, { headline = HEADLINE, subtitle = SUBTITLE } = {}) {
  const inputs = page.locator('input[type=text]')
  await inputs.nth(0).fill(headline)
  await inputs.nth(1).fill(subtitle)
}

async function upload(page, count = 1) {
  await page.setInputFiles(
    'input[aria-label="Choose video clips"]',
    count === 1 ? CLIP : Array.from({ length: count }, () => CLIP),
  )
  await expect(page.getByText(`${String(count).padStart(2, '0')}/16`)).toBeVisible()
}

async function create(page) {
  await page.getByRole('button', { name: /create my masterpiece/i }).click()
  await expect(page.getByText('COMPOSITION READY')).toBeVisible({ timeout: 60_000 })
  await expect(page.locator('canvas')).toBeVisible()
}

async function compose(page, { clipCount = 1, headline = HEADLINE, subtitle = SUBTITLE } = {}) {
  await upload(page, clipCount)
  await fillBrief(page, { headline, subtitle })
  await create(page)
}

// A real, tiny WAV so the browser's decoder has something to chew on: mono
// 16-bit PCM, a quiet sine tone, long enough to loop under a short take.
function makeWavBuffer(seconds = 6, sampleRate = 44_100, frequency = 220) {
  const frames = Math.floor(seconds * sampleRate)
  const dataSize = frames * 2
  const buffer = Buffer.alloc(44 + dataSize)
  buffer.write('RIFF', 0)
  buffer.writeUInt32LE(36 + dataSize, 4)
  buffer.write('WAVE', 8)
  buffer.write('fmt ', 12)
  buffer.writeUInt32LE(16, 16)
  buffer.writeUInt16LE(1, 20)
  buffer.writeUInt16LE(1, 22)
  buffer.writeUInt32LE(sampleRate, 24)
  buffer.writeUInt32LE(sampleRate * 2, 28)
  buffer.writeUInt16LE(2, 32)
  buffer.writeUInt16LE(16, 34)
  buffer.write('data', 36)
  buffer.writeUInt32LE(dataSize, 40)
  for (let frame = 0; frame < frames; frame += 1) {
    const sample = Math.sin((2 * Math.PI * frequency * frame) / sampleRate)
    buffer.writeInt16LE(Math.round(sample * 0.55 * 32767), 44 + frame * 2)
  }
  return buffer
}

// A rhythmic WAV: a short decaying knock on every beat of a known tempo.
function makeBeatWavBuffer({
  seconds = 6,
  sampleRate = 44_100,
  bpm = 120,
  offset = 0.05,
} = {}) {
  const frames = Math.floor(seconds * sampleRate)
  const dataSize = frames * 2
  const buffer = Buffer.alloc(44 + dataSize)
  buffer.write('RIFF', 0)
  buffer.writeUInt32LE(36 + dataSize, 4)
  buffer.write('WAVE', 8)
  buffer.write('fmt ', 12)
  buffer.writeUInt32LE(16, 16)
  buffer.writeUInt16LE(1, 20)
  buffer.writeUInt16LE(1, 22)
  buffer.writeUInt32LE(sampleRate, 24)
  buffer.writeUInt32LE(sampleRate * 2, 28)
  buffer.writeUInt16LE(2, 32)
  buffer.writeUInt16LE(16, 34)
  buffer.write('data', 36)
  buffer.writeUInt32LE(dataSize, 40)
  const samples = new Float32Array(frames)
  const period = 60 / bpm
  for (let at = offset; at < seconds; at += period) {
    const start = Math.round(at * sampleRate)
    const span = Math.round(0.05 * sampleRate)
    for (let i = 0; i < span && start + i < frames; i += 1) {
      const env = Math.exp(-i / (span / 4))
      samples[start + i] += Math.sin((2 * Math.PI * 90 * i) / sampleRate) * env * 0.9
    }
  }
  for (let i = 0; i < frames; i += 1) {
    const value = Math.max(-1, Math.min(1, samples[i]))
    buffer.writeInt16LE(Math.round(value * 32767), 44 + i * 2)
  }
  return buffer
}

const BED = makeWavBuffer()
const BED_NAME = 'night-drive.wav'
const PULSE = makeBeatWavBuffer()
const PULSE_NAME = 'pulse-120.wav'

async function addMusic(page) {
  await page.locator('input[aria-label="Add a music track"]').setInputFiles({
    name: BED_NAME,
    mimeType: 'audio/wav',
    buffer: BED,
  })
  await expect(page.getByText(BED_NAME)).toBeVisible({ timeout: 45_000 })
}

async function addPulse(page) {
  await page.locator('input[aria-label="Add a music track"]').setInputFiles({
    name: PULSE_NAME,
    mimeType: 'audio/wav',
    buffer: PULSE,
  })
  await expect(page.getByText(PULSE_NAME)).toBeVisible({ timeout: 45_000 })
}

const pictureOf = (page) =>
  page.evaluate(() =>
    window.__vyraRenderer.manifest.frames.map((segment) => ({
      id: segment.id,
      lane: segment.lane,
      assetId: segment.assetId,
      x: segment.x,
      y: segment.y,
      w: segment.w,
      h: segment.h,
      enterAt: segment.enterAt,
      exitAt: segment.exitAt,
      inPoint: segment.inPoint,
      playable: segment.playable,
      motionCurve: segment.motionCurve,
      motionSpan: segment.motionSpan,
    })),
  )

const boxesAt = (page, t) =>
  page.evaluate((time) => {
    const renderer = window.__vyraRenderer
    if (!renderer) throw new Error('The dev renderer handle is missing.')
    renderer.pause()
    renderer.draw(time)
    return renderer.frameBoxes(time).map(({ segment, box }) => ({
      id: segment.id,
      lane: segment.lane,
      assetId: segment.assetId,
      cx: box.cx,
      cy: box.cy,
      w: box.w,
      h: box.h,
      rotation: box.rotation,
    }))
  }, t)

test('composes a landscape stage', async ({ page }) => {
  await openStudio(page)
  await compose(page)

  await expect
    .poll(() =>
      page.locator('canvas').evaluate((canvas) => ({
        width: canvas.width,
        height: canvas.height,
      })),
    )
    .toEqual(STAGE)

  await expect(page.getByText('16:9 / 1920×1080')).toBeVisible()
  await expect(page.getByText(HEADLINE).first()).toBeVisible()
  await expect(page.getByText('01 FRAMES').first()).toBeVisible()

  const box = await page.locator('canvas').boundingBox()
  expect(box).not.toBeNull()
  expect(Math.abs(box.width / box.height - 16 / 9)).toBeLessThan(0.02)
})

test('renders long copy without overflowing the limit', async ({ page }) => {
  await openStudio(page)
  const headline = 'A CINEMATIC MEMORY OF EVERY SINGLE FRAME'
  const subtitle = 'SHOT ON THE EDGE OF DAYLIGHT WHERE THE CITY MEETS THE WATER'
  expect(headline.length).toBeLessThanOrEqual(48)
  expect(subtitle.length).toBeLessThanOrEqual(64)

  await compose(page, { headline, subtitle })
  await expect(page.getByText(headline).first()).toBeVisible()
  await expect(page.locator('[role="alert"]')).toHaveCount(0)

  const geo = await page.evaluate(() => {
    const renderer = window.__vyraRenderer
    renderer.pause()
    renderer.draw(3)
    return renderer.typeGeo.map((item) => ({
      headlineTop: item.headlineTop,
      headlineBottom: item.headlineBottom,
      subtitleTop: item.subtitleTop,
      subtitleBottom: item.subtitleBottom,
      videoTop: item.videoTop,
      videoBottom: item.videoBottom,
      box: item.box,
    }))
  })
  expect(geo).toHaveLength(1)
  const [frame] = geo
  expect(frame.headlineTop).toBeGreaterThan(-frame.box.h / 2)
  expect(frame.headlineBottom).toBeLessThanOrEqual(frame.videoTop + 0.5)
  expect(frame.subtitleTop).toBeGreaterThanOrEqual(frame.videoBottom - 0.5)
  expect(frame.subtitleBottom).toBeLessThanOrEqual(frame.box.h / 2 + 0.5)
})

test('moves every frame freely without touching its neighbours', async ({ page }) => {
  test.setTimeout(120_000)
  await openStudio(page)
  await compose(page, { clipCount: 5 })

  const duration = await page.evaluate(() => window.__vyraRenderer.manifest.duration)
  expect(duration).toBeGreaterThan(4)

  const first = await boxesAt(page, 2)
  const second = await boxesAt(page, 3.4)

  expect(first).toHaveLength(5)
  expect(second).toHaveLength(5)
  expect(new Set(first.map((frame) => frame.lane)).size).toBe(5)

  // Every card carries the motion curve of the clip it is showing, so the
  // movement answers to the footage rather than to a single global clock.
  const curves = await page.evaluate(() =>
    window.__vyraRenderer.manifest.frames.map((segment) => ({
      id: segment.id,
      curve: segment.motionCurve,
      span: segment.motionSpan,
    })),
  )
  for (const entry of curves) {
    expect(Array.isArray(entry.curve)).toBe(true)
    expect(entry.curve.length).toBeGreaterThanOrEqual(5)
    expect(entry.span).toBeGreaterThan(1)
  }

  // Cards are poster plates: 55% of the stage height at five, and cut taller
  // than 9:16 so the picture can keep its proportion.
  for (const frame of first) {
    expect(frame.h / STAGE.height).toBeGreaterThan(0.52)
    expect(frame.h / STAGE.height).toBeLessThan(0.58)
    expect(frame.w / frame.h).toBeGreaterThan(0.37)
    expect(frame.w / frame.h).toBeLessThan(0.42)
  }

  // The film inside is a true 9:16 window, so portrait footage is never cropped.
  const films = await page.evaluate(() =>
    window.__vyraRenderer
      .frameBoxes(2)
      .map(({ segment, box }) => ({ id: segment.id, w: box.video.w, h: box.video.h })),
  )
  for (const film of films) {
    expect(Math.abs(film.w / film.h - 9 / 16)).toBeLessThan(0.01)
  }

  // The stage pans like a camera: the group's centre slides across the take.
  const meanXu = async (t) => {
    const boxes = await boxesAt(page, t)
    return boxes.reduce((sum, frame) => sum + frame.cx, 0) / boxes.length
  }
  const panTravel = Math.abs((await meanXu(duration - 0.2)) - (await meanXu(1.5)))
  expect(panTravel).toBeGreaterThan(STAGE.width * 0.03)

  // They are scattered, not parked on one line.
  const ys = first.map((frame) => frame.cy)
  expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan(STAGE.height * 0.12)

  // And each one is on the move across the take. Sum the per-step travel, so a
  // card caught at the turn of its slow sine still counts as alive.
  const travel = await page.evaluate(() => {
    const renderer = window.__vyraRenderer
    renderer.pause()
    const prev = new Map()
    const sums = new Map()
    for (let t = 1; t <= 4.5; t += 0.1) {
      for (const { segment, box } of renderer.frameBoxes(t)) {
        const last = prev.get(segment.id)
        if (last) {
          sums.set(
            segment.id,
            (sums.get(segment.id) ?? 0) + Math.hypot(box.cx - last.x, box.cy - last.y),
          )
        }
        prev.set(segment.id, { x: box.cx, y: box.cy })
      }
    }
    return [...sums.values()]
  })
  expect(travel).toHaveLength(5)
  for (const moved of travel) expect(moved).toBeGreaterThan(3)

  const sweep = await page.evaluate((duration) => {
    const renderer = window.__vyraRenderer
    renderer.pause()
    const W = renderer.width
    const H = renderer.height
    const aabb = (box) => {
      const cos = Math.abs(Math.cos(box.rotation || 0))
      const sin = Math.abs(Math.sin(box.rotation || 0))
      const halfW = (cos * box.w + sin * box.h) / 2
      const halfH = (sin * box.w + cos * box.h) / 2
      return { l: box.cx - halfW, r: box.cx + halfW, t: box.cy - halfH, b: box.cy + halfH }
    }
    // The wall is allowed to leave the frame sideways, but only by a trim, and
    // never top or bottom.
    const BLEED = W * 0.05
    const violations = []
    let closest = Infinity
    let leftBleed = 0
    let rightBleed = 0
    for (let t = 1; t <= duration + 0.001; t += 0.1) {
      const boxes = renderer
        .frameBoxes(t)
        .map(({ segment, box }) => ({ id: segment.id, ...aabb(box) }))
      for (let a = 0; a < boxes.length; a += 1) {
        for (let b = a + 1; b < boxes.length; b += 1) {
          const A = boxes[a]
          const B = boxes[b]
          const gap = Math.max(B.l - A.r, A.l - B.r, B.t - A.b, A.t - B.b)
          if (gap < Infinity) closest = Math.min(closest, gap)
          if (gap < 0) violations.push({ t: Number(t.toFixed(2)), a: A.id, b: B.id })
        }
      }
      for (const box of boxes) {
        leftBleed = Math.max(leftBleed, -box.l)
        rightBleed = Math.max(rightBleed, box.r - W)
        if (
          box.l < -BLEED ||
          box.r > W + BLEED ||
          box.t < -12 ||
          box.b > H + 12
        ) {
          violations.push({ t: Number(t.toFixed(2)), offstage: box.id })
        }
      }
    }
    return {
      violations: violations.slice(0, 5),
      closest,
      leftBleed: Math.round(leftBleed),
      rightBleed: Math.round(rightBleed),
    }
  }, duration)

  expect(sweep.violations).toEqual([])
  expect(sweep.closest).toBeGreaterThan(-0.5)
  // The wall really does run past the trim, on both sides of the take.
  expect(sweep.leftBleed).toBeGreaterThan(8)
  expect(sweep.rightBleed).toBeGreaterThan(8)
})

test('runs the wall past the frame without cropping a word', async ({ page }) => {
  test.setTimeout(180_000)
  await openStudio(page)
  await compose(page, { clipCount: 5 })

  const data = await page.evaluate(() => {
    const renderer = window.__vyraRenderer
    renderer.pause()
    const W = renderer.width
    const duration = renderer.manifest.duration
    let filmLeft = 0
    let filmRight = W
    let cropSeen = false
    let count = 0
    const bad = []

    for (let t = 0.5; t <= duration + 0.001; t += 0.5) {
      renderer.draw(t)
      const bounds = new Map(
        renderer.frameBoxes(t).map(({ segment, box }) => {
          const cos = Math.abs(Math.cos(box.rotation || 0))
          const sin = Math.abs(Math.sin(box.rotation || 0))
          const halfW = (cos * box.w + sin * box.h) / 2
          return [segment.id, { l: box.cx - halfW, r: box.cx + halfW }]
        }),
      )
      count = Math.max(count, renderer.typeGeo.length)
      for (const item of renderer.typeGeo) {
        if (item.textLeft < -0.5 || item.textRight > W + 0.5) {
          bad.push({
            t: Number(t.toFixed(1)),
            id: item.id,
            left: Math.round(item.textLeft),
            right: Math.round(item.textRight),
          })
        }
        const bound = bounds.get(item.id)
        if (!bound) continue
        filmLeft = Math.min(filmLeft, bound.l)
        filmRight = Math.max(filmRight, bound.r)
        if (bound.l < -2 || bound.r > W + 2) cropSeen = true
      }
    }

    return {
      bad: bad.slice(0, 5),
      filmLeft: Math.round(filmLeft),
      filmRight: Math.round(filmRight),
      cropSeen,
      count,
    }
  })

  expect(data.count).toBe(5)
  // No word ever leaves the stage, at any point, on any plate.
  expect(data.bad).toEqual([])
  // And the pictures do: the wall is a crop of a larger set of plates.
  expect(data.cropSeen).toBe(true)
  expect(data.filmLeft).toBeLessThan(-6)
  expect(data.filmRight).toBeGreaterThan(STAGE.width + 6)
})

test('rolls a sixth clip into the first free frame', async ({ page }) => {
  test.setTimeout(120_000)
  await openStudio(page)
  await compose(page, { clipCount: 6 })

  const manifest = await page.evaluate(() => {
    const renderer = window.__vyraRenderer
    return {
      duration: renderer.manifest.duration,
      frameCount: renderer.manifest.frameCount,
      segments: renderer.manifest.frames.map((segment) => ({
        id: segment.id,
        lane: segment.lane,
        assetId: segment.assetId,
        enterAt: segment.enterAt,
        exitAt: segment.exitAt,
        playable: segment.playable,
      })),
      swaps: renderer.manifest.swaps,
    }
  })

  expect(manifest.frameCount).toBe(5)
  expect(manifest.segments).toHaveLength(6)
  expect(manifest.swaps).toBe(1)

  const lanes = new Map()
  for (const segment of manifest.segments) {
    lanes.set(segment.lane, (lanes.get(segment.lane) ?? 0) + 1)
  }
  expect([...lanes.values()].sort()).toEqual([1, 1, 1, 1, 2])

  // The first card on the reused lane is the one that hands over; the other
  // lanes run out and fade, so only one card is left to end the take.
  const replaced = manifest.segments.find((segment) => segment.lane === 2 && segment.exitAt != null)
  const newcomer = manifest.segments.find(
    (segment) => segment.lane === replaced.lane && segment.id !== replaced.id,
  )
  expect(newcomer).toBeTruthy()
  expect(newcomer.enterAt).toBeGreaterThan(replaced.exitAt)

  const early = await boxesAt(page, 0.6)
  const late = await boxesAt(page, 7)
  expect(early).toHaveLength(5)
  expect(late).toHaveLength(1)
  expect(late[0].assetId).toBe(newcomer.assetId)
  expect(late[0].lane).toBe(newcomer.lane)

  const earlyFrame = early.find((frame) => frame.lane === replaced.lane)
  expect(earlyFrame.id).toBe(replaced.id)

  const sweep = await page.evaluate((duration) => {
    const renderer = window.__vyraRenderer
    renderer.pause()
    const seen = new Set()
    const counts = []
    for (let t = 0; t <= duration + 0.001; t += 0.125) {
      const frames = renderer.frameBoxes(t)
      counts.push({ t: Number(t.toFixed(3)), count: frames.length })
      for (const frame of frames) seen.add(frame.segment.id)
    }
    return { counts, seen: [...seen] }
  }, manifest.duration)
  expect(sweep.seen).toHaveLength(6)
  for (const row of sweep.counts) {
    if (row.t < 1) continue
    expect(row.count).toBeGreaterThanOrEqual(1)
    expect(row.count).toBeLessThanOrEqual(5)
  }
})

test('hugs the film with headline and subtitle in every type voice', async ({ page }) => {
  test.setTimeout(120_000)
  await openStudio(page)
  await compose(page, { clipCount: 3 })

  const composition = () =>
    page.evaluate(() => {
      const renderer = window.__vyraRenderer
      return {
        id: renderer.manifest.id,
        typeStyle: renderer.manifest.typeStyle,
        frames: renderer.manifest.frames.map((segment) => ({
          id: segment.id,
          lane: segment.lane,
          x: segment.x,
          y: segment.y,
          w: segment.w,
          h: segment.h,
        })),
      }
    })

  const before = await composition()
  expect(before.typeStyle).toBe('plate')
  await page.evaluate(() => {
    window.__vyraRenderer.__qaStamp = 1
  })

  for (const voice of ['plate', 'editorial', 'monument', 'terminal']) {
    if (voice !== 'plate') {
      await page
        .getByRole('group', { name: 'Headline style' })
        .getByRole('button', { name: new RegExp(voice, 'i') })
        .click()
      await expect
        .poll(() => page.evaluate(() => window.__vyraRenderer?.manifest?.typeStyle), {
          timeout: 30_000,
        })
        .toBe(voice)
    }

    const voiceState = await composition()
    expect(voiceState.id).toBe(before.id)
    expect(voiceState.frames).toEqual(before.frames)

    const geo = await page.evaluate(() => {
      const renderer = window.__vyraRenderer
      renderer.pause()
      renderer.draw(3)
      return renderer.typeGeo.map((item) => ({
        lane: item.lane,
        box: item.box,
        bandTop: item.bandTop,
        bandBottom: item.bandBottom,
        videoTop: item.videoTop,
        videoBottom: item.videoBottom,
        headlineTop: item.headlineTop,
        headlineBottom: item.headlineBottom,
        subtitleTop: item.subtitleTop,
        subtitleBottom: item.subtitleBottom,
      }))
    })

    expect(geo).toHaveLength(3)
    for (const frame of geo) {
      const top = -frame.box.h / 2
      const bottom = frame.box.h / 2
      // The film is centred in the card: equal bands, top and bottom.
      expect(Math.abs(frame.bandTop - frame.bandBottom)).toBeLessThan(0.5)
      // The words live in the matte, never on the film.
      expect(frame.headlineTop).toBeGreaterThan(top)
      expect(frame.headlineBottom).toBeLessThanOrEqual(frame.videoTop + 0.5)
      expect(frame.subtitleTop).toBeGreaterThanOrEqual(frame.videoBottom - 0.5)
      expect(frame.subtitleBottom).toBeLessThanOrEqual(bottom + 0.5)
      // And both lines sit tight against it, not floating in the band.
      const headlineGap = frame.videoTop - frame.headlineBottom
      const subtitleGap = frame.subtitleTop - frame.videoBottom
      expect(headlineGap).toBeGreaterThanOrEqual(0)
      expect(headlineGap).toBeLessThan(frame.box.w * 0.06)
      expect(subtitleGap).toBeGreaterThanOrEqual(-0.5)
      expect(subtitleGap).toBeLessThan(frame.box.w * 0.06)
    }
  }

  expect(await page.evaluate(() => window.__vyraRenderer.__qaStamp === 1)).toBe(true)
})

test('shows the footage in its own colour', async ({ page }) => {
  test.setTimeout(120_000)
  await openStudio(page)
  await compose(page, { clipCount: 3 })

  await expect(
    page
      .getByRole('group', { name: 'Grade and look' })
      .getByRole('button', { name: /natural/i }),
  ).toHaveAttribute('aria-pressed', 'true')

  const stats = await page.evaluate(async () => {
    const renderer = window.__vyraRenderer
    renderer.pause()
    await renderer.seekTo(3, { force: true })
    renderer.draw(3)
    await new Promise((resolve) => requestAnimationFrame(() => resolve()))
    renderer.draw(3)

    const ctx = renderer.canvas.getContext('2d')
    let sum = 0
    let max = 0
    let count = 0
    for (const { box } of renderer.frameBoxes(3)) {
      const video = box.video
      const w = Math.round(video.w * 0.7)
      const h = Math.round(video.h * 0.7)
      const x = Math.max(0, Math.round(video.cx - w / 2))
      const y = Math.max(0, Math.round(video.cy - h / 2))
      const data = ctx.getImageData(
        x,
        y,
        Math.min(w, renderer.width - x),
        Math.min(h, renderer.height - y),
      ).data
      for (let i = 0; i < data.length; i += 20) {
        const r = data[i]
        const g = data[i + 1]
        const b = data[i + 2]
        const high = Math.max(r, g, b)
        const low = Math.min(r, g, b)
        const saturation = high === 0 ? 0 : (high - low) / high
        sum += saturation
        max = Math.max(max, saturation)
        count += 1
      }
    }
    return { look: renderer.manifest.look, average: sum / count, max }
  })

  expect(stats.look).toBe('natural')
  expect(stats.average).toBeGreaterThan(0.12)
  expect(stats.max).toBeGreaterThan(0.35)
})

test('restores the draft after a reload', async ({ page }) => {
  await openStudio(page)
  await upload(page)
  await fillBrief(page)
  await page
    .getByRole('group', { name: 'Headline style' })
    .getByRole('button', { name: /monument/i })
    .click()
  await page
    .getByRole('group', { name: 'Grade and look' })
    .getByRole('button', { name: /silver/i })
    .click()
  await create(page)

  await expect
    .poll(
      () =>
        page.evaluate(
          () =>
            new Promise((resolve) => {
              const request = indexedDB.open('vyra-studio')
              request.onerror = () => resolve(false)
              request.onsuccess = () => {
                const db = request.result
                if (!db.objectStoreNames.contains('session')) return resolve(false)
                const get = db
                  .transaction('session', 'readonly')
                  .objectStore('session')
                  .get('current')
                get.onsuccess = () => resolve(Boolean(get.result?.manifest))
                get.onerror = () => resolve(false)
              }
            }),
        ),
      { timeout: 15_000 },
    )
    .toBe(true)

  page.once('dialog', (dialog) => dialog.accept())
  await page.reload()
  await page.getByRole('button', { name: /start a composition/i }).first().click()

  await expect(page.getByText('COMPOSITION READY')).toBeVisible({ timeout: 60_000 })
  await expect(page.getByText(HEADLINE).first()).toBeVisible()
  await expect(page.getByText('16:9 / 1920×1080')).toBeVisible()
  await expect(page.getByText('1 CLIPS')).toBeVisible()
  await expect(
    page
      .getByRole('group', { name: 'Headline style' })
      .getByRole('button', { name: /monument/i }),
  ).toHaveAttribute('aria-pressed', 'true')
  await expect
    .poll(() => page.evaluate(() => window.__vyraRenderer?.manifest?.typeStyle))
    .toBe('monument')
  await expect(
    page
      .getByRole('group', { name: 'Grade and look' })
      .getByRole('button', { name: /silver/i }),
  ).toHaveAttribute('aria-pressed', 'true')
  await expect
    .poll(() => page.evaluate(() => window.__vyraRenderer?.manifest?.look))
    .toBe('silver')
})

test('exports a real landscape MP4', async ({ page }) => {
  test.setTimeout(300_000)
  await openStudio(page)
  await compose(page)

  const take = await page.evaluate(() => window.__vyraRenderer.manifest.duration)

  const downloadPromise = page.waitForEvent('download', { timeout: 240_000 })
  await page.getByRole('button', { name: /export mp4/i }).click()
  const download = await downloadPromise
  const filePath = await download.path()
  expect(filePath).toBeTruthy()

  const buffer = fs.readFileSync(filePath)
  expect(buffer.length).toBeGreaterThan(500_000)
  expect(buffer.toString('utf8', 4, 8)).toBe('ftyp')
  expect(readTkhdDimensions(buffer)).toEqual({ width: 1920, height: 1080 })

  const duration = readMvhdDuration(buffer)
  expect(Math.abs(duration - take)).toBeLessThan(0.2)
})

function makeClip(index, duration) {
  return {
    id: `clip-${index}`,
    name: `clip-${String(index).padStart(2, '0')}.mp4`,
    size: 1024 * 1024,
    duration,
    orientation: 'portrait',
    brightness: 0.5,
    detail: 0.5,
    motion: 0.5,
    curve: [0.25, 0.45, 0.65, 0.5, 0.35],
  }
}

test('plays every clip from its first frame to its last', async () => {
  const clips = [4.2, 7.5, 5.9].map((duration, index) => makeClip(index, duration))
  const composition = buildComposition({ clips, headline: 'H', subtitle: 'S', nonce: 1 })

  for (const segment of composition.frames) {
    const clip = clips.find((item) => item.id === segment.assetId)
    expect(segment.inPoint).toBe(0)
    expect(segment.playable).toBeCloseTo(clip.duration, 3)
  }

  const lastEnd = Math.max(
    ...composition.frames.map((segment) => segment.enterAt + segment.playable),
  )
  expect(composition.duration).toBeCloseTo(lastEnd + 0.6, 2)
  // The clip that closes the shot is held through the global fade; every lane
  // that ran out earlier fades on its own.
  const finals = new Map()
  for (const segment of composition.frames) {
    const previous = finals.get(segment.lane)
    if (!previous || segment.enterAt > previous.enterAt) finals.set(segment.lane, segment)
  }
  const held = [...finals.values()].filter((segment) => segment.exitAt == null)
  expect(held).toHaveLength(1)
  expect(held[0].enterAt + held[0].playable).toBeCloseTo(lastEnd, 3)
})

test('queues sixteen clips across five lanes', async () => {
  const clips = Array.from({ length: 16 }, (_, index) =>
    makeClip(index, 3 + (index % 4)),
  )
  const composition = buildComposition({ clips, headline: 'H', subtitle: 'S', nonce: 2 })

  expect(composition.frameCount).toBe(5)
  expect(composition.frames).toHaveLength(16)
  expect(composition.swaps).toBe(11)

  const lanes = new Map()
  for (const segment of composition.frames) {
    lanes.set(segment.lane, (lanes.get(segment.lane) ?? 0) + 1)
    const clip = clips.find((item) => item.id === segment.assetId)
    expect(segment.inPoint).toBe(0)
    expect(segment.playable).toBeCloseTo(clip.duration, 3)
  }
  expect(lanes.size).toBe(5)
  // Every queued clip lands on a lane, so no clip is dropped.
  expect([...lanes.values()].reduce((sum, count) => sum + count, 0)).toBe(16)

  const lastEnd = Math.max(
    ...composition.frames.map((segment) => segment.enterAt + segment.playable),
  )
  expect(composition.duration).toBeCloseTo(lastEnd + 0.6, 2)
})

test('accepts sixteen clips in the studio', async ({ page }) => {
  test.setTimeout(180_000)
  await openStudio(page)
  await upload(page, 16)

  await expect(page.getByText('16/16')).toBeVisible()
  await expect(page.getByRole('button', { name: /^Remove / })).toHaveCount(16)
})

test('loops a trimmed bed and lands its fades on the take', () => {
  const bed = { trimStart: 2, loop: true, volume: 0.8, fadeIn: 1, fadeOut: 1 }

  // A 10 s track trimmed to 2 s leaves an 8 s loop that never jumps back to 0.
  expect(bedOffset(0, bed, 10)).toBeCloseTo(2, 3)
  expect(bedOffset(3, bed, 10)).toBeCloseTo(5, 3)
  expect(bedOffset(9, bed, 10)).toBeCloseTo(3, 3)

  // Without looping the bed simply runs out at the end of the track.
  expect(bedOffset(0, { ...bed, loop: false }, 10)).toBeCloseTo(2, 3)
  expect(bedOffset(7.5, { ...bed, loop: false }, 10)).toBeCloseTo(9.5, 3)
  expect(bedOffset(8.5, { ...bed, loop: false }, 10)).toBeNull()

  // Fade up, hold, fade down, and both ends meet the take exactly.
  expect(audioGainAt(0, bed, 6)).toBeCloseTo(0, 3)
  expect(audioGainAt(0.5, bed, 6)).toBeCloseTo(0.4, 3)
  expect(audioGainAt(3, bed, 6)).toBeCloseTo(0.8, 3)
  expect(audioGainAt(5.5, bed, 6)).toBeCloseTo(0.4, 3)
  expect(audioGainAt(6, bed, 6)).toBeCloseTo(0, 3)

  // Trim and level are clamped to what the track can actually do.
  const normalized = normalizeAudioSettings({ trimStart: 99, volume: 4, fadeIn: -2 }, 10, 6)
  expect(normalized.trimStart).toBeCloseTo(9.95, 2)
  expect(normalized.volume).toBe(1)
  expect(normalized.fadeIn).toBe(0)
})

function clickBuffer({ bpm = 120, offset = 0.05, seconds = 8, sampleRate = 48_000 }) {
  const length = Math.round(seconds * sampleRate)
  const data = new Float32Array(length)
  const period = 60 / bpm
  for (let at = offset; at < seconds; at += period) {
    const start = Math.round(at * sampleRate)
    const span = Math.round(0.05 * sampleRate)
    for (let i = 0; i < span && start + i < length; i += 1) {
      const env = Math.exp(-i / (span / 4))
      data[start + i] += Math.sin((2 * Math.PI * 90 * i) / sampleRate) * env * 0.9
    }
  }
  return {
    sampleRate,
    length,
    duration: seconds,
    numberOfChannels: 1,
    getChannelData: () => data,
  }
}

test('reads tempo and phase from a rhythmic track and ignores a steady tone', () => {
  const fast = detectTempo(clickBuffer({ bpm: 120, offset: 0.05 }))
  expect(fast).not.toBeNull()
  expect(Math.abs(fast.bpm - 120)).toBeLessThan(1.5)
  expect(Math.abs(fast.offset - 0.05)).toBeLessThan(0.03)

  const slow = detectTempo(clickBuffer({ bpm: 90, offset: 0.2 }))
  expect(slow).not.toBeNull()
  expect(Math.abs(slow.bpm - 90)).toBeLessThan(1.5)
  expect(Math.abs(slow.offset - 0.2)).toBeLessThan(0.03)

  const length = 48_000 * 4
  const tone = new Float32Array(length)
  for (let i = 0; i < length; i += 1) {
    tone[i] = Math.sin((2 * Math.PI * 220 * i) / 48_000) * 0.55
  }
  const steady = {
    sampleRate: 48_000,
    length,
    duration: 4,
    numberOfChannels: 1,
    getChannelData: () => tone,
  }
  expect(detectTempo(steady)).toBeNull()
})

test('keeps the beat grid in phase across a loop and a trim', () => {
  const grid = { bpm: 100, period: 0.6, offset: 0.1 }
  const looped = { duration: 2, trimStart: 0, loop: true }
  expect(nextBeatAt(0, grid, looped)).toBeCloseTo(0.1, 6)
  expect(nextBeatAt(1.91, grid, looped)).toBeCloseTo(2.1, 6)
  expect(nextBeatAt(2.1, grid, looped)).toBeCloseTo(2.1, 6)

  const trimmed = { duration: 2, trimStart: 0.35, loop: false }
  expect(nextBeatAt(0, grid, trimmed)).toBeCloseTo(0.35, 6)
  expect(nextBeatAt(0.36, grid, trimmed)).toBeCloseTo(0.95, 6)
  expect(nextBeatAt(1.6, grid, trimmed)).toBeNull()

  // Near-zero phases fold to zero so a track that opens on a beat does too.
  expect(normalizeBeat({ bpm: 119.8, period: 0.5009, offset: 0.49 }).offset).toBe(0)
})

test('lands entrances on consecutive beats without moving the layout', () => {
  const clips = [3.5, 4.2, 5.1].map((duration, index) => makeClip(index, duration))
  const bed = {
    id: 'track-1',
    name: 'pulse.wav',
    duration: 30,
    trimStart: 0,
    loop: true,
    volume: 1,
    fadeIn: 0.4,
    fadeOut: 0.6,
    beat: { bpm: 120, offset: 0.1, period: 0.5 },
  }

  const plain = buildComposition({ clips, headline: 'H', subtitle: 'S', nonce: 3 })
  const synced = buildComposition({ clips, headline: 'H', subtitle: 'S', nonce: 3, audio: bed })

  // Same seed, lanes, paths and motion curves; only the clock changes.
  expect(synced.seed).toBe(plain.seed)
  expect(synced.audio.beat).toEqual({ bpm: 120, offset: 0.1, period: 0.5 })
  for (let index = 0; index < plain.frames.length; index += 1) {
    for (const key of ['lane', 'assetId', 'x', 'y', 'w', 'h', 'ax', 'ay', 'spin']) {
      expect(synced.frames[index][key]).toBe(plain.frames[index][key])
    }
  }

  const opening = synced.frames
    .slice(0, 3)
    .map((frame) => frame.enterAt)
    .sort((a, b) => a - b)
  expect(opening[0]).toBeCloseTo(0.1, 3)
  expect(opening[1] - opening[0]).toBeCloseTo(0.5, 3)
  expect(opening[2] - opening[1]).toBeCloseTo(0.5, 3)

  // A trimmed track starts its grid at the first audible beat.
  const trimmed = buildComposition({
    clips,
    headline: 'H',
    subtitle: 'S',
    nonce: 3,
    audio: { ...bed, trimStart: 0.3 },
  })
  const firstTrimmed = Math.min(
    ...trimmed.frames.slice(0, 3).map((frame) => frame.enterAt),
  )
  expect(firstTrimmed).toBeCloseTo(0.3, 3)

  // Handovers land on the grid too, across a longer queue.
  const many = Array.from({ length: 6 }, (_, index) => makeClip(index, 2.2))
  const queued = buildComposition({
    clips: many,
    headline: 'H',
    subtitle: 'S',
    nonce: 4,
    audio: bed,
  })
  for (const frame of queued.frames) {
    const position = (frame.enterAt - 0.1) / 0.5
    expect(Math.abs(position - Math.round(position))).toBeLessThan(0.01)
  }

  // Without a detected pulse the original stagger and take are untouched.
  const silent = buildComposition({
    clips,
    headline: 'H',
    subtitle: 'S',
    nonce: 3,
    audio: { ...bed, beat: null },
  })
  expect(silent.frames.map((frame) => frame.enterAt)).toEqual(
    plain.frames.map((frame) => frame.enterAt),
  )
  expect(silent.duration).toBe(plain.duration)
})

test('keeps the master silent when no track is attached', async ({ page }) => {
  test.setTimeout(300_000)
  await openStudio(page)
  await compose(page)

  expect(await page.evaluate(() => window.__vyraRenderer.manifest.audio)).toBeNull()
  await expect(page.getByText('SILENT').first()).toBeVisible()

  const downloadPromise = page.waitForEvent('download', { timeout: 240_000 })
  await page.getByRole('button', { name: /export mp4/i }).click()
  const filePath = await (await downloadPromise).path()
  const buffer = fs.readFileSync(filePath)

  expect(buffer.toString('utf8', 4, 8)).toBe('ftyp')
  expect(buffer.includes(Buffer.from('soun'))).toBe(false)
  expect(buffer.includes(Buffer.from('mp4a'))).toBe(false)
})

test('adds a music bed without moving a single frame', async ({ page }) => {
  test.setTimeout(180_000)
  // Watch the real audio graph: the preview must start a buffer source, not
  // merely store a descriptor.
  await page.addInitScript(() => {
    window.__vyraAudioProbe = { starts: 0 }
    const start = AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start = function patchedStart(...args) {
      window.__vyraAudioProbe.starts += 1
      return start.apply(this, args)
    }
  })
  await openStudio(page)
  await compose(page, { clipCount: 2 })

  const before = await pictureOf(page)
  const id = await page.evaluate(() => window.__vyraRenderer.manifest.id)

  await addMusic(page)
  await expect(page.getByText('AAC 48K')).toBeVisible()
  await expect
    .poll(() => page.evaluate(() => window.__vyraAudioProbe.starts), { timeout: 15_000 })
    .toBeGreaterThan(0)

  const descriptor = await page.evaluate(() => window.__vyraRenderer.manifest.audio)
  expect(descriptor.name).toBe(BED_NAME)
  expect(descriptor.loop).toBe(true)
  expect(descriptor.volume).toBe(1)
  expect(descriptor.fadeIn).toBeCloseTo(0.4, 3)
  expect(descriptor.fadeOut).toBeCloseTo(0.6, 3)
  expect(descriptor.trimStart).toBe(0)
  // Only the descriptor reaches the manifest: no blob, no decoded buffer.
  expect(Object.keys(descriptor).sort()).toEqual([
    'beat',
    'duration',
    'fadeIn',
    'fadeOut',
    'id',
    'loop',
    'name',
    'trimStart',
    'volume',
  ])
  // A steady tone has no pulse, so the timing is untouched as well.
  expect(descriptor.beat).toBeNull()

  // Same seed, same lanes, same motion curves: the bed is an overlay.
  expect(await page.evaluate(() => window.__vyraRenderer.manifest.id)).toBe(id)
  expect(await pictureOf(page)).toEqual(before)

  // Muting is a preview courtesy; it cannot touch the master.
  await page.getByRole('button', { name: 'Mute preview music' }).click()
  await expect(page.getByText('MUTED IN PREVIEW')).toBeVisible()
  expect(await page.evaluate(() => window.__vyraRenderer.manifest.audio.volume)).toBe(1)
  expect(await pictureOf(page)).toEqual(before)
})

test('enters every card on the beat when the track has a pulse', async ({ page }) => {
  test.setTimeout(180_000)
  await openStudio(page)
  await compose(page, { clipCount: 3 })
  const before = await pictureOf(page)
  const id = await page.evaluate(() => window.__vyraRenderer.manifest.id)

  await addPulse(page)
  await expect(page.getByText('120 BPM', { exact: true })).toBeVisible()

  const beat = await page.evaluate(() => window.__vyraRenderer.manifest.audio.beat)
  expect(beat).not.toBeNull()
  expect(Math.abs(beat.bpm - 120)).toBeLessThan(1.5)
  expect(Math.abs(beat.offset - 0.05)).toBeLessThan(0.03)

  const after = await pictureOf(page)
  // The seed, lanes and paths never move; only the entrance clock follows the
  // music.
  expect(await page.evaluate(() => window.__vyraRenderer.manifest.id)).toBe(id)
  for (let index = 0; index < before.length; index += 1) {
    expect(after[index].lane).toBe(before[index].lane)
    expect(after[index].assetId).toBe(before[index].assetId)
    for (const key of ['x', 'y', 'w', 'h']) {
      expect(after[index][key]).toBe(before[index][key])
    }
  }

  const opening = after
    .slice(0, 3)
    .map((frame) => frame.enterAt)
    .sort((a, b) => a - b)
  expect(opening[0]).toBeCloseTo(beat.offset, 2)
  expect(opening[1] - opening[0]).toBeCloseTo(beat.period, 2)
  expect(opening[2] - opening[1]).toBeCloseTo(beat.period, 2)

  // Taking the track away returns the original stagger and the original take.
  await page.getByRole('button', { name: 'Remove music track' }).click()
  await expect(page.getByText('SILENT').first()).toBeVisible()
  expect(await pictureOf(page)).toEqual(before)
})

test('mixes the bed into the exported MP4', async ({ page }) => {
  test.setTimeout(300_000)
  await openStudio(page)
  await compose(page)
  await addMusic(page)

  const take = await page.evaluate(() => window.__vyraRenderer.manifest.duration)

  const downloadPromise = page.waitForEvent('download', { timeout: 240_000 })
  await page.getByRole('button', { name: /export mp4/i }).click()
  const filePath = await (await downloadPromise).path()
  const buffer = fs.readFileSync(filePath)

  expect(buffer.toString('utf8', 4, 8)).toBe('ftyp')
  // A real second track in the file, not a silent placeholder.
  expect(buffer.includes(Buffer.from('soun'))).toBe(true)
  expect(buffer.includes(Buffer.from('mp4a'))).toBe(true)
  // The muxed file still runs to the take's own length.
  expect(Math.abs(readMvhdDuration(buffer) - take)).toBeLessThan(0.25)
})

test('restores the music bed with the draft', async ({ page }) => {
  test.setTimeout(180_000)
  await openStudio(page)
  await compose(page)
  await addPulse(page)

  const stored = (store) =>
    page.evaluate(
      (name) =>
        new Promise((resolve) => {
          const request = indexedDB.open('vyra-studio')
          request.onerror = () => resolve(false)
          request.onsuccess = () => {
            const db = request.result
            if (!db.objectStoreNames.contains(name)) return resolve(false)
            const get = db.transaction(name, 'readonly').objectStore(name).get('current')
            get.onsuccess = () => resolve(Boolean(get.result))
            get.onerror = () => resolve(false)
          }
        }),
      store,
    )

  await expect.poll(() => stored('audio'), { timeout: 15_000 }).toBe(true)
  await expect.poll(() => stored('session'), { timeout: 15_000 }).toBe(true)

  page.once('dialog', (dialog) => dialog.accept())
  await page.reload()
  await page.getByRole('button', { name: /start a composition/i }).first().click()

  await expect(page.getByText('COMPOSITION READY')).toBeVisible({ timeout: 60_000 })
  await expect(page.getByText(PULSE_NAME)).toBeVisible({ timeout: 30_000 })
  await expect(page.getByText('AAC 48K')).toBeVisible()
  await expect
    .poll(() => page.evaluate(() => window.__vyraRenderer?.manifest?.audio?.name))
    .toBe(PULSE_NAME)
  // The settings and the detected tempo travel with the blob.
  expect(
    await page.evaluate(() => window.__vyraRenderer.manifest.audio.loop),
  ).toBe(true)
  expect(
    await page.evaluate(() => window.__vyraRenderer.manifest.audio.beat?.bpm),
  ).toBeGreaterThan(118)
  await expect(page.getByText('120 BPM', { exact: true })).toBeVisible()
})
