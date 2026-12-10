export const LIMITS = {
  maxClips: 8,
  maxBytes: 200 * 1024 * 1024,
  minDuration: 0.8,
  maxDuration: 120,
  headlineMax: 48,
  subtitleMax: 64,
}

export const COMPOSITION = {
  fps: 30,
  duration: 12,
  intensity: 0.8,
}

export const STAGES = [
  { id: 'reading', label: 'Reading footage' },
  { id: 'scoring', label: 'Scoring clips' },
  { id: 'arranging', label: 'Threading the frames' },
  { id: 'preparing', label: 'Preparing composition' },
]
