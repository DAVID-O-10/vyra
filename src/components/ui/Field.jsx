import { useId } from 'react'
import { cx } from './cx'

export function Field({
  label,
  value,
  onChange,
  maxLength,
  placeholder,
  hint,
  font = 'sans',
  disabled = false,
  error,
  id,
  autoFocus = false,
}) {
  const autoId = useId()
  const inputId = id ?? `field-${autoId}`
  const hintId = `${inputId}-hint`
  const remaining = maxLength - value.length
  const nearLimit = remaining <= Math.max(4, Math.round(maxLength * 0.12))

  return (
    <div className="group/field">
      <div className="flex items-baseline justify-between gap-4">
        <label htmlFor={inputId} className="mono-label text-steel">
          {label}
        </label>
        <span
          className={cx(
            'mono-meta tabular-nums transition-colors',
            nearLimit ? 'text-signal-soft' : 'text-steel/60',
          )}
        >
          {String(value.length).padStart(2, '0')}/{maxLength}
        </span>
      </div>
      <input
        id={inputId}
        type="text"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        maxLength={maxLength}
        placeholder={placeholder}
        disabled={disabled}
        autoFocus={autoFocus}
        aria-describedby={hint ? hintId : undefined}
        aria-invalid={error ? 'true' : undefined}
        className={cx(
          'mt-2 w-full border-0 border-b border-hairline bg-transparent pb-3 pt-2 text-cloud placeholder:text-steel/50 focus:border-signal focus:outline-none disabled:cursor-not-allowed disabled:text-steel/60',
          font === 'display'
            ? 'font-display text-[22px] leading-tight tracking-[-0.02em]'
            : 'text-[15px] leading-relaxed',
        )}
      />
      {(hint || error) && (
        <p
          id={hintId}
          className={cx('mono-meta mt-2', error ? 'text-danger' : 'text-steel/60')}
        >
          {error || hint}
        </p>
      )}
    </div>
  )
}
