import { useRef, useState } from 'react'
import { Upload } from 'lucide-react'
import { cx } from '../ui/cx'
import { CornerTicks } from '../ui/CornerTicks'
import { LIMITS } from '../../lib/constants'

export function UploadZone({ onFiles, disabled = false, reading = false, count = 0 }) {
  const inputRef = useRef(null)
  const [dragging, setDragging] = useState(false)

  const handleFiles = (fileList) => {
    if (!fileList?.length) return
    onFiles(Array.from(fileList))
  }

  return (
    <div>
      <input
        ref={inputRef}
        type="file"
        accept="video/*,.mp4,.mov,.webm,.m4v,.mkv"
        multiple
        className="sr-only"
        onChange={(event) => {
          handleFiles(event.target.files)
          event.target.value = ''
        }}
        aria-label="Choose video clips"
      />
      <label
        onDragOver={(event) => {
          event.preventDefault()
          if (!disabled) setDragging(true)
        }}
        onDragLeave={(event) => {
          event.preventDefault()
          setDragging(false)
        }}
        onDrop={(event) => {
          event.preventDefault()
          setDragging(false)
          if (!disabled) handleFiles(event.dataTransfer.files)
        }}
        onClick={(event) => {
          if (disabled) {
            event.preventDefault()
            return
          }
          inputRef.current?.click()
        }}
        tabIndex={disabled ? -1 : 0}
        onKeyDown={(event) => {
          if (disabled) return
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault()
            inputRef.current?.click()
          }
        }}
        aria-disabled={disabled}
        className={cx(
          'group relative flex min-h-[148px] cursor-pointer flex-col items-center justify-center gap-3 border border-hairline px-6 py-8 text-center transition-colors duration-200',
          dragging
            ? 'border-signal/70 bg-signal/[0.06]'
            : 'hover:border-hairline-strong hover:bg-white/[0.02]',
          disabled && 'pointer-events-none opacity-40',
        )}
      >
        <CornerTicks className={dragging ? 'opacity-100' : 'opacity-60'} />
        <Upload
          className={cx(
            'h-[18px] w-[18px] transition-colors',
            dragging ? 'text-signal' : 'text-steel group-hover:text-cloud',
          )}
          strokeWidth={1.4}
        />
        <div>
          <p className="text-[13px] text-cloud">
            {reading ? (
              <span className="text-signal-soft">Reading clips…</span>
            ) : (
              <>
                Drop clips here <span className="text-steel">or</span>{' '}
                <span className="underline decoration-signal/70 underline-offset-4">browse</span>
              </>
            )}
          </p>
          <p className="mono-meta mt-2 text-steel/60">
            MP4 · MOV · WEBM&nbsp;&nbsp;/&nbsp;&nbsp;MAX {LIMITS.maxClips} CLIPS · 200 MB EACH
          </p>
          <p className="mono-meta mt-1 text-[9px] text-steel/40">
            10–20 S CLIPS PLAY BEST · EVERY CLIP RUNS TO ITS END
          </p>
        </div>
        {count > 0 && (
          <span className="mono-meta absolute bottom-2 right-2 text-steel/40">
            {String(count).padStart(2, '0')} ADDED
          </span>
        )}
      </label>
    </div>
  )
}
