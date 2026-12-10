/*
 * One output: a landscape stage. The 9:16 portrait frames live inside it, which
 * is why the stage — not the frames — is what the format describes.
 */
const FORMATS = {
  landscape: {
    id: 'landscape',
    name: 'Landscape',
    ratioLabel: '16:9',
    width: 1920,
    height: 1080,
    previewWidth: 960,
    previewHeight: 540,
    aspect: 16 / 9,
    stageClass: 'stage-landscape',
    wrapperClass: 'max-w-[720px]',
    description: 'A black stage for portrait frames',
  },
}

export const DEFAULT_FORMAT = 'landscape'

export function resolveFormat(id) {
  return FORMATS[id] ?? FORMATS[DEFAULT_FORMAT]
}

export function previewFor(id) {
  const format = resolveFormat(id)
  return { width: format.previewWidth, height: format.previewHeight }
}
