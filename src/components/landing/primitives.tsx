'use client';

/** Shared building blocks for the landing page sections. */

import { useRef, type ReactNode } from 'react';
import Link from 'next/link';
import { motion, useInView, useReducedMotion } from 'framer-motion';
import { cn } from '@/lib/utils';

export const REPO_URL = 'https://github.com/Jacknelson6/myoquant';
export const EASE = [0.16, 1, 0.3, 1] as const;

/** Real app screenshots (see scripts/capture-screens.mjs). Phone shots are 780x1688, crops vary. */
export const SCREENS = {
  home: { src: '/landing/screens/home.webp', w: 780, h: 1688, alt: 'Myoquant home screen showing this week, the next workout and your coach' },
  workout: { src: '/landing/screens/workout.webp', w: 780, h: 1688, alt: 'Live workout with a target weight and reps for every set and three sets logged' },
  progress: { src: '/landing/screens/progress.webp', w: 780, h: 1688, alt: 'Progress screen with sets per muscle and new bests' },
  builder: { src: '/landing/screens/builder.webp', w: 780, h: 1688, alt: 'Mesocycle builder with muscles sorted into priority levels' },
  checkin: { src: '/landing/screens/checkin.webp', w: 780, h: 1688, alt: 'Soreness check-in sheet asking when each muscle stopped feeling sore' },
  week: { src: '/landing/screens/week.webp', w: 780, h: 1688, alt: 'Week view with a finished workout and the next day expanded with its coach line' },
  cropSet: { src: '/landing/screens/crop-set.webp', w: 780, h: 744, alt: 'A set table with a coach line and three logged sets' },
  cropCoach: { src: '/landing/screens/crop-coach.webp', w: 780, h: 380, alt: 'The coach card summarizing last week and what is next' },
} as const;

export type Screen = (typeof SCREENS)[keyof typeof SCREENS];

/** Keyframes and reduced-motion rules for the landing page. Rendered once by LandingPage. */
const CSS = `
@keyframes mq-left { from { transform: translate3d(0,0,0) } to { transform: translate3d(-50%,0,0) } }
@keyframes mq-right { from { transform: translate3d(-50%,0,0) } to { transform: translate3d(0,0,0) } }
@keyframes tile-float { 0%,100% { transform: translate3d(0,0,0) } 50% { transform: translate3d(0,-12px,0) } }
.mq-track { animation: mq-left 70s linear infinite; }
.mq-track.mq-rev { animation-name: mq-right; animation-duration: 80s; }
.mq:hover .mq-track, .mq:focus-within .mq-track { animation-play-state: paused; }
.tile-float { animation: tile-float 7s ease-in-out infinite; }
@media (prefers-reduced-motion: reduce) {
  .mq { overflow-x: auto; }
  .mq-track, .tile-float { animation: none !important; }
}
`;
export function LandingStyles() {
  return <style>{CSS}</style>;
}

export function Reveal({ children, delay = 0, y = 24, className = '' }: { children: ReactNode; delay?: number; y?: number; className?: string }) {
  const ref = useRef(null);
  const inView = useInView(ref, { once: true, margin: '-80px' });
  const reduce = useReducedMotion();
  return (
    <motion.div
      ref={ref}
      initial={reduce ? false : { opacity: 0, y }}
      animate={inView ? { opacity: 1, y: 0 } : undefined}
      transition={{ duration: 0.8, ease: EASE, delay }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

export function PillLink({
  href, children, tone = 'light', external, className,
}: { href: string; children: ReactNode; tone?: 'light' | 'glass'; external?: boolean; className?: string }) {
  const cls = cn(
    'inline-flex min-h-[48px] items-center justify-center gap-2 whitespace-nowrap rounded-full px-6 text-[15px] font-medium transition-[transform,background-color] duration-150 active:scale-[0.97]',
    tone === 'light' ? 'bg-foreground text-background hover:bg-white' : 'glass text-foreground hover:bg-white/[0.14]',
    className,
  );
  if (external) {
    return <a href={href} target="_blank" rel="noopener noreferrer" className={cls}>{children}</a>;
  }
  return <Link href={href} className={cls}>{children}</Link>;
}

export function SectionHeading({ title, soft, children, className }: { title: string; soft?: string; children?: ReactNode; className?: string }) {
  return (
    <div className={cn('text-center', className)}>
      <h2 className="mx-auto max-w-[20ch] text-[clamp(2.1rem,4.6vw,3.6rem)] font-light leading-[1.05] tracking-[-0.035em] [text-wrap:balance]">
        {title}
        {soft ? <> <span className="text-foreground/50">{soft}</span></> : null}
      </h2>
      {children ? <p className="mx-auto mt-5 max-w-[56ch] text-[16px] leading-relaxed text-text-muted">{children}</p> : null}
    </div>
  );
}

/** CSS phone frame (no device imagery) around a real screenshot. */
export function DeviceFrame({
  shot, className, priority = false, crop = false, anchor = 'top',
}: { shot: Screen; className?: string; priority?: boolean; crop?: boolean; anchor?: 'top' | 'bottom' }) {
  return (
    <div
      className={cn(
        'relative rounded-[1.9rem] border border-white/[0.16] bg-[#0b0c0e] p-[5px] shadow-[0_30px_80px_-20px_rgba(0,0,0,0.8),inset_0_1px_0_rgba(255,255,255,0.22)] sm:rounded-[2.5rem] sm:p-[7px]',
        className,
      )}
    >
      <div className={cn('overflow-hidden rounded-[1.5rem] sm:rounded-[2.05rem]', crop && 'aspect-[4/5]')}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={shot.src}
          alt={shot.alt}
          width={shot.w}
          height={shot.h}
          loading={priority ? 'eager' : 'lazy'}
          decoding="async"
          className={cn('block w-full', crop ? `h-full object-cover ${anchor === 'bottom' ? 'object-bottom' : 'object-top'}` : 'h-auto')}
        />
      </div>
    </div>
  );
}

/** A cropped detail on a glass card. */
export function GlassShot({ shot, className }: { shot: Screen; className?: string }) {
  return (
    <div className={cn('glass overflow-hidden rounded-[1.6rem] p-2', className)}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={shot.src} alt={shot.alt} width={shot.w} height={shot.h} loading="lazy" decoding="async" className="block h-auto w-full rounded-[1.2rem]" />
    </div>
  );
}
