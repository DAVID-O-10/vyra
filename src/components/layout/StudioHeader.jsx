import { BrandMark, Wordmark } from '../brand/BrandMark'
import { StatusPill } from '../ui/StatusPill'

export function StudioHeader({ status }) {
  return (
    <header className="sticky top-0 z-30 border-b border-hairline bg-obsidian/85 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-[1440px] items-center justify-between px-5 lg:px-10">
        <div className="flex items-center gap-3 text-cloud">
          <BrandMark className="h-6 w-6" />
          <Wordmark />
          <span className="mono-meta hidden text-steel/40 sm:inline">/ STUDIO</span>
        </div>
        <div className="flex items-center gap-4">
          <span className="mono-label hidden text-steel/60 lg:inline">MAKE EVERY FRAME MOVE.</span>
          <StatusPill status={status} />
        </div>
      </div>
    </header>
  )
}
