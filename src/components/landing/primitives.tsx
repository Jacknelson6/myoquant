'use client';

/** Shared building blocks for the landing page sections. */

import { useRef, type ReactNode } from 'react';
import Link from 'next/link';
import { motion, useInView, useReducedMotion } from 'framer-motion';
import { ArrowRight } from 'lucide-react';
import { cn } from '@/lib/utils';

export const REPO_URL = 'https://github.com/Jacknelson6/myoquant';
export const EASE = [0.16, 1, 0.3, 1] as const;

/** Real app screenshots (see scripts/capture-screens.mjs). Phone shots are 780x1688, crops vary. */
export const SCREENS = {
  home: { src: '/landing/screens/home.webp', w: 780, h: 1688, alt: 'Home on a training day with a 21 day streak, the level bar, this week and the next workout ready to start' },
  workout: { src: '/landing/screens/workout.webp', w: 780, h: 1688, alt: 'Live workout with three dumbbell row sets logged and the next set ready, each with its target weight and reps' },
  progress: { src: '/landing/screens/progress.webp', w: 780, h: 1688, alt: 'Progress screen where Ember celebrates a new best, above weekly stats and sets per muscle' },
  exercise: { src: '/landing/screens/exercise.webp', w: 780, h: 1688, alt: 'Barbell overhead press with Ember demonstrating the movement, a muscle map for shoulders and triceps, and form cues' },
  badges: { src: '/landing/screens/badges.webp', w: 780, h: 1688, alt: 'Badges page at level 4 with personal records and earned badges beside a locked one' },
  ai: { src: '/landing/screens/ai.webp', w: 780, h: 1688, alt: 'Settings with the Connect Claude or ChatGPT button and one connected Claude app' },
  cropBuilder: { src: '/landing/screens/crop-builder.webp', w: 780, h: 800, alt: 'Plan builder with muscles sorted into Emphasize, Grow, Train and Maintain' },
  cropCheckin: { src: '/landing/screens/crop-checkin.webp', w: 780, h: 1016, alt: 'Pre-workout soreness check-in with Fresh, Okay and Sore for back, chest, shoulders and biceps' },
  cropSet: { src: '/landing/screens/crop-set.webp', w: 780, h: 732, alt: 'Dumbbell row with a rep target and three logged sets, the fourth set ready' },
  cropStreak: { src: '/landing/screens/crop-streak.webp', w: 780, h: 1000, alt: 'Streak page with a 21 day streak, this week and the December calendar' },
  cropEmber: { src: '/landing/screens/crop-ember.webp', w: 780, h: 210, alt: 'Ember celebrating a new best on Bulgarian split squat' },
  cropCoach: { src: '/landing/screens/crop-coach.webp', w: 780, h: 320, alt: 'Ember on Home: 21 days in a row, a habit now, not a phase' },
} as const;

export type Screen = (typeof SCREENS)[keyof typeof SCREENS];

/**
 * Keyframes and reduced-motion rules for the landing page. Rendered once by LandingPage.
 * The solid ember CTA (.btn-priority) lives in globals.css so every marketing page shares it.
 */
const CSS = `
@keyframes ember-breathe { 0%,100% { opacity: .55; transform: scale(1) } 50% { opacity: .85; transform: scale(1.06) } }
.ember-breathe { animation: ember-breathe 6s ease-in-out infinite; }
@media (prefers-reduced-motion: reduce) {
  .ember-breathe { animation: none !important; }
}
`;
export function LandingStyles() {
  return <style>{CSS}</style>;
}

/** Fades content up once it enters the viewport. Content is laid out (and readable without JS) before it animates. */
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

/** The one primary action on the page: a solid ember button with an arrow. */
export function StartFree({ children = 'Start free', size = 'lg', className }: { children?: ReactNode; size?: 'sm' | 'lg'; className?: string }) {
  return (
    <Link
      href="/auth"
      className={cn(
        'btn-priority group inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-[16px] font-semibold',
        size === 'lg' ? 'min-h-[52px] px-6 text-md' : 'min-h-[44px] px-4 text-sm',
        className,
      )}
    >
      {children}
      <ArrowRight size={size === 'lg' ? 18 : 16} strokeWidth={2.25} aria-hidden="true" className="transition-transform duration-200 group-hover:translate-x-0.5" />
    </Link>
  );
}

/** A quiet secondary link button (glass), for GitHub and similar. */
export function GlassLink({ href, children, className }: { href: string; children: ReactNode; className?: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={cn('glass inline-flex min-h-[52px] items-center justify-center gap-2 whitespace-nowrap rounded-[16px] px-6 text-md font-medium text-foreground transition-colors hover:bg-white/[0.12]', className)}
    >
      {children}
    </a>
  );
}

/** Section heading: one large line, an optional soft tail, and a body line that only shows from tablet up. */
export function SectionHeading({ title, soft, children, align = 'center', className }: {
  title: string; soft?: string; children?: ReactNode; align?: 'center' | 'left'; className?: string;
}) {
  return (
    <div className={cn(align === 'center' && 'text-center', className)}>
      <h2 className={cn('max-w-[22ch] text-[clamp(2rem,4.4vw,3.5rem)] font-normal leading-[1.04] tracking-[-0.035em] [text-wrap:balance]', align === 'center' && 'mx-auto')}>
        {title}
        {soft ? <> <span className="text-foreground/45">{soft}</span></> : null}
      </h2>
      {children ? (
        <p className={cn('mt-5 hidden max-w-[52ch] text-md leading-relaxed text-text-muted md:block', align === 'center' && 'mx-auto')}>{children}</p>
      ) : null}
    </div>
  );
}

/** CSS phone frame (no device imagery) around a real screenshot. */
export function DeviceFrame({ shot, className, priority = false, maxH }: { shot: Screen; className?: string; priority?: boolean; maxH?: number }) {
  return (
    <div
      className={cn(
        'relative rounded-[1.9rem] border border-white/[0.16] bg-[#0b0c0e] p-[5px] shadow-[0_30px_80px_-20px_rgba(0,0,0,0.85),inset_0_1px_0_rgba(255,255,255,0.22)] sm:rounded-[2.5rem] sm:p-[7px]',
        className,
      )}
    >
      <div
        className={cn('overflow-hidden rounded-[1.5rem] sm:rounded-[2.05rem]', maxH && '[mask-image:linear-gradient(180deg,black_82%,transparent)]')}
        style={maxH ? { maxHeight: maxH } : undefined}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={shot.src}
          alt={shot.alt}
          width={shot.w}
          height={shot.h}
          loading={priority ? 'eager' : 'lazy'}
          decoding="async"
          fetchPriority={priority ? 'high' : undefined}
          className="block h-auto w-full"
        />
      </div>
    </div>
  );
}


/** A real screenshot crop on the app's card surface. Tall crops are capped and fade out at the bottom. */
export function Shot({ shot, className, maxH }: { shot: Screen; className?: string; maxH?: number }) {
  return (
    <div className={cn('card overflow-hidden p-1.5', className)}>
      <div
        className={cn('overflow-hidden rounded-[16px]', maxH && '[mask-image:linear-gradient(180deg,black_80%,transparent)]')}
        style={maxH ? { maxHeight: maxH } : undefined}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={shot.src} alt={shot.alt} width={shot.w} height={shot.h} loading="lazy" decoding="async" className="block h-auto w-full" />
      </div>
    </div>
  );
}
