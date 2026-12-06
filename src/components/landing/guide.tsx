'use client';

import { Smartphone } from 'lucide-react';
import { DeviceFrame, Reveal, SCREENS, SectionHeading, type Screen } from './primitives';

const STEPS: { title: string; body: string; shot: Screen; anchor?: 'top' | 'bottom' }[] = [
  {
    title: 'Build your plan',
    body: 'Sort muscles into Emphasize, Grow, Train or Maintain and pick your training days. Myoquant builds the whole block, or you can build it by hand.',
    shot: SCREENS.builder,
  },
  {
    title: 'Check in before you train',
    body: 'Tell it when each muscle stopped feeling sore. That one tap decides whether you add sets this week.',
    shot: SCREENS.checkin,
    anchor: 'bottom',
  },
  {
    title: 'Log your sets',
    body: 'Every set shows a target weight and reps with a coach line. Tap to log it and the rest timer starts on its own.',
    shot: SCREENS.workout,
  },
  {
    title: 'Watch it adapt',
    body: 'See sets per muscle and your new bests. Next week’s sets move up or hold based on how you recovered.',
    shot: SCREENS.progress,
  },
];

export function Guide() {
  return (
    <section id="how" className="scroll-mt-24 px-2 py-[clamp(4rem,10vh,7rem)] sm:px-3">
      <div className="mx-auto max-w-[1400px] rounded-[24px] bg-white/[0.03] px-4 py-[clamp(4rem,10vh,6.5rem)] sm:px-8">
        <Reveal>
          <SectionHeading title="How to" soft="use it.">
            Four steps from signing up to a plan that adjusts itself.
          </SectionHeading>
        </Reveal>
        <ol className="mt-14 grid gap-x-5 gap-y-14 sm:grid-cols-2 lg:grid-cols-4">
          {STEPS.map((s, i) => (
            <li key={s.title} className="list-none">
              <Reveal delay={(i % 4) * 0.07}>
                <div className="relative mx-auto max-w-[270px]">
                  <DeviceFrame shot={s.shot} anchor={s.anchor} crop />
                </div>
                <div className="mt-6 flex items-baseline gap-3">
                  <span className="num-display text-display text-foreground/40" aria-hidden="true">{i + 1}</span>
                  <h3 className="text-lg font-medium tracking-tight">
                    <span className="sr-only">Step {i + 1}: </span>
                    {s.title}
                  </h3>
                </div>
                <p className="mt-2 hidden text-base md:block leading-relaxed text-text-muted">{s.body}</p>
              </Reveal>
            </li>
          ))}
        </ol>

        <Reveal delay={0.1}>
          <div className="glass mx-auto mt-16 flex max-w-3xl flex-col gap-5 rounded-[24px] p-6 sm:flex-row sm:items-center sm:gap-8 sm:p-7">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-[16px] bg-white/[0.08]">
              <Smartphone size={22} strokeWidth={1.5} aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h3 className="text-lg font-medium tracking-tight">Install it like an app</h3>
              <p className="mt-1.5 hidden text-base leading-relaxed text-text-muted md:block">
                <strong className="font-medium text-foreground/90">iPhone:</strong> tap Share, then Add to Home Screen.
              </p>
              <p className="hidden text-base leading-relaxed text-text-muted md:block">
                <strong className="font-medium text-foreground/90">Android:</strong> tap Install app in your browser menu.
              </p>
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  );
}
