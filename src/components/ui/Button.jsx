import { cx } from './cx'

const VARIANTS = {
  primary:
    'border-signal bg-signal text-obsidian hover:border-signal-soft hover:bg-signal-soft active:translate-y-px disabled:border-white/10 disabled:bg-white/[0.04] disabled:text-steel/60',
  ghost:
    'border-hairline bg-transparent text-cloud hover:border-hairline-strong hover:bg-white/[0.04] active:translate-y-px disabled:border-white/[0.06] disabled:text-steel/40',
  quiet:
    'border-transparent bg-transparent text-steel hover:text-cloud active:translate-y-px disabled:text-steel/40',
}

const SIZES = {
  sm: 'h-9 px-3.5 text-[12px]',
  md: 'h-10 px-4 text-[13px]',
  lg: 'h-12 px-6 text-[14px]',
}

export function Button({
  children,
  variant = 'primary',
  size = 'md',
  className,
  as: Tag = 'button',
  ...props
}) {
  return (
    <Tag
      className={cx(
        'group inline-flex select-none items-center justify-center gap-2 whitespace-nowrap border font-medium transition-[background-color,border-color,color,transform] duration-200 disabled:cursor-not-allowed',
        VARIANTS[variant],
        SIZES[size],
        className,
      )}
      {...props}
    >
      {children}
    </Tag>
  )
}
