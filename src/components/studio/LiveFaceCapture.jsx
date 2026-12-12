import { useEffect, useMemo, useRef } from 'react'
import { LOOKS } from '../../engine/looks'
import { cx } from '../ui/cx'
import { FaceTrackingOverlay } from './FaceTrackingOverlay'

const IMAGE_FILTERS = {
  natural: 'none',
  silver: 'grayscale(1) contrast(1.2)',
  signal: 'sepia(0.55) hue-rotate(220deg) saturate(1.4) contrast(1.1)',
}

const TYPE_CLASSES = {
  plate: 'font-mono font-normal tracking-[0.04em]',
  editorial: 'font-display font-medium tracking-[-0.03em]',
  monument: 'font-display font-bold uppercase tracking-[-0.05em]',
  terminal: 'font-mono font-bold uppercase tracking-[0.08em]',
}

export function LiveFaceStage({
  active,
  fullScreen = false,
  videoRef,
  faces,
  margin,
  filter,
  copies,
  headline,
  subtitle,
  typeStyle,
  imageFrames,
  onOutputFrames,
  liveStream,
  trackingFaces = [],
  videoSize,
  onStreamError,
}) {
  const canvasesRef = useRef(new Map())
  const outputVideoRef = useRef(null)
  const visibleFaces = useMemo(
    () => {
      if (imageFrames) {
        return imageFrames.map(({ faceIndex, copy, image, confidence }) => ({
          face: { confidence },
          index: faceIndex,
          copy,
          image,
        }))
      }

      return faces.flatMap((face, index) =>
        Array.from({ length: copies }, (_, copy) => ({ face, index, copy })),
      )
    },
    [copies, faces, imageFrames],
  )

  useEffect(() => {
    const video = outputVideoRef.current
    if (!video) return undefined

    video.srcObject = liveStream ?? null
    if (liveStream) {
      video.play().catch((cause) => {
        if (video.srcObject !== liveStream) return
        onStreamError?.(
          cause instanceof Error ? cause.message : 'The live video could not start playing.',
        )
      })
    }

    return () => {
      if (video.srcObject === liveStream) video.srcObject = null
    }
  }, [liveStream, onStreamError])

  useEffect(() => {
    if (imageFrames) return
    const video = videoRef.current
    if (!video?.videoWidth || !video.videoHeight) {
      onOutputFrames?.([], [], null)
      return
    }

    visibleFaces.forEach(({ face, index, copy }) => {
      const canvas = canvasesRef.current.get(`${index}-${copy}`)
      const context = canvas?.getContext('2d')
      if (!canvas || !context) return

      const box = face.box
      const maxCropWidth = Math.min(video.videoWidth, video.videoHeight * 0.8)
      const cropWidth = Math.min(
        maxCropWidth,
        Math.max(box.width * margin, box.height * margin),
      )
      const cropHeight = cropWidth / 0.8
      const centerX = box.originX + box.width / 2
      const centerY = box.originY + box.height * 0.48
      const sx = Math.max(0, Math.min(centerX - cropWidth / 2, video.videoWidth - cropWidth))
      const sy = Math.max(0, Math.min(centerY - cropHeight / 2, video.videoHeight - cropHeight))

      canvas.width = 320
      canvas.height = 400
      context.filter = IMAGE_FILTERS[filter]
      context.drawImage(
        video,
        sx,
        sy,
        cropWidth,
        cropHeight,
        0,
        0,
        canvas.width,
        canvas.height,
      )
      context.filter = 'none'
    })

    if (onOutputFrames) {
      onOutputFrames(
        visibleFaces.flatMap(({ face, index, copy }) => {
          const canvas = canvasesRef.current.get(`${index}-${copy}`)
          if (!canvas) return []
          return [
            {
              faceIndex: index,
              copy,
              confidence: face.confidence,
              image: canvas.toDataURL('image/jpeg', 0.78),
            },
          ]
        }),
        faces.map((face, index) => ({
          trackId: face.trackId ?? index,
          box: face.box,
          confidence: face.confidence,
        })),
        { width: video.videoWidth, height: video.videoHeight },
      )
    }
  }, [faces, filter, imageFrames, margin, onOutputFrames, videoRef, visibleFaces])

  return (
    <div
      aria-hidden={!active}
      className={cx(
        'pointer-events-none absolute inset-0 z-10 overflow-hidden bg-[#08090d] transition-opacity duration-700 ease-out',
        fullScreen ? 'p-0' : 'flex flex-col px-5 py-5 sm:px-8 sm:py-7',
        active ? 'opacity-100' : 'opacity-0',
      )}
    >
      {fullScreen && (
        <>
          <video
            ref={outputVideoRef}
            autoPlay
            muted
            playsInline
            className="absolute inset-0 h-full w-full object-contain"
            aria-hidden="true"
          />
          <FaceTrackingOverlay
            faces={trackingFaces}
            width={videoSize?.width}
            height={videoSize?.height}
          />
        </>
      )}

      <div
        className={cx(
          'live-ai-grid pointer-events-none absolute inset-0',
          fullScreen ? 'opacity-15' : 'opacity-50',
        )}
        aria-hidden="true"
      />
      {!fullScreen && (
        <div
          className="live-scan-beam pointer-events-none absolute inset-x-0 z-10"
          aria-hidden="true"
        />
      )}

      <div
        className={cx(
          'flex items-center justify-between gap-4 border-b border-signal/20 pb-3',
          fullScreen
            ? 'absolute left-4 right-4 top-4 z-20 bg-obsidian/45 px-3 py-3 backdrop-blur-md sm:left-7 sm:right-7 sm:top-7'
            : 'relative z-20 mb-4',
        )}
      >
        <div>
          <div className="flex items-center gap-2">
            <span className="h-1.5 w-1.5 animate-pulse bg-signal-soft shadow-[0_0_10px_#9d7dff]" />
            <span className="mono-label text-cloud">AI VISION / LIVE TRACKING</span>
          </div>
          <span className="mono-meta mt-1.5 block text-steel/50">REAL-TIME FACE ANALYSIS</span>
        </div>
        <div className="text-right">
          <span className="mono-meta block text-signal-soft" aria-live="polite">
            {String(imageFrames ? new Set(imageFrames.map((frame) => frame.faceIndex)).size : faces.length).padStart(2, '0')}{' '}
            TRACKED
          </span>
          <span className="mono-meta mt-1 block text-steel/50">
            {String(visibleFaces.length).padStart(2, '0')} FRAMES
          </span>
        </div>
      </div>

      {visibleFaces.length ? (
        <div
          className={cx(
            fullScreen
              ? 'pointer-events-auto absolute inset-x-0 bottom-4 z-20 flex items-end justify-center gap-3 overflow-x-auto overflow-y-auto px-4 py-2 sm:bottom-6'
              : 'relative z-0 grid min-h-0 flex-1 auto-rows-max content-center justify-center justify-items-center gap-4 overflow-y-auto px-1 py-2 sm:gap-6',
          )}
          style={
            fullScreen
              ? { maxHeight: 'calc(100% - 6rem)' }
              : { gridTemplateColumns: 'repeat(auto-fit, minmax(112px, 1fr))' }
          }
        >
          {visibleFaces.map(({ face, index, copy, image }) => {
            const key = `${index}-${copy}`
            const confidence =
              face.confidence == null ? null : `${Math.round(face.confidence * 100)}%`
            return (
              <div
                key={key}
                className={cx(
                  'anim-face-lock',
                  fullScreen ? 'w-[min(60vw,216px)] shrink-0' : 'w-full',
                )}
                style={{
                  '--lock-x': `${index % 2 ? 18 : -18}px`,
                  '--lock-y': `${copy % 2 ? -14 : 14}px`,
                  animationDelay: `${Math.min((index + copy) * 70, 350)}ms`,
                }}
              >
                <figure
                  className={cx(
                    'anim-drift relative w-full border border-signal/35 bg-gradient-to-br from-[#171327] via-slate-deep to-obsidian p-2 shadow-[0_0_24px_rgba(128,87,255,0.14),0_15px_35px_#0009]',
                    fullScreen ? 'mx-auto max-w-[216px]' : 'max-w-[190px]',
                  )}
                  style={{
                    maxWidth: fullScreen
                      ? 'min(60vw, 216px, max(112px, calc((100dvh - 180px) * 0.8)))'
                      : undefined,
                    '--drift-x': `${3 + ((index + copy) % 4)}px`,
                    '--drift-y': `${-5 - ((index * 2 + copy) % 5)}px`,
                    '--drift-rot': `${((index + copy) % 3) - 1}deg`,
                    '--drift-duration': `${11 + ((index + copy) % 6)}s`,
                  }}
                >
                  {headline && (
                    <p
                      className={cx(
                        'line-clamp-2 min-h-[2.4em] break-words text-[clamp(8px,0.9vw,11px)] leading-tight text-cloud',
                        TYPE_CLASSES[typeStyle],
                      )}
                    >
                      {headline}
                    </p>
                  )}
                  <div className="relative mt-2 overflow-hidden border border-signal/30 bg-slate-deep">
                    {image ? (
                      <img
                        src={image}
                        alt={`Live face ${index + 1}${copy ? ` copy ${copy + 1}` : ''}`}
                        className="aspect-[4/5] w-full object-cover"
                      />
                    ) : (
                      <canvas
                        ref={(canvas) => {
                          if (canvas) canvasesRef.current.set(key, canvas)
                          else canvasesRef.current.delete(key)
                        }}
                        aria-label={`Live face ${index + 1}${copy ? ` copy ${copy + 1}` : ''}`}
                        className="aspect-[4/5] w-full object-cover"
                      />
                    )}
                    <span className="pointer-events-none absolute inset-[5%] border border-cloud/20" />
                    <span className="mono-meta absolute right-1.5 top-1.5 bg-obsidian/75 px-1 text-signal-soft">
                      {confidence ?? 'TRACKING'}
                    </span>
                    <span className="live-face-scan pointer-events-none absolute inset-x-0" />
                  </div>
                  {subtitle && (
                    <p
                      className={cx(
                        'mt-2 line-clamp-2 min-h-[2.4em] break-words text-[clamp(7px,0.72vw,9px)] leading-snug text-steel',
                        TYPE_CLASSES[typeStyle],
                      )}
                    >
                      {subtitle}
                    </p>
                  )}
                  <figcaption className="mono-meta mt-2 flex items-center justify-between border-t border-signal/20 pt-2 text-cloud/80">
                    <span>
                      FACE {String(index + 1).padStart(2, '0')}
                      {copies > 1 && ` · ${String(copy + 1).padStart(2, '0')}`}
                    </span>
                    <span className="text-signal-soft">TRACKED</span>
                  </figcaption>
                </figure>
              </div>
            )
          })}
        </div>
      ) : (
        <div
          className={cx(
            'z-20 flex flex-col items-center justify-center gap-3 text-center',
            fullScreen
              ? 'absolute inset-x-0 bottom-24'
              : 'relative flex-1',
          )}
        >
          <span className="h-2 w-2 animate-pulse bg-signal shadow-[0_0_16px_#8057ff]" aria-hidden="true" />
          <p className="mono-label text-steel/70">AI SCAN IN PROGRESS</p>
          <p className="mono-meta text-steel/40">MOVE INTO FRAME TO BEGIN TRACKING</p>
        </div>
      )}
    </div>
  )
}

