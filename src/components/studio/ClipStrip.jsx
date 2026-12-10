import { X } from 'lucide-react'
import { formatDuration } from '../../lib/format'

export function ClipStrip({ clips, onRemove, disabled = false }) {
  if (!clips.length) return null

  return (
    <ul className="mt-3 grid grid-cols-2 gap-2">
      {clips.map((clip, index) => (
        <li
          key={clip.id}
          className="group/clip relative overflow-hidden border border-hairline bg-slate-deep/30"
        >
          <div className="relative aspect-[16/10] overflow-hidden bg-obsidian">
            {clip.thumb ? (
              <img
                src={clip.thumb}
                alt=""
                className="h-full w-full object-cover opacity-75 grayscale transition-opacity duration-300 group-hover/clip:opacity-95"
              />
            ) : (
              <div className="h-full w-full bg-[linear-gradient(145deg,#1b2030,#0a0c13)]" />
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-obsidian/60 to-transparent" />
            <span className="mono-label absolute left-2 top-2 text-cloud/70">
              {String(index + 1).padStart(2, '0')}
            </span>
            {!disabled && (
              <button
                type="button"
                onClick={() => onRemove(clip.id)}
                className="absolute right-1.5 top-1.5 flex h-6 w-6 items-center justify-center border border-cloud/20 bg-obsidian/70 text-steel transition-colors hover:border-cloud/40 hover:text-cloud"
                aria-label={`Remove ${clip.name}`}
              >
                <X className="h-3 w-3" strokeWidth={1.5} />
              </button>
            )}
          </div>
          <div className="px-2.5 py-2">
            <p className="truncate text-[11px] leading-snug text-cloud/85">{clip.name}</p>
            <p className="mono-meta mt-1 text-[9px] text-steel/60">
              {formatDuration(clip.duration)} · {clip.width}×{clip.height}
            </p>
          </div>
        </li>
      ))}
    </ul>
  )
}
