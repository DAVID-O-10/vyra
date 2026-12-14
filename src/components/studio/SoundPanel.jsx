import { useEffect, useRef } from 'react'
import { Music2, Volume2, VolumeX, X } from 'lucide-react'
import { formatDuration } from '../../lib/format'
import { cx } from '../ui/cx'
import { CornerTicks } from '../ui/CornerTicks'

const ACCEPT = 'audio/*,.mp3,.wav,.m4a,.aac,.ogg,.oga,.opus,.flac'

function rangeFill(value, min, max) {
  const span = max - min
  const percent = span > 0 ? ((value - min) / span) * 100 : 0
  return {
    background: `linear-gradient(to right, var(--color-signal) ${percent}%, rgba(244, 245, 250, 0.16) ${percent}%)`,
  }
}

function Waveform({ peaks, trimStart, duration, beat }) {
  const canvasRef = useRef(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return undefined

    const draw = () => {
      const rect = canvas.getBoundingClientRect()
      if (!rect.width || !rect.height) return
      const ratio = Math.min(2, window.devicePixelRatio || 1)
      canvas.width = Math.max(1, Math.round(rect.width * ratio))
      canvas.height = Math.max(1, Math.round(rect.height * ratio))
      const ctx = canvas.getContext('2d')
      if (!ctx) return
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
      const width = rect.width
      const height = rect.height
      ctx.clearRect(0, 0, width, height)

      const mid = height / 2
      if (!peaks?.length) {
        ctx.fillStyle = 'rgba(146, 153, 170, 0.25)'
        ctx.fillRect(0, Math.round(mid), width, 1)
        return
      }

      const step = width / peaks.length
      const barWidth = Math.max(1, step * 0.56)
      for (let index = 0; index < peaks.length; index += 1) {
        const amplitude = Math.max(0.035, peaks[index]) * height * 0.42
        ctx.fillStyle = 'rgba(128, 87, 255, 0.78)'
        ctx.fillRect(
          index * step + (step - barWidth) / 2,
          mid - amplitude,
          barWidth,
          amplitude * 2,
        )
      }

      const start = Math.max(0, Math.min(1, trimStart / Math.max(0.1, duration)))
      if (start > 0) {
        ctx.fillStyle = 'rgba(244, 245, 250, 0.6)'
        ctx.fillRect(start * width, 0, 1, height)
      }

      // Beat ticks along the foot of the waveform, when they would stay legible.
      if (beat?.period > 0 && duration > 0) {
        const gap = (beat.period / duration) * width
        if (gap >= 3) {
          ctx.fillStyle = 'rgba(244, 245, 250, 0.24)'
          for (let at = beat.offset; at < duration; at += beat.period) {
            ctx.fillRect(Math.round((at / duration) * width), height - 3, 1, 3)
          }
        }
      }
    }

    draw()
    const observer = new ResizeObserver(draw)
    observer.observe(canvas)
    return () => observer.disconnect()
  }, [peaks, trimStart, duration, beat])

  return <canvas ref={canvasRef} className="h-14 w-full" aria-hidden="true" />
}

function AudioRange({ label, value, min, max, step, display, onChange, disabled }) {
  return (
    <label className="block">
      <span className="flex items-baseline justify-between gap-2">
        <span className="mono-meta text-[9px] tracking-[0.14em] text-steel/50">{label}</span>
        <span className="mono-meta text-[9px] tabular-nums text-cloud/75">{display}</span>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
        disabled={disabled}
        className="scrub mt-2 disabled:cursor-not-allowed disabled:opacity-40"
        style={rangeFill(value, min, max)}
        aria-label={label}
      />
    </label>
  )
}

function LoopToggle({ checked, onChange, disabled }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label="Loop music to fit the take"
      onClick={() => onChange(!checked)}
      disabled={disabled}
      className={cx(
        'relative h-[14px] w-[26px] shrink-0 border transition-colors disabled:opacity-40',
        checked ? 'border-signal/70 bg-signal/20' : 'border-hairline-strong bg-white/[0.03]',
      )}
    >
      <span
        className={cx(
          'absolute top-1/2 h-2 w-2 -translate-y-1/2 transition-all duration-200',
          checked ? 'left-[15px] bg-signal' : 'left-[3px] bg-steel/60',
        )}
      />
    </button>
  )
}

function coverageNote(audio, takeDuration) {
  const remaining = Math.max(0, audio.duration - audio.trimStart)
  if (!takeDuration) {
    return `TRACK ${formatDuration(audio.duration)} · TAKE LENGTH IS SET ON COMPOSE`
  }
  if (remaining >= takeDuration) {
    return `COVERS THE TAKE · CUT AT ${formatDuration(takeDuration)}`
  }
  if (audio.loop) {
    return `SHORTER THAN THE TAKE · LOOPS FROM ${formatDuration(audio.trimStart)}`
  }
  return `SHORTER THAN THE TAKE · SILENT AFTER ${formatDuration(remaining)}`
}

