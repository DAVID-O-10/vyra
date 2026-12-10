export function BrandMark({ className = '' }) {
  return (
    <svg
      viewBox="0 0 28 28"
      className={className}
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      <path
        d="M2 9V2h7M19 2h7v7M26 19v7h-7M9 26H2v-7"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="square"
      />
      <rect x="16.5" y="16.5" width="6" height="6" fill="#8057FF" />
    </svg>
  )
}

export function Wordmark({ className = '' }) {
  return (
    <span className={`font-display text-[15px] font-medium tracking-[0.26em] ${className}`}>
      VYRA
    </span>
  )
}
