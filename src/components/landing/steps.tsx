'use client';

import { cn } from '@/lib/utils';
import { DeviceFrame, Reveal, SCREENS, SectionHeading, Shot, type Screen } from './primitives';

type Step = { title: string; body: string; shot: Screen; phone?: boolean };

export function Steps({ exerciseCount }: { exerciseCount: number }) {
  const steps: Step[] = [
    {
      title: 'Pick what to grow',
      body: 'Sort muscles into Emphasize, Grow, Train or Maintain and choose your days. Myoquant builds the whole plan: exercises, sets and a deload.',
      shot: SCREENS.cropBuilder,
    },
    {
      title: 'Tell it how you feel',
      body: 'Before you train, tap how sore each muscle is. That decides whether it gets more sets this week or holds.',
      shot: SCREENS.cropCheckin,
    },
    {
      title: 'Hit the target, tap to log',
      body: 'Every set has a weight and rep target from your last session. One tap logs it and the rest timer starts.',
      shot: SCREENS.cropSet,
    },
    {
      title: `Learn all ${exerciseCount} exercises`,
      body: 'Ember demos every movement, with the muscles it works and the cues that matter. Swap anything that hurts.',
      shot: SCREENS.exercise,
      phone: true,
    },
    {
      title: 'Keep the streak alive',
      body: 'A daily streak that forgives a short week, badges you earn from real training, and levels that lock nothing.',
      shot: SCREENS.cropStreak,
    },
  ];

  return (
    <section id="how" className="scroll-mt-24 px-5 py-[clamp(4.5rem,11vh,8rem)] sm:px-8">
      <div className="mx-auto max-w-6xl">
        <Reveal>
          <SectionHeading title="How it" soft="works.">
            Five steps, repeated every week until the plan is done. Then it builds the next one.
          </SectionHeading>
        </Reveal>
        <ol className="mt-12 divide-y divide-white/[0.07] border-y border-white/[0.07] sm:mt-16">
          {steps.map((s, i) => (
            <li key={s.title} className="py-10 sm:py-16">
              <Reveal className="grid items-center gap-8 lg:grid-cols-2 lg:gap-20">
                <div className={cn(i % 2 === 1 && 'lg:order-2')}>
                  <p className="font-mono text-sm tabular-nums text-ember" aria-hidden="true">{String(i + 1).padStart(2, '0')}</p>
                  <h3 className="mt-3 text-[clamp(1.75rem,3.2vw,2.6rem)] font-normal leading-[1.08] tracking-[-0.03em] [text-wrap:balance]">
                    <span className="sr-only">Step {i + 1}: </span>
                    {s.title}
                  </h3>
                  <p className="mt-4 hidden max-w-[42ch] text-md leading-relaxed text-text-muted md:block">{s.body}</p>
                </div>
                <div className={cn('flex justify-center', i % 2 === 1 && 'lg:order-1')}>
                  {s.phone ? (
                    <DeviceFrame shot={s.shot} maxH={560} className="w-full max-w-[300px]" />
                  ) : (
                    <Shot shot={s.shot} maxH={520} className="w-full max-w-[400px]" />
                  )}
                </div>
              </Reveal>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
