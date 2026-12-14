import { useCallback, useEffect, useRef, useState } from 'react'
import { Check, Download, Pause, Play, RefreshCw } from 'lucide-react'
import { resolveFormat, previewFor } from '../../lib/formats'
import { dateStamp, formatTimecode, slugify } from '../../lib/format'
import { downloadBlob, exportComposition, getExportCapability } from '../../engine/exportMp4'
import { AudioTransport } from '../../engine/audioTransport'
import { CompositionRenderer } from '../../engine/renderer'
import { Button } from '../ui/Button'
import { CornerTicks } from '../ui/CornerTicks'
import { cx } from '../ui/cx'
import { LiveFaceStage } from './LiveFaceCapture'

export function PreviewStage({
  manifest,
  clips,
  audio = null,
  muted = false,
  onReshuffle,
  onPrepared,
  liveCapture,
  liveMargin,
  liveFilter,
  liveCopies,
  headline,
  subtitle,
  typeStyle,
  onOutputFrames,
  onPlaybackState,
}) {
  const containerRef = useRef(null)
  const rendererRef = useRef(null)
  const loopRef = useRef(null)
  const rafRef = useRef(0)
  const clockRef = useRef({ start: 0, offset: 0 })
  const timeRef = useRef(0)
  const playingRef = useRef(false)
  const transportRef = useRef(null)
  const mutedRef = useRef(muted)
  const preparedRef = useRef(onPrepared)
  useEffect(() => {
    preparedRef.current = onPrepared
  }, [onPrepared])
  const abortRef = useRef(null)
  const downloadRef = useRef(null)

  const [time, setTime] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [preparing, setPreparing] = useState(true)
  const [error, setError] = useState(null)
  const [audioError, setAudioError] = useState(null)
  const [exportState, setExportState] = useState({ status: 'idle', progress: 0, eta: null })
  const format = resolveFormat(manifest.format)
  const preview = previewFor(manifest.format)
  const capability = getExportCapability()
  const sources = clips.map((clip) => ({ id: clip.id, src: clip.src }))
  const audioId = audio?.id ?? null
  const audioFile = audio?.file ?? null
  const audioBuffer = audio?.buffer ?? null
  const audioIdRef = useRef(audioId)
  // The take can be retimed in place — beat-aligned entrances shorten or extend
  // it without remounting the stage — so the play loop reads the live length.
  const durationRef = useRef(manifest.duration)
  const audioErrorMessage =
    audioError && audioError.id === audioId ? audioError.message : null

  useEffect(() => {
    audioIdRef.current = audioId
  }, [audioId])

  useEffect(() => {
    durationRef.current = manifest.duration
  }, [manifest.duration])

  useEffect(() => {
    mutedRef.current = muted
    transportRef.current?.setMuted(muted)
  }, [muted])

  useEffect(() => {
    let cancelled = false
    const container = containerRef.current
    if (!container) return undefined

    let renderer
    try {
      renderer = new CompositionRenderer({
        width: preview.width,
        height: preview.height,
      })
    } catch {
      // A WebGL failure is a real terminal state, not a render-loop side effect.
      // eslint-disable-next-line react/set-state-in-effect
      setPreparing(false)
      setError(
        'This browser cannot render the composition. Enable hardware acceleration, or try Chrome or Edge.',
      )
      return undefined
    }
    rendererRef.current = renderer
    if (import.meta.env.DEV) window.__vyraRenderer = renderer
    renderer.canvas.style.display = 'block'
    renderer.canvas.style.width = '100%'
    renderer.canvas.style.height = '100%'
    container.replaceChildren(renderer.canvas)

    const transport = new AudioTransport({
      onError: (cause) => {
        if (cancelled) return
        setAudioError({
          id: audioIdRef.current,
          message:
            cause instanceof Error ? cause.message : 'The music track could not be decoded.',
        })
      },
    })
    transportRef.current = transport
    transport.setMuted(mutedRef.current)
    transport.setSettings(manifest.audio, manifest.duration)

    let lastReport = 0
    const loop = () => {
      if (!playingRef.current) return
      const elapsed =
        (performance.now() - clockRef.current.start) / 1000 + clockRef.current.offset
      // The take ends when its last clip does. Stop on the final frame instead
      // of looping; the play button restarts from the top.
      const duration = durationRef.current
      if (elapsed >= duration) {
        timeRef.current = duration
        renderer.draw(duration)
        transport.tick(duration)
        transport.pause()
        setTime(duration)
        playingRef.current = false
        cancelAnimationFrame(rafRef.current)
        renderer.pause()
        setPlaying(false)
        onPlaybackState?.({ time: duration, playing: false })
        return
      }
      const t = Math.max(0, elapsed)
      timeRef.current = t
      renderer.draw(t)
      transport.tick(t)
      const now = performance.now()
      if (now - lastReport > 90) {
        setTime(t)
        onPlaybackState?.({ time: t, playing: true })
        lastReport = now
      }
      rafRef.current = requestAnimationFrame(loop)
    }
    loopRef.current = loop

    renderer
      .prepare(manifest, sources)
      .then(() => {
        if (cancelled) {
          renderer.destroy()
          return
        }
        setPreparing(false)
        renderer.startAt(0)
        clockRef.current = { start: performance.now(), offset: 0 }
        playingRef.current = true
        setPlaying(true)
        transport.playAt(0)
        onPlaybackState?.({ time: 0, playing: true })
        rafRef.current = requestAnimationFrame(loop)
        preparedRef.current?.()

        const rect = container.getBoundingClientRect()
        if (rect.top < 72 || rect.bottom > window.innerHeight * 0.92) {
          window.scrollTo({
            top: Math.max(0, window.scrollY + rect.top - 116),
            behavior: 'smooth',
          })
        }
      })
      .catch((cause) => {
        if (cancelled) return
        setPreparing(false)
        setError(cause instanceof Error ? cause.message : 'The composition could not start.')
      })

    return () => {
      cancelled = true
      playingRef.current = false
      cancelAnimationFrame(rafRef.current)
      transport.pause()
      transport.destroy()
      if (transportRef.current === transport) transportRef.current = null
      container.replaceChildren()
      renderer.destroy()
      rendererRef.current = null
      loopRef.current = null
      if (import.meta.env.DEV && window.__vyraRenderer === renderer) {
        delete window.__vyraRenderer
      }
    }
    // Rebuild when the composition (including format) changes; clips are locked while it exists.
    // Type and look changes reuse this renderer through updateManifest below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [manifest.id])

  // Restyling and grading update the live renderer without reloading every clip.
  useEffect(() => {
    const renderer = rendererRef.current
    if (!renderer?.ready) return
    renderer.updateManifest(manifest)
    renderer.draw(timeRef.current)
    transportRef.current?.setSettings(manifest.audio, manifest.duration)
  }, [manifest])

  // A track added after the composition is ready loads into the live transport
  // without remounting the stage or restarting the picture.
  useEffect(() => {
    const transport = transportRef.current
    if (!transport) return
    if (!audioId) {
      transport.loadTrack(null)
      return
    }
    transport.loadTrack({ id: audioId, file: audioFile, buffer: audioBuffer })
  }, [audioId, audioFile, audioBuffer])

  const togglePlay = useCallback(() => {
    const renderer = rendererRef.current
    if (!renderer?.ready) return
    if (playingRef.current) {
      playingRef.current = false
      cancelAnimationFrame(rafRef.current)
      renderer.pause()
      transportRef.current?.pause()
      setPlaying(false)
      onPlaybackState?.({ time: timeRef.current, playing: false })
      return
    }
    // Replay from the top once the take has run out.
    const start = timeRef.current >= manifest.duration - 0.01 ? 0 : timeRef.current
    timeRef.current = start
    setTime(start)
    renderer.resume()
    transportRef.current?.playAt(start)
    clockRef.current = { start: performance.now(), offset: start }
    playingRef.current = true
    setPlaying(true)
    onPlaybackState?.({ time: start, playing: true })
    loopRef.current?.()
  }, [manifest.duration, onPlaybackState])

  const handleSeek = useCallback((value) => {
    const renderer = rendererRef.current
    if (!renderer?.ready) return
    timeRef.current = value
    setTime(value)
    renderer.draw(value)
    transportRef.current?.seek(value)
    onPlaybackState?.({ time: value, playing: playingRef.current })
    if (playingRef.current) {
      clockRef.current = { start: performance.now(), offset: value }
    }
  }, [onPlaybackState])

  const commitSeek = useCallback(() => {
    rendererRef.current?.seek(timeRef.current)
    transportRef.current?.seek(timeRef.current)
  }, [])

  const handleExport = async () => {
    if (exportState.status === 'working') return
    if (downloadRef.current && exportState.status === 'done') {
      downloadBlob(downloadRef.current.blob, downloadRef.current.filename)
      return
    }

    if (playingRef.current) {
      playingRef.current = false
      cancelAnimationFrame(rafRef.current)
      rendererRef.current?.pause()
      transportRef.current?.pause()
      setPlaying(false)
      onPlaybackState?.({ time: timeRef.current, playing: false })
    }

    const controller = new AbortController()
    abortRef.current = controller
    setExportState({ status: 'working', progress: 0, eta: null })

    const startedAt = performance.now()
    try {
      const { blob, extension } = await exportComposition({
        manifest,
        sources,
        audioFile,
        signal: controller.signal,
        onProgress: (progress) => {
          const elapsed = (performance.now() - startedAt) / 1000
          const eta =
            progress > 0.02 && progress < 1
              ? Math.max(1, Math.round(elapsed / progress - elapsed))
              : null
          setExportState({ status: 'working', progress, eta })
        },
      })
      const filename = `vyra-${slugify(manifest.text.headline || 'composition')}-${format.ratioLabel.replace(
        ':',
        'x',
      )}-${dateStamp()}.${extension}`
      downloadRef.current = { blob, filename }
      downloadBlob(blob, filename)
      setExportState({ status: 'done', progress: 1, eta: null, filename, extension })
    } catch (cause) {
      if (cause?.name === 'AbortError') {
        setExportState({ status: 'idle', progress: 0, eta: null })
      } else {
        setExportState({
          status: 'error',
          progress: 0,
          eta: null,
          message: cause instanceof Error ? cause.message : 'Export failed.',
        })
      }
    } finally {
      abortRef.current = null
    }
  }

  const exporting = exportState.status === 'working'
  const exportLabel = exporting
    ? `Encoding ${Math.round(exportState.progress * 100)}%`
    : exportState.status === 'done'
      ? 'Download again'
      : `Export ${capability.mp4 ? 'MP4' : 'WebM'}`
  const codecLabel = manifest.audio
    ? capability.mp4
      ? 'H.264 + AAC'
      : 'WEBM + OPUS'
    : capability.mp4
      ? 'H.264'
      : 'WEBM'

  return (
    <div className={cx('mx-auto w-full', format.wrapperClass, 'lg:max-w-none')}>
      <div className="mb-3 flex items-center justify-between">
        <span className="mono-label text-steel/70">PREVIEW</span>
        <span className="mono-meta text-steel/50">
          {format.ratioLabel} · {String(manifest.frameCount).padStart(2, '0')} FRAMES ·{' '}
          {String(manifest.swaps ?? 0).padStart(2, '0')} SWAPS
        </span>
      </div>

      <div
        className={cx(
          'relative w-full overflow-hidden border border-hairline bg-obsidian',
          format.stageClass,
        )}
        style={{ aspectRatio: format.aspect }}
      >
        <div ref={containerRef} className="absolute inset-0 overflow-hidden" />
        <CornerTicks tone="strong" />
        <LiveFaceStage
          active={liveCapture.phase === 'active'}
          videoRef={liveCapture.videoRef}
          faces={liveCapture.faces}
          margin={liveMargin}
          filter={liveFilter}
          copies={liveCopies}
          headline={headline}
          subtitle={subtitle}
          typeStyle={typeStyle}
          onOutputFrames={onOutputFrames}
        />

        {preparing && (
          <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-4 bg-obsidian/90">
            <span className="mono-label text-steel/70">PREPARING COMPOSITION</span>
            <div className="h-[2px] w-24 overflow-hidden bg-white/10">
              <div className="h-full w-1/2 animate-[vyra-pulse_1.2s_ease-in-out_infinite] bg-signal" />
            </div>
          </div>
        )}

        {exporting && (
          <div className="absolute inset-0 z-20 flex flex-col justify-between bg-obsidian/90 p-5 backdrop-blur-[2px]">
            <div className="flex items-center justify-between gap-3">
              <span className="mono-label text-cloud">
                ENCODING {capability.mp4 ? 'MP4' : 'WEBM'}
              </span>
              <span className="mono-meta text-steel/60">
                {codecLabel} / {format.ratioLabel}
              </span>
            </div>

            <div>
              <p className="font-display text-[44px] leading-none tracking-[-0.04em] text-cloud">
                <span className="tabular-nums">{Math.round(exportState.progress * 100)}</span>
                <span className="ml-1 text-[16px] text-steel/60">%</span>
              </p>
              <div className="mt-5 h-[2px] w-full bg-white/10">
                <div
                  className="h-full bg-signal transition-[width] duration-150"
                  style={{ width: `${exportState.progress * 100}%` }}
                />
              </div>
              <p className="mono-meta mt-3 text-steel/50">
                {exportState.eta
                  ? `~${exportState.eta}S REMAINING · KEEP THIS TAB ACTIVE`
                  : 'RENDERING FRAME BY FRAME · KEEP THIS TAB ACTIVE'}
              </p>
            </div>

            <button
              type="button"
              onClick={() => abortRef.current?.abort()}
              className="mono-label self-start border border-hairline px-3 py-2 text-steel transition-colors hover:border-hairline-strong hover:text-cloud"
            >
              Cancel export
            </button>
          </div>
        )}
      </div>

      <div className="mt-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={togglePlay}
            disabled={preparing || exporting}
            className="flex h-8 w-8 shrink-0 items-center justify-center border border-hairline text-cloud transition-colors hover:border-hairline-strong hover:bg-white/[0.04] disabled:opacity-40"
            aria-label={playing ? 'Pause preview' : 'Play preview'}
          >
            {playing ? (
              <Pause className="h-3.5 w-3.5" strokeWidth={1.5} />
            ) : (
              <Play className="h-3.5 w-3.5" strokeWidth={1.5} />
            )}
          </button>
          <span className="mono-meta tabular-nums text-steel">{formatTimecode(time)}</span>
          <input
            type="range"
            min={0}
            max={manifest.duration}
            step={0.01}
            value={time}
            onChange={(event) => handleSeek(Number(event.target.value))}
            onPointerUp={commitSeek}
            onKeyUp={commitSeek}
            className="scrub flex-1"
            style={{
              background: `linear-gradient(to right, var(--color-signal) ${
                (time / manifest.duration) * 100
              }%, rgba(244, 245, 250, 0.16) ${(time / manifest.duration) * 100}%)`,
            }}
            aria-label="Scrub composition"
            disabled={preparing || exporting}
          />
          <span className="mono-meta tabular-nums text-steel/50">
            {formatTimecode(manifest.duration)}
          </span>
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-2">
          <Button
            size="md"
            onClick={handleExport}
            disabled={preparing || exporting || !capability.supported}
          >
            {exportState.status === 'done' ? (
              <Check className="h-4 w-4" strokeWidth={1.6} />
            ) : (
              <Download className="h-4 w-4" strokeWidth={1.5} />
            )}
            {exportLabel}
          </Button>
          <Button
            variant="ghost"
            size="md"
            onClick={onReshuffle}
            disabled={exporting}
            title="Build a new arrangement from the same brief"
          >
            <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.5} />
            New arrangement
          </Button>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
          <span className="mono-meta whitespace-nowrap text-steel/40">
            {capability.mp4 ? 'H.264' : 'WEBM'} · {manifest.width}×{manifest.height} ·{' '}
            {manifest.fps} FPS ·{' '}
            {manifest.audio ? (capability.mp4 ? 'AAC 48K' : 'OPUS 48K') : 'SILENT'}
          </span>
          <span className="mono-meta hidden whitespace-nowrap text-steel/40 sm:block">
            LOCAL RENDER
          </span>
        </div>

        <div className="mt-2 min-h-[16px]">
          {error && <p className="mono-meta text-danger">{error}</p>}
          {audioErrorMessage && <p className="mono-meta text-danger">{audioErrorMessage}</p>}
          {!capability.supported && (
            <p className="mono-meta text-danger">
              THIS BROWSER CANNOT ENCODE VIDEO. USE CHROME, EDGE, OR THE LATEST SAFARI.
            </p>
          )}
          {exportState.status === 'error' && (
            <p className="mono-meta text-danger">{exportState.message}</p>
          )}
          {exportState.status === 'done' && (
            <p className="mono-meta text-steel/60">
              SAVED · {exportState.filename} · CHECK YOUR DOWNLOADS
            </p>
          )}
          {exportState.status === 'idle' && !error && capability.supported && (
            <p className="mono-meta text-steel/40">
              EXPORT RENDERS FRAME BY FRAME. KEEP THIS TAB ACTIVE.
            </p>
          )}
        </div>
      </div>

    </div>
  )
}
