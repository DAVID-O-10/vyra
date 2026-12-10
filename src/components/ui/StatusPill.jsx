import { cx } from './cx'

export function StatusPill({ status }) {
  const label =
    status === 'ready'
      ? 'READY'
      : status === 'working'
        ? 'COMPOSING'
        : status === 'error'
          ? 'ATTENTION'
          : 'DRAFT'
  const active = status === 'working'
  const highlight = status === 'ready' || status === 'working'

  return (
    <span className="inline-flex items-center gap-2 border border-hairline px-2.5 py-1.5">
      <span
        className={cx(
          'h-1.5 w-1.5',
          highlight ? 'bg-signal' : 'bg-steel',
          active && 'anim-pulse',
        )}
      />
      <span className="mono-label text-steel">{label}</span>
    </span>
  )
}
