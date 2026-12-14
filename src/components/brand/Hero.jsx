import { ArrowDown, ArrowRight } from 'lucide-react'
import { BrandMark, Wordmark } from './BrandMark'
import { HeroComposition } from './HeroComposition'
import { Button } from '../ui/Button'

const STEPS = [
  {
    number: '01',
    title: 'Footage',
    copy: 'Drop up to sixteen clips. Every one is analysed locally, on your machine.',
  },
  {
    number: '02',
    title: 'Words',
    copy: 'One headline for the band above every film. One supporting line for the band below.',
  },
  {
    number: '03',
    title: 'Composition',
    copy: 'VYRA threads the clips through five portrait cards on a black landscape stage. Each card travels its own path and moves with its footage, then hands over to the next clip in line.',
  },
]

export function Hero({ onStart }) {
  return (
    <div className="relative min-h-[100dvh] bg-obsidian">
      <header className="relative z-10 border-b border-hairline">
        <div className="mx-auto flex h-16 max-w-[1440px] items-center justify-between px-5 lg:px-10">
          <div className="flex items-center gap-3 text-cloud">
            <BrandMark className="h-6 w-6" />
            <Wordmark />
          </div>
          <div className="flex items-center gap-5">
            <span className="mono-label hidden text-steel/70 sm:block">
              MAKE EVERY FRAME MOVE.
            </span>
            <span className="mono-meta hidden text-steel/40 md:block">V1.0 / LOCAL</span>
          </div>
        </div>
      </header>

      <main>
        <section className="mx-auto grid max-w-[1440px] items-center gap-14 px-5 pb-20 pt-14 lg:grid-cols-[1.05fr_0.95fr] lg:gap-10 lg:px-10 lg:pb-24 lg:pt-20">
          <div className="max-w-[620px]">
            <div className="flex items-center gap-2.5 anim-rise">
              <span className="h-[5px] w-[5px] bg-signal" />
              <span className="mono-label text-steel">AUTOMATED CINEMATIC COMPOSITION</span>
            </div>

            <h1
              className="anim-rise mt-7 font-display text-[clamp(3.1rem,7vw,5.4rem)] font-medium leading-[0.94] tracking-[-0.035em] text-cloud"
              style={{ animationDelay: '70ms' }}
            >
              Make every
              <br />
              frame move<span className="text-signal">.</span>
            </h1>

            <p
              className="anim-rise mt-8 max-w-[41ch] text-[15px] leading-relaxed text-steel"
              style={{ animationDelay: '140ms' }}
            >
              Your footage, your words. VYRA threads both through five portrait cards on a black
              landscape stage — a headline tight above the film, a line tight beneath it, and each
              card moving with the footage it carries.
            </p>

            <div
              className="anim-rise mt-10 flex flex-wrap items-center gap-3"
              style={{ animationDelay: '210ms' }}
            >
              <Button size="lg" onClick={onStart}>
                Start a composition
                <ArrowRight
                  className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5"
                  strokeWidth={1.5}
                />
              </Button>
              <Button as="a" href="#process" variant="ghost" size="lg">
                How it works
                <ArrowDown className="h-4 w-4" strokeWidth={1.5} />
              </Button>
            </div>

            <div
              className="anim-rise mt-14 flex items-center gap-4 border-t border-hairline pt-4"
              style={{ animationDelay: '280ms' }}
            >
              <span className="mono-meta text-steel/60">CLIPS → WORDS → COMPOSITION → MP4</span>
            </div>
          </div>

          <div className="anim-rise flex justify-center lg:justify-end" style={{ animationDelay: '160ms' }}>
            <HeroComposition />
          </div>
        </section>

        <section id="process" className="border-t border-hairline">
          <div className="mx-auto max-w-[1440px] px-5 py-20 lg:px-10 lg:py-28">
            <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
              <h2 className="max-w-[16ch] font-display text-[clamp(1.9rem,3.4vw,2.9rem)] font-medium leading-[1.02] tracking-[-0.03em]">
                Three steps.
                <br />
                No timeline.
              </h2>
              <p className="max-w-[34ch] text-[14px] leading-relaxed text-steel">
                VYRA is a composition tool, not an editor. It makes the arrangement decisions so
                you can stay on the idea.
              </p>
            </div>

            <div className="mt-16 grid gap-x-10 gap-y-10 md:grid-cols-3">
              {STEPS.map((step) => (
                <article key={step.number} className="border-t border-hairline pt-6">
                  <div className="flex items-baseline justify-between">
                    <span className="mono-label text-signal">{step.number}</span>
                    <span className="mono-meta text-steel/40">STEP</span>
                  </div>
                  <h3 className="mt-8 font-display text-[22px] font-medium tracking-[-0.02em]">
                    {step.title}
                  </h3>
                  <p className="mt-3 max-w-[32ch] text-[13.5px] leading-relaxed text-steel">
                    {step.copy}
                  </p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className="border-t border-hairline">
          <div className="mx-auto flex max-w-[1440px] flex-col gap-8 px-5 py-16 md:flex-row md:items-end md:justify-between lg:px-10 lg:py-20">
            <div>
              <p className="mono-label text-steel/60">FROM FOOTAGE TO FEELING</p>
              <p className="mt-5 max-w-[18ch] font-display text-[clamp(1.8rem,3.2vw,2.6rem)] font-medium leading-[1.04] tracking-[-0.03em]">
                One brief. One composition.
              </p>
            </div>
            <Button size="lg" onClick={onStart}>
              Start a composition
              <ArrowRight
                className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5"
                strokeWidth={1.5}
              />
            </Button>
          </div>
        </section>
      </main>

      <footer className="border-t border-hairline">
        <div className="mx-auto flex max-w-[1440px] flex-col gap-3 px-5 py-7 sm:flex-row sm:items-center sm:justify-between lg:px-10">
          <div className="flex items-center gap-3">
            <BrandMark className="h-5 w-5 text-cloud/80" />
            <span className="mono-label text-steel/70">VYRA — MAKE EVERY FRAME MOVE.</span>
          </div>
          <span className="mono-meta text-steel/40">
            LOCAL BUILD · NOTHING LEAVES YOUR MACHINE
          </span>
        </div>
      </footer>
    </div>
  )
}
