export const DEFAULT_LOOK = 'natural'

export const LOOKS = [
  {
    id: 'natural',
    label: 'Natural',
    note: 'True colour, no grade',
    swatch:
      'linear-gradient(135deg, #0c2b3a 0%, #2f7d8c 34%, #c9a86a 66%, #f4e3c1 100%)',
  },
  {
    id: 'silver',
    label: 'Silver',
    note: 'High-contrast mono',
    swatch: 'linear-gradient(135deg, #040507 0%, #8a8d94 58%, #f7f8fc 100%)',
  },
  {
    id: 'signal',
    label: 'Signal',
    note: 'Violet duotone',
    swatch: 'linear-gradient(135deg, #0c0818 0%, #6b4bc4 58%, #ece9ff 100%)',
  },
]

export function resolveLook(value) {
  return LOOKS.some((look) => look.id === value) ? value : DEFAULT_LOOK
}

/*
 * mode: 0 leaves the footage in its own colour, 1 renders mono, 2 renders a
 * violet duotone. Grain and halation are zero for the natural look — the film
 * is shown as shot; the other two are optional filters.
 */
export const LOOK_DEFS = {
  natural: {
    mode: 0,
    shadow: [0, 0, 0],
    high: [1, 1, 1],
    gamma: 1,
    contrast: 1.03,
    lift: 0,
    grain: 0,
    halation: 0,
    vignette: 0.1,
  },
  silver: {
    mode: 1,
    shadow: [0.006, 0.007, 0.01],
    high: [0.972, 0.976, 0.988],
    gamma: 1,
    contrast: 1.2,
    lift: -0.006,
    grain: 0.028,
    halation: 0,
    vignette: 0.42,
  },
  signal: {
    mode: 2,
    shadow: [0.09, 0.04, 0.2],
    high: [0.94, 0.9, 1],
    gamma: 1,
    contrast: 1.18,
    lift: 0,
    grain: 0.05,
    halation: 0.12,
    vignette: 0.62,
  },
}
