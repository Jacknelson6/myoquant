'use client';

import { Check } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { DeviceFrame, GlassShot, Reveal, SCREENS } from './primitives';

function Split({
  title, soft, body, bullets, visual, flip,
}: { title: string; soft: string; body: string; bullets: string[]; visual: ReactNode; flip?: boolean }) {
  return (
    <div className="grid items-center gap-10 lg:grid-cols-2 lg:gap-20">
      <Reveal className={cn(flip && 'lg:order-2')}>
        <h3 className="text-[clamp(1.9rem,3.6vw,2.8rem)] font-light leading-[1.08] tracking-[-0.03em] [text-wrap:balance]">
          {title} <span className="text-foreground/50">{soft}</span>
        </h3>
        <p className="mt-5 hidden max-w-[46ch] md:block text-md leading-relaxed text-text-muted">{body}</p>
        <ul className="mt-7 space-y-3.5">
          {bullets.map((b) => (
            <li key={b} className="flex gap-3 text-base">
              <Check size={18} className="mt-0.5 shrink-0 text-foreground/80" aria-hidden="true" />
              {b}
            </li>
          ))}
        </ul>
      </Reveal>
      <Reveal delay={0.1} className={cn(flip && 'lg:order-1')}>{visual}</Reveal>
    </div>
  );
}

export function Features() {
  return (
    <section className="mx-auto max-w-6xl space-y-[clamp(5rem,12vh,8rem)] px-6 py-[clamp(4rem,10vh,7rem)] sm:px-10">
      <Split
        title="Every set"
        soft="has a target."
        body="No guessing what to load. Myoquant looks at last time and tells you what to lift now, and why."
        bullets={[
          'Each set gets its own weight and reps',
          'A coach line tells you why, in plain English',
          'Reps left is one tap after your last set',
        ]}
        visual={<GlassShot shot={SCREENS.cropSet} className="mx-auto max-w-[470px]" />}
      />
      <Split
        flip
        title="Your plan"
        soft="adapts every week."
        body="How you recover decides what happens next. Nothing changes behind your back."
        bullets={[
          'Sets go up or hold based on how you recovered',
          'It suggests lighter days and deloads, and you decide',
          'Every change comes with a one-line reason',
        ]}
        visual={
          <div className="relative mx-auto max-w-[400px] pb-20 sm:pb-24">
            <DeviceFrame shot={SCREENS.week} crop className="mx-auto w-[68%]" />
            <GlassShot shot={SCREENS.cropCoach} className="absolute inset-x-0 bottom-0 w-[88%] shadow-2xl sm:w-[84%]" />
          </div>
        }
      />
    </section>
  );
}
