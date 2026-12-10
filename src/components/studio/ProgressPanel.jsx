import { STAGES } from '../../lib/constants'
import { CornerTicks } from '../ui/CornerTicks'
import { cx } from '../ui/cx'

export function ProgressPanel({ stageIndex = 0, log = '', formatLabel = '16:9' }) {
  return (
    <div className="relative h-full w-full overflow-hidden bg-[#07080e]">
      <div className="absolute inset-0 stage-glow opacity-40" aria-hidden="true" />
      <div className="grain-overlay absolute inset-0" aria-hidden="true" />
      <CornerTicks tone="strong" />

      <div className="relative flex h-full flex-col justify-between p-6 sm:p-7">
        <div className="flex items-center justify-between">
          <span className="mono-label text-steel/70">COMPOSING</span>
          <span className="mono-meta text-steel/50">
            {String(Math.min(stageIndex + 1, 4)).padStart(2, '0')} / 04
          </span>
        </div>

        <ol className="space-y-0">
          {STAGES.map((stage, index) => {
            const state =
              index < stageIndex ? 'done' : index === stageIndex ? 'active' : 'pending'
            return (
              <li key={stage.id} className="flex items-center gap-4 py-2.5">
                <span
                  className={cx(
                    'h-[7px] w-[7px] shrink-0',
                    state === 'done' && 'bg-signal',
                    state === 'active' && 'anim-pulse bg-signal',
                    state === 'pending' && 'border border-steel/40',
                  )}
                />
                <span
                  className={cx(
                    'font-display text-[15px] tracking-[-0.01em] transition-colors',
                    state === 'pending' ? 'text-steel/45' : 'text-cloud',
                  )}
                >
                  {stage.label}
                </span>
                <span className="mono-meta ml-auto text-[9px] text-steel/40">
                  {state === 'done' ? 'OK' : state === 'active' ? '···' : ''}
                </span>
              </li>
            )
          })}
        </ol>

        <div>
          <p className="mono-meta min-h-[14px] text-steel/70">{log}</p>
          <div className="mt-4 h-[2px] w-full bg-white/10">
            <div
              className="h-full bg-signal transition-[width] duration-500 ease-out"
              style={{ width: `${((stageIndex + 0.35) / STAGES.length) * 100}%` }}
            />
          </div>
          <div className="mt-3 flex items-center justify-between">
            <span className="mono-meta text-[9px] text-steel/40">LOCAL PROCESSING</span>
            <span className="mono-meta text-[9px] text-steel/40">{formatLabel} · 1080P</span>
          </div>
        </div>
      </div>
    </div>
  )
}