export function LiveModeControls({
  margin,
  onMarginChange,
  copies,
  onCopiesChange,
  filter,
  onFilterChange,
}) {
  return (
    <section className="mt-4 border border-hairline bg-white/[0.015] p-4 sm:p-5">
      <div className="mb-5 flex items-center justify-between gap-4">
        <div>
          <h2 className="mono-label text-cloud">LIVE CONTROLS</h2>
          <p className="mono-meta mt-1.5 text-steel/50">TUNE YOUR FACE FRAMES</p>
        </div>
        <span className="mono-meta text-signal-soft">LOCAL PREVIEW</span>
      </div>

      <div className="grid gap-5 md:grid-cols-2">
        <label className="block">
          <span className="flex items-center justify-between gap-3">
            <span className="mono-label text-steel">FRAME MARGIN</span>
            <span className="mono-meta tabular-nums text-cloud">{margin.toFixed(1)}×</span>
          </span>
          <input
            type="range"
            min="1.2"
            max="2.8"
            step="0.1"
            value={margin}
            onChange={(event) => onMarginChange(Number(event.target.value))}
            className="scrub mt-4 block"
            aria-label="Frame margin"
          />
          <span className="mono-meta mt-2 block text-steel/40">
            WIDER FRAMES INCLUDE MORE OF THE SCENE
          </span>
        </label>

        <label className="block">
          <span className="flex items-center justify-between gap-3">
            <span className="mono-label text-steel">COPIES PER FACE</span>
            <span className="mono-meta tabular-nums text-cloud">{copies}</span>
          </span>
          <input
            type="range"
            min="1"
            max="3"
            step="1"
            value={copies}
            onChange={(event) => onCopiesChange(Number(event.target.value))}
            className="scrub mt-4 block"
            aria-label="Copies per detected face"
          />
          <span className="mono-meta mt-2 block text-steel/40">
            REPEAT EACH DETECTED FACE IN THE PREVIEW
          </span>
        </label>
      </div>

      <fieldset className="mt-6">
        <legend className="mono-label text-steel">FILTER</legend>
        <div className="mt-3 grid grid-cols-3 gap-2">
          {LOOKS.map((look) => {
            const selected = filter === look.id
            return (
              <button
                key={look.id}
                type="button"
                onClick={() => onFilterChange(look.id)}
                aria-pressed={selected}
                className={cx(
                  'border p-2 text-left transition-colors',
                  selected
                    ? 'border-cloud/45 bg-white/[0.045]'
                    : 'border-hairline hover:border-hairline-strong',
                )}
              >
                <span
                  className="block h-5 w-full border border-white/10"
                  style={{ background: look.swatch }}
                  aria-hidden="true"
                />
                <span className="mono-label mt-2 block text-cloud">{look.label}</span>
              </button>
            )
          })}
        </div>
      </fieldset>
    </section>
  )
}
