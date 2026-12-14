export const LIMITS = {
  maxClips: 16,
  maxBytes: 200 * 1024 * 1024,
  minDuration: 0.8,
  maxDuration: 120,
  headlineMax: 48,
  subtitleMax: 64,
}

export const AUDIO_LIMITS = {
  maxBytes: 50 * 1024 * 1024,
  maxDuration: 10 * 60,
}

export const COMPOSITION = {
  fps: 30,
  intensity: 0.8,
  // The take fades to black over its final 0.6 s, after the last clip ends.
  tail: 0.6,
}

export const STAGES = [
  { id: 'reading', label: 'Reading footage' },
  { id: 'scoring', label: 'Scoring clips' },
  { id: 'arranging', label: 'Threading the frames' },
  { id: 'preparing', label: 'Preparing composition' },
]
