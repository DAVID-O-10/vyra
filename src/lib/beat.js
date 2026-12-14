/*
 * The beat grid.
 *
 * A track may carry a detected pulse — a tempo and the time of its first beat
 * inside the file. When it does, the cards assemble on consecutive beats
 * instead of the fixed sixteenth-note stagger. Nothing else about the
 * arrangement moves: the seed, the lanes, the paths and the footage curves are
 * exactly the same with or without music.
 *
 * The grid is read in track time and mapped into take time, so a trimmed start
 * and a looping bed both stay honest: the first card lands on the first beat
 * that is actually audible in the take.
 */
export const TEMPO = {
  minBpm: 75,
  maxBpm: 160,
}

const MIN_PERIOD = 60 / 200
const MAX_PERIOD = 60 / 60

function round(value, places) {
  const scale = 10 ** places
  return Math.round(value * scale) / scale
}

/*
 * Accept a beat from a descriptor or a draft and return a clean grid, or null
 * when there is nothing usable. Period is the source of truth; bpm is derived
 * so the two can never disagree.
 */
export function normalizeBeat(beat) {
  if (!beat) return null
  const rawPeriod = Number(beat.period)
  const rawBpm = Number(beat.bpm)
  const period =
    Number.isFinite(rawPeriod) && rawPeriod >= MIN_PERIOD && rawPeriod <= MAX_PERIOD
      ? rawPeriod
      : Number.isFinite(rawBpm) && rawBpm > 0
        ? 60 / rawBpm
        : null
  if (!period || period < MIN_PERIOD || period > MAX_PERIOD) return null

  const rawOffset = Number(beat.offset)
  const wrapped = Number.isFinite(rawOffset)
    ? ((rawOffset % period) + period) % period
    : 0
  const snapped = period - wrapped < 0.025 ? 0 : wrapped
  const offset = round(snapped, 3)

  return {
    bpm: round(60 / period, 1),
    offset,
    period: round(period, 4),
  }
}

/*
 * The first beat at or after a point in the take, in take time. `bed` carries
 * the track length, the trim point and whether the bed loops, so a looping
 * track is followed across its wrap instead of drifting out of phase.
 *
 * Returns null when the bed has run out (no loop) or the grid cannot be heard
 * in the current loop segment.
 */
export function nextBeatAt(takeTime, beat, bed) {
  const grid = normalizeBeat(beat)
  if (!grid || !bed) return null

  const track = Math.max(0.05, Number(bed.duration) || 0)
  const trim = Math.max(
    0,
    Math.min(Number(bed.trimStart) || 0, Math.max(0, track - 0.05)),
  )
  const loop = bed.loop !== false
  const length = Math.max(0.05, track - trim)
  const t = Math.max(0, Number(takeTime) || 0)
  const EPS = 1e-7

  // The first grid point at or after a track time.
  const beatAfter = (trackTime) =>
    grid.offset +
    Math.ceil((trackTime - grid.offset) / grid.period - EPS) * grid.period

  if (!loop) {
    if (t > length + EPS) return null
    const nextTrack = beatAfter(trim + t)
    if (nextTrack > track + EPS) return null
    return Math.max(t, nextTrack - trim)
  }

  const cycle = Math.floor(t / length)
  const trackTime = trim + (t - cycle * length)
  const inCycle = beatAfter(trackTime)

  if (inCycle <= track + EPS && inCycle < trim + length - EPS) {
    return Math.max(t, cycle * length + (inCycle - trim))
  }

  // This cycle's last beat has already passed; take the first beat after the
  // track wraps back to the trim point.
  const restart = beatAfter(trim)
  if (restart >= trim + length - EPS || restart > track + EPS) return null
  return Math.max(t, (cycle + 1) * length + (restart - trim))
}
