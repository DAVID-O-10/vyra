import { lazy, Suspense, useEffect, useState } from 'react'
import { Hero } from './components/brand/Hero'
import { BrandMark } from './components/brand/BrandMark'
import { ErrorBoundary } from './components/ui/ErrorBoundary'
import { OutputWindow } from './components/studio/OutputWindow'

const Studio = lazy(() =>
  import('./components/studio/Studio').then((module) => ({ default: module.Studio })),
)

function StudioBoot() {
  return (
    <div className="flex min-h-[100dvh] flex-col items-center justify-center gap-6 bg-obsidian">
      <BrandMark className="h-8 w-8 text-cloud" />
      <div className="h-[2px] w-24 overflow-hidden bg-white/10">
        <div className="anim-pulse h-full w-1/2 bg-signal" />
      </div>
      <span className="mono-label text-steel/60">OPENING STUDIO</span>
    </div>
  )
}

export default function App() {
  const [view, setView] = useState('landing')
  const isOutputWindow = new URLSearchParams(window.location.search).get('output') === '1'

  useEffect(() => {
    if (!isOutputWindow) window.scrollTo(0, 0)
  }, [isOutputWindow, view])

  if (isOutputWindow) return <OutputWindow />

  return (
    <div className="relative min-h-[100dvh] bg-obsidian text-cloud">
      <ErrorBoundary key={view}>
        {view === 'landing' ? (
          <Hero onStart={() => setView('studio')} />
        ) : (
          <Suspense fallback={<StudioBoot />}>
            <Studio />
          </Suspense>
        )}
      </ErrorBoundary>
      <div className="grain-overlay pointer-events-none fixed inset-0 z-50" aria-hidden="true" />
    </div>
  )
}