export function SoundPanel({
  audio,
  takeDuration = 0,
  muted = false,
  onChange,
  onAdd,
  onRemove,
  onToggleMute,
  disabled = false,
  reading = false,
  error = '',
}) {
  const fadeMax = Math.min(5, Math.max(0.5, takeDuration || 5))
  const trimMax = Math.max(0, (audio?.duration ?? 0) - 1)

  if (!audio) {
    return (
      <div>
        <label
          className={cx(
            'group relative flex min-h-[78px] cursor-pointer items-center gap-3 border border-hairline px-3.5 py-3 transition-colors',
            'hover:border-hairline-strong hover:bg-white/[0.02]',
            (disabled || reading) && 'pointer-events-none opacity-50',
          )}
        >
          <CornerTicks className="opacity-50" />
          <input
            type="file"
            accept={ACCEPT}
            className="sr-only"
            aria-label="Add a music track"
            disabled={disabled || reading}
            onChange={(event) => {
              const file = event.target.files?.[0]
              event.target.value = ''
              if (file) onAdd(file)
            }}
          />
          <span className="flex h-9 w-9 shrink-0 items-center justify-center border border-hairline text-steel transition-colors group-hover:border-hairline-strong group-hover:text-cloud">
            {reading ? (
              <span className="anim-pulse h-1.5 w-1.5 bg-signal" />
            ) : (
              <Music2 className="h-4 w-4" strokeWidth={1.4} />
            )}
          </span>
          <span className="min-w-0">
            <span className="mono-label block text-cloud">
              {reading ? 'READING TRACK' : 'ADD MUSIC'}
            </span>
            <span className="mono-meta mt-1.5 block text-[9px] text-steel/45">
              MP3 · WAV · M4A / 10 MIN · 50 MB
            </span>
          </span>
          <span className="mono-meta ml-auto hidden text-[9px] text-steel/30 sm:block">
            BROWSE
          </span>
        </label>
        {error && <p className="mono-meta mt-2 text-danger">{error}</p>}
      </div>
    )
  }

  return (
    <div className="border border-hairline">
      <div className="flex items-center justify-between gap-2 border-b border-hairline px-3 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <span
            className={cx('h-[5px] w-[5px] shrink-0', muted ? 'bg-steel/40' : 'bg-signal')}
            aria-hidden="true"
          />
          <span className="truncate text-[11px] text-cloud/90">{audio.name}</span>
        </div>
        <div className="flex shrink-0 items-center">
          <button
            type="button"
            onClick={onToggleMute}
            aria-pressed={muted}
            aria-label={muted ? 'Unmute preview music' : 'Mute preview music'}
            className="flex h-6 w-6 items-center justify-center text-steel transition-colors hover:text-cloud"
          >
            {muted ? (
              <VolumeX className="h-3.5 w-3.5" strokeWidth={1.5} />
            ) : (
              <Volume2 className="h-3.5 w-3.5" strokeWidth={1.5} />
            )}
          </button>
          <button
            type="button"
            onClick={onRemove}
            disabled={disabled}
            aria-label="Remove music track"
            className="ml-0.5 flex h-6 w-6 items-center justify-center text-steel transition-colors hover:text-cloud disabled:opacity-40"
          >
            <X className="h-3.5 w-3.5" strokeWidth={1.5} />
          </button>
        </div>
      </div>

      <div className="px-3 pt-3">
        <Waveform
          peaks={audio.peaks}
          trimStart={audio.trimStart}
          duration={audio.duration}
          beat={audio.beat}
        />
        <div className="mt-1.5 flex items-baseline justify-between gap-2">
          <span className="mono-meta text-[9px] text-steel/40">
            {formatDuration(audio.duration)}
          </span>
          <span className="flex items-baseline gap-1.5">
            {audio.beat && (
              <>
                <span
                  className="mono-meta text-[9px] tabular-nums tracking-[0.14em] text-signal/75"
                  title="Cards enter on consecutive beats"
                >
                  {Math.round(audio.beat.bpm)} BPM
                </span>
                <span className="mono-meta text-[9px] text-steel/25" aria-hidden="true">
                  /
                </span>
              </>
            )}
            <span className="mono-meta text-[9px] text-steel/40">
              {muted ? 'MUTED IN PREVIEW' : 'AUDIBLE IN PREVIEW'}
            </span>
          </span>
        </div>
      </div>

      <div className="space-y-3 px-3 py-3">
        <AudioRange
          label="START AT"
          value={Math.min(audio.trimStart, trimMax)}
          min={0}
          max={Math.max(0.1, trimMax)}
          step={0.1}
          display={formatDuration(audio.trimStart)}
          onChange={(value) => onChange({ trimStart: value })}
          disabled={disabled}
        />
        <AudioRange
          label="LEVEL"
          value={audio.volume}
          min={0}
          max={1}
          step={0.01}
          display={`${Math.round(audio.volume * 100)}%`}
          onChange={(value) => onChange({ volume: value })}
          disabled={disabled}
        />
        <div className="grid grid-cols-2 gap-3">
          <AudioRange
            label="FADE IN"
            value={audio.fadeIn}
            min={0}
            max={fadeMax}
            step={0.1}
            display={`${audio.fadeIn.toFixed(1)}s`}
            onChange={(value) => onChange({ fadeIn: value })}
            disabled={disabled}
          />
          <AudioRange
            label="FADE OUT"
            value={audio.fadeOut}
            min={0}
            max={fadeMax}
            step={0.1}
            display={`${audio.fadeOut.toFixed(1)}s`}
            onChange={(value) => onChange({ fadeOut: value })}
            disabled={disabled}
          />
        </div>
      </div>

      <div className="flex items-center justify-between border-t border-hairline px-3 py-2.5">
        <span className="mono-meta text-[9px] tracking-[0.14em] text-steel/55">LOOP TO FIT</span>
        <LoopToggle
          checked={audio.loop}
          onChange={(loop) => onChange({ loop })}
          disabled={disabled}
        />
      </div>

      <p className="mono-meta border-t border-hairline px-3 py-2 text-[9px] text-steel/35">
        {coverageNote(audio, takeDuration)}
      </p>
      {error && <p className="mono-meta border-t border-hairline px-3 py-2 text-danger">{error}</p>}
    </div>
  )
}
