import { useEffect, useRef, useState } from 'react'
import { CompositionRenderer } from '../../engine/renderer'
import { DEFAULT_FORMAT, previewFor, resolveFormat } from '../../lib/formats'
import { CornerTicks } from '../ui/CornerTicks'
import { cx } from '../ui/cx'
import { LiveFaceStage } from './LiveFaceCapture'

export function OutputWindow() {
  const [output, setOutput] = useState(null)
  const [liveFrames, setLiveFrames] = useState([])
  const [error, setError] = useState('')
  const containerRef = useRef(null)
  const outputRef = useRef(null)
  const rendererRef = useRef(null)

  const channelName =
    new URLSearchParams(window.location.search).get('channel') ?? 'vyra-output'
  const manifest = output?.manifest
  const compositionId = manifest?.id
  const format = resolveFormat(manifest?.format ?? DEFAULT_FORMAT)

  useEffect(() => {
    outputRef.current = output
  }, [output])

  useEffect(() => {
    if (!('BroadcastChannel' in window)) {
      setError('This browser does not support live output windows.')
      return undefined
    }

    const channel = new BroadcastChannel(channelName)
    channel.onmessage = ({ data }) => {
      if (data?.type === 'state') {
        setOutput(data.payload)
      } else if (data?.type === 'live-frames') {
        setLiveFrames(data.frames)
      }
    }
    channel.postMessage({ type: 'request' })

    return () => channel.close()
  }, [channelName])

  useEffect(() => {
    const container = containerRef.current
    if (!container || !manifest || !output?.sources?.length || !compositionId) {
      return undefined
    }

    let cancelled = false
    let frameId = 0
    let rendererPlaying = true
    let renderer

    try {
      const preview = previewFor(manifest.format)
      renderer = new CompositionRenderer({
        width: preview.width,
        height: preview.height,
      })
    } catch (cause) {
      setError(
        cause instanceof Error
          ? `Unable to open the output preview: ${cause.message}`
          : 'Unable to open the output preview.',
      )
      return undefined
    }

    renderer.canvas.style.display = 'block'
    renderer.canvas.style.width = '100%'
    renderer.canvas.style.height = '100%'
    rendererRef.current = renderer
    container.replaceChildren(renderer.canvas)

    renderer
      .prepare(manifest, output.sources)
      .then(() => {
        if (cancelled) {
          renderer.destroy()
          return
        }

        const current = outputRef.current
        renderer.updateManifest(current?.manifest ?? manifest)
        renderer.startAt(current?.time ?? output.time ?? 0)
        const draw = () => {
          if (cancelled) return
          const current = outputRef.current
          if (current?.mode === 'composition') {
            if (current.playing && !rendererPlaying) {
              renderer.resume()
              rendererPlaying = true
            } else if (!current.playing && rendererPlaying) {
              renderer.pause()
              rendererPlaying = false
            }
            const elapsed = current.playing
              ? Math.max(0, (Date.now() - current.sentAt) / 1000)
              : 0
            const time = Math.min(
              current.manifest.duration,
              current.time + elapsed,
            )
            renderer.draw(time)
          } else if (rendererPlaying) {
            renderer.pause()
            rendererPlaying = false
          }
          frameId = requestAnimationFrame(draw)
        }
        draw()
      })
      .catch((cause) => {
        if (cancelled) return
        setError(
          cause instanceof Error
            ? `Unable to render the output preview: ${cause.message}`
            : 'Unable to render the output preview.',
        )
      })

    return () => {
      cancelled = true
      cancelAnimationFrame(frameId)
      container.replaceChildren()
      renderer.destroy()
      if (rendererRef.current === renderer) rendererRef.current = null
    }
  }, [compositionId])

  useEffect(() => {
    const renderer = rendererRef.current
    const current = outputRef.current
    if (!renderer?.ready || !current?.manifest) return
    renderer.updateManifest(current.manifest)
    renderer.draw(current.time ?? 0)
  }, [
    manifest?.id,
    manifest?.look,
    manifest?.text?.headline,
    manifest?.text?.subtitle,
    manifest?.typeStyle,
  ])

  return (
    <main className="flex min-h-[100dvh] items-center justify-center bg-[#05060a] p-3 sm:p-5">
      <div className={cx('mx-auto w-full', format.wrapperClass)}>
        <div
          className={cx(
            'relative w-full overflow-hidden border border-hairline bg-[#07080e]',
            format.stageClass,
          )}
          style={{ aspectRatio: format.aspect }}
        >
          <div ref={containerRef} className="absolute inset-0 overflow-hidden" />

          {output?.mode === 'live' && (
            <LiveFaceStage
              active
              videoRef={null}
              faces={[]}
              margin={output.margin}
              filter={output.look}
              copies={output.copies}
              headline={output.headline}
              subtitle={output.subtitle}
              typeStyle={output.typeStyle}
              imageFrames={liveFrames}
            />
          )}

          {(!output || output.mode === 'idle') && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-center">
              <span className="mono-label text-steel/70">WAITING FOR PREVIEW</span>
              <p className="mono-meta text-steel/40">
                OPEN THE LIVE OUTPUT FROM THE VYRA STUDIO
              </p>
            </div>
          )}

          {error && (
            <div className="absolute inset-0 z-30 flex items-center justify-center bg-obsidian/90 p-6">
              <p className="mono-meta max-w-lg text-center text-danger" role="alert">
                {error}
              </p>
            </div>
          )}

          <CornerTicks tone="strong" />
        </div>
      </div>
      <div className="grain-overlay pointer-events-none fixed inset-0 z-50" aria-hidden="true" />
    </main>
  )
}
