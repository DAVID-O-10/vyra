import { cx } from './cx'

export function CornerTicks({ className = '', tone = 'default' }) {
  const color = tone === 'strong' ? 'border-cloud/35' : 'border-cloud/20'
  return (
    <span aria-hidden="true" className={cx('pointer-events-none absolute inset-0', className)}>
      <span className={cx('absolute -left-px -top-px h-2.5 w-2.5 border-l border-t', color)} />
      <span className={cx('absolute -right-px -top-px h-2.5 w-2.5 border-r border-t', color)} />
      <span className={cx('absolute -bottom-px -left-px h-2.5 w-2.5 border-b border-l', color)} />
      <span className={cx('absolute -bottom-px -right-px h-2.5 w-2.5 border-b border-r', color)} />
    </span>
  )
}
