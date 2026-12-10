import { CornerTicks } from '../ui/CornerTicks'

const FILM = {
  sunset:
    'radial-gradient(60% 44% at 74% 18%, rgba(255,228,178,0.85) 0%, rgba(255,166,96,0.32) 40%, transparent 70%), linear-gradient(168deg, #e9a25c 0%, #c25a3c 42%, #472f4e 78%, #0b0e15 100%)',
  sea: 'radial-gradient(58% 40% at 30% 24%, rgba(196,247,244,0.6) 0%, transparent 62%), linear-gradient(172deg, #1f7f96 0%, #4fb5ba 38%, #14425a 74%, #060b12 100%)',
  field:
    'radial-gradient(60% 44% at 70% 20%, rgba(247,240,178,0.62) 0%, transparent 62%), linear-gradient(170deg, #7e9645 0%, #b9b45c 40%, #2f3a1b 78%, #0a0c08 100%)',
  city: 'radial-gradient(52% 40% at 62% 24%, rgba(244,188,255,0.66) 0%, transparent 60%), linear-gradient(168deg, #3a2260 0%, #7c4196 40%, #241a3a 78%, #08060c 100%)',
  ember:
    'radial-gradient(56% 42% at 40% 22%, rgba(255,214,170,0.6) 0%, transparent 62%), linear-gradient(174deg, #c4713f 0%, #94362f 44%, #3a1a1a 80%, #0a0707 100%)',
}

const FRAMES = [
  {
    key: '01',
    left: '5%',
    top: '42%',
    variant: 'field',
    title: 'Field notes',
    caption: 'Edge of daylight',
    duration: 21,
    delay: -6,
    driftX: 8,
    driftY: -12,
    // The plate runs past the trim; its words step in so the crop never eats a
    // letter — the same trade the engine makes live.
    padLeft: 19,
  },
  {
    key: '02',
    left: '30.5%',
    top: '31%',
    variant: 'sunset',
    title: 'Last light',
    caption: 'Held at the horizon',
    duration: 18,
    delay: -2,
    driftX: -7,
    driftY: 9,
  },
  {
    key: '03',
    left: '50%',
    top: '60%',
    variant: 'sea',
    title: 'Sea change',
    caption: 'Out past the break',
    duration: 24,
    delay: -11,
    driftX: 5,
    driftY: -8,
  },
  {
    key: '04',
    left: '69.5%',
    top: '32%',
    variant: 'city',
    title: 'City limits',
    caption: 'After the rain',
    duration: 20,
    delay: -8,
    driftX: -8,
    driftY: 10,
  },
  {
    key: '05',
    left: '95%',
    top: '58%',
    variant: 'ember',
    title: 'Still warm',
    caption: 'Before the embers',
    duration: 23,
    delay: -4,
    driftX: -6,
    driftY: 8,
    padRight: 19,
  },
]

export function HeroComposition() {
  return (
    <div className="relative mx-auto w-full max-w-[600px]">
      <div className="mb-3 flex items-center justify-between">
        <span className="mono-label text-steel/70">OUTPUT / 16:9</span>
        <span className="mono-label text-steel/70">FIVE CARDS / ONE TAKE</span>
      </div>

      <div className="relative aspect-[16/9] w-full overflow-hidden border border-hairline bg-[#07080e]">
        <div className="absolute inset-0 stage-glow opacity-40" aria-hidden="true" />

        <div className="absolute inset-0">
          {FRAMES.map((frame) => (
            <div
              key={frame.key}
              className="absolute aspect-[179/454] h-[55%]"
              style={{
                left: frame.left,
                top: frame.top,
                transform: 'translate(-50%, -50%)',
              }}
            >
              <div
                className="anim-drift h-full w-full"
                style={{
                  '--drift-x': `${frame.driftX}px`,
                  '--drift-y': `${frame.driftY}px`,
                  '--drift-duration': `${frame.duration}s`,
                  animationDelay: `${frame.delay}s`,
                }}
              >
                <div
                  className="relative flex h-full w-full flex-col bg-[#090b12]"
                  style={{
                    boxShadow: '0 22px 40px -30px rgba(0,0,0,0.95)',
                  }}
                >
                  <div
                    className="flex h-[15%] items-end overflow-hidden pb-[2%]"
                    style={{
                      paddingLeft: `${frame.padLeft ?? 9}%`,
                      paddingRight: `${frame.padRight ?? 9}%`,
                    }}
                  >
                    <p className="line-clamp-2 font-mono text-[clamp(4px,0.5vw,6px)] leading-[1.3] tracking-[0.09em] text-cloud">
                      {frame.title}
                    </p>
                  </div>

                  <div
                    className="relative min-h-0 flex-1 overflow-hidden border-y border-cloud/15"
                    style={{ background: FILM[frame.variant] }}
                    aria-hidden="true"
                  />

                  <div
                    className="relative h-[15%] overflow-hidden pt-[3%]"
                    style={{
                      paddingLeft: `${frame.padLeft ?? 9}%`,
                      paddingRight: `${frame.padRight ?? 9}%`,
                    }}
                  >
                    <p className="line-clamp-2 font-mono text-[clamp(4px,0.46vw,5.5px)] leading-[1.3] tracking-[0.11em] text-cloud">
                      {frame.caption}
                    </p>
                    <span
                      className="absolute bottom-[4%] block h-[1.5px] w-[18%] bg-signal"
                      style={{ left: `${frame.padLeft ?? 9}%` }}
                    />
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>

        <CornerTicks tone="strong" />
      </div>

      <div className="mt-3 flex items-center justify-between">
        <span className="mono-meta text-steel/60">FIVE PORTRAIT CARDS · LANDSCAPE MASTER</span>
        <span className="mono-meta text-steel/60">1080P · 30 FPS</span>
      </div>
    </div>
  )
}
