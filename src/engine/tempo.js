import { TEMPO } from '../lib/beat'

/*
 * Tempo, read from the decoded bed.
 *
 * The detector builds a short-term RMS envelope, keeps only its rises (the
 * attacks), and autocorrelates that onset signal across the beat periods we
 * care about. A gentle preference around 120 BPM settles the common half/double
 * ambiguity; a clear winner becomes the grid, and a steady tone, a pad or noise
 * returns null so the picture keeps its original timing.
 *
 * It runs on the whole track, at roughly 10 ms per frame, and never touches the
 * network. Everything is plain arrays so it can be tested without a browser.
 */

const FRAME_SECONDS = 0.01067
const MIN_CONFIDENCE = 1.8
const MIN_PULSE = 0.02

function envelope(buffer) {
  const sampleRate = Number(buffer?.sampleRate) || 0
  const length = Number(buffer?.length) || 0
  if (!sampleRate || length < sampleRate * 2) return null

  const channels = Math.max(1, Math.min(4, Number(buffer.numberOfChannels) || 1))
  const data = []
  for (let channel = 0; channel < channels; channel += 1) {
    const samples = buffer.getChannelData?.(channel)
    if (!samples) return null
    data.push(samples)
  }

  const hop = Math.max(1, Math.round(sampleRate * FRAME_SECONDS))
  const frames = Math.floor(length / hop)
  if (frames < 120) return null

  const energy = new Float32Array(frames)
  let rmsTotal = 0
  for (let frame = 0; frame < frames; frame += 1) {
    const start = frame * hop
    const end = start + hop
    let sum = 0
    if (channels === 1) {
      const samples = data[0]
      for (let index = start; index < end; index += 1) {
        const value = samples[index]
        sum += value * value
      }
    } else {
      for (let index = start; index < end; index += 1) {
        let value = 0
        for (let channel = 0; channel < channels; channel += 1) {
          value += data[channel][index]
        }
        value /= channels
        sum += value * value
      }
    }
    const rms = Math.sqrt(sum / hop)
    energy[frame] = rms
    rmsTotal += rms
  }

  const rmsMean = rmsTotal / frames
  if (!(rmsMean > 1e-5)) return null

  const onset = new Float32Array(frames)
  // The first frame is a rise from silence, so a track that opens on a beat
  // still counts that beat.
  onset[0] = energy[0]
  let onsetTotal = energy[0]
  let onsetPeak = energy[0]
  for (let frame = 1; frame < frames; frame += 1) {
    const rise = energy[frame] - energy[frame - 1]
    if (rise > 0) {
      onset[frame] = rise
      onsetTotal += rise
      if (rise > onsetPeak) onsetPeak = rise
    }
  }
  const onsetMean = onsetTotal / frames
  // A steady tone, a pad or room noise carries no usable pulse: its attacks are
  // both rare relative to its level and shallow relative to one another.
  if (!(onsetMean > rmsMean * 0.02)) return null
  if (!(onsetPeak > onsetMean * 12)) return null
  for (let frame = 0; frame < frames; frame += 1) onset[frame] /= onsetMean

  return { onset, frames, hop, sampleRate }
}

export function detectTempo(buffer) {
  const signal = envelope(buffer)
  if (!signal) return null
  const { onset, frames, hop, sampleRate } = signal
  const fps = sampleRate / hop

  const minLag = Math.max(2, Math.floor(fps * (60 / TEMPO.maxBpm)))
  const maxLag = Math.ceil(fps * (60 / TEMPO.minBpm))
  if (maxLag + 2 >= frames) return null

  // Autocorrelation of the onset envelope over the plausible beat periods.
  const acf = new Float32Array(maxLag + 2)
  for (let lag = Math.max(1, minLag - 1); lag <= maxLag + 1; lag += 1) {
    let sum = 0
    const limit = frames - lag
    for (let index = 0; index < limit; index += 1) {
      sum += onset[index] * onset[index + lag]
    }
    acf[lag] = limit > 0 ? sum / limit : 0
  }

  // A soft prior around 120 BPM: if the music offers both a beat and its half,
  // the more common tempo wins without forcing fast material to speed up.
  const prior = (bpm) => Math.exp(-0.5 * (Math.log2(bpm / 120) / 0.7) ** 2)

  let bestLag = minLag
  let bestScore = -Infinity
  let meanAcf = 0
  for (let lag = minLag; lag <= maxLag; lag += 1) {
    meanAcf += acf[lag]
    const score = acf[lag] * prior((fps * 60) / lag)
    if (score > bestScore) {
      bestScore = score
      bestLag = lag
    }
  }
  meanAcf /= maxLag - minLag + 1

  const bestAcf = acf[bestLag]
  if (!(bestAcf > MIN_PULSE) || bestAcf < meanAcf * MIN_CONFIDENCE) return null

  // Sub-frame period from the two neighbouring lags.
  const left = acf[bestLag - 1] ?? 0
  const right = acf[bestLag + 1] ?? 0
  const curve = left - 2 * bestAcf + right
  const bend = Math.abs(curve) > 1e-9 ? (0.5 * (left - right)) / curve : 0
  const lag = bestLag + Math.max(-0.5, Math.min(0.5, bend))
  const period = (lag * hop) / sampleRate
  if (!(period > 0)) return null

  // Phase: the grid that gathers the most attack energy over the whole track.
  const periodFrames = lag
  const steps = Math.max(1, Math.round(periodFrames))
  let bestOffsetFrames = 0
  let bestPhase = -Infinity
  for (let step = 0; step < steps; step += 1) {
    const offsetFrames = (step / steps) * periodFrames
    let sum = 0
    let hits = 0
    for (let position = offsetFrames; position < frames; position += periodFrames) {
      const index = Math.round(position)
      let local = 0
      // A triangular window: an attack exactly on the grid counts full, one a
      // frame away counts half, so the peak centres on the beat.
      for (let delta = -2; delta <= 2; delta += 1) {
        const sample = index + delta
        if (sample < 0 || sample >= frames) continue
        const weight = 1 - Math.abs(delta - (position - index)) / 2.5
        if (weight <= 0) continue
        const value = onset[sample] * weight
        if (value > local) local = value
      }
      sum += local
      hits += 1
    }
    const score = hits ? sum / hits : 0
    if (score > bestPhase) {
      bestPhase = score
      bestOffsetFrames = offsetFrames
    }
  }

  const offset = ((bestOffsetFrames * hop) / sampleRate) % period
  return {
    bpm: Math.round((60 / period) * 10) / 10,
    period: Math.round(period * 10000) / 10000,
    offset: Math.round(offset * 1000) / 1000,
  }
}
