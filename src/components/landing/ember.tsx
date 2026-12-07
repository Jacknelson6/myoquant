'use client';

import { Check } from 'lucide-react';
import { DeviceFrame, Reveal, SCREENS, SectionHeading, Shot } from './primitives';

const POINTS = [
  'One line when it matters, silence when it does not',
  'Badges and levels come from real training only',
  'No nags, no countdowns, nothing to buy',
];

export function MeetEmber() {
  return (
    <section id="ember" className="relative scroll-mt-24 px-5 py-[clamp(4.5rem,11vh,8rem)] sm:px-8">
      <div className="mx-auto grid max-w-6xl items-center gap-14 lg:grid-cols-[1fr_minmax(0,520px)] lg:gap-20">
        <Reveal>
          <SectionHeading align="left" title="Meet Ember," soft="your coach.">
            Ember spots your new bests, notices when a muscle is still sore and keeps you honest about the habit.
          </SectionHeading>
          <ul className="mt-8 hidden space-y-3 md:block">
            {POINTS.map((p) => (
              <li key={p} className="flex gap-3 text-base text-foreground/85">
                <Check size={18} className="mt-0.5 shrink-0 text-ember" aria-hidden="true" />
                {p}
              </li>
            ))}
          </ul>
        </Reveal>
        <Reveal delay={0.1}>
          <div className="relative mx-auto max-w-[460px] pb-10 sm:pb-0">
            <span
              aria-hidden="true"
              className="ember-breathe pointer-events-none absolute inset-[10%] rounded-full blur-[70px]"
              style={{ background: 'radial-gradient(closest-side, rgba(255,106,31,0.35), transparent 75%)' }}
            />
            <DeviceFrame shot={SCREENS.badges} maxH={600} className="relative mx-auto w-[72%] max-w-[300px]" />
            <Shot shot={SCREENS.cropEmber} className="absolute -left-2 top-[12%] w-[64%] shadow-[0_24px_60px_-12px_rgba(0,0,0,0.85)] sm:-left-8" />
            <Shot shot={SCREENS.cropCoach} className="absolute -right-2 bottom-[6%] w-[64%] shadow-[0_24px_60px_-12px_rgba(0,0,0,0.85)] sm:-right-8" />
          </div>
        </Reveal>
      </div>
    </section>
  );
}
