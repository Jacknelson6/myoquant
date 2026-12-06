'use client';

import Link from 'next/link';
import { MarketingMenu } from '@/components/marketing-menu';
import { motion, useReducedMotion } from 'framer-motion';
import { ArrowUpRight, CalendarRange, Dumbbell, HeartPulse, LineChart, Sparkles, Star, Timer, type LucideIcon } from 'lucide-react';
import { MyoquantMark } from '@/components/brand';
import { cn } from '@/lib/utils';
import { DeviceFrame, EASE, PillLink, REPO_URL, SCREENS } from './primitives';

/* ───────────────────────── nav ───────────────────────── */

export function Nav() {
  const reduce = useReducedMotion();
  const link =
    'hidden min-h-[44px] min-w-[44px] items-center justify-center whitespace-nowrap rounded-full px-3.5 text-sm text-foreground/70 transition hover:text-foreground md:inline-flex';
  return (
    <motion.nav
      aria-label="Main"
      initial={reduce ? false : { opacity: 0, y: -12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.7, ease: EASE, delay: 0.1 }}
      className="glass fixed inset-x-3 top-3 z-[var(--z-nav)] mx-auto flex max-w-3xl items-center justify-between rounded-full px-2 py-1.5"
    >
      <Link href="/" className="inline-flex min-h-[44px] items-center gap-2 px-3 text-md tracking-tight" aria-label="Myoquant home">
        <MyoquantMark size={18} />
        <span className="font-medium">myoquant</span>
      </Link>
      <div className="flex items-center gap-0.5">
        <Link href="#how" className={link}>How it works</Link>
        <Link href="/pricing" className={link}>Pricing</Link>
        <a
          href={REPO_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="hidden min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-3 text-sm text-foreground/70 transition hover:text-foreground md:inline-flex"
          aria-label="Myoquant on GitHub"
        >
          <Star size={15} aria-hidden="true" />
          <span className="hidden sm:inline">GitHub</span>
        </a>
        <MarketingMenu />
        <Link
          href="/auth"
          className="ml-1 inline-flex min-h-[44px] min-w-[44px] items-center justify-center whitespace-nowrap rounded-[16px] btn-ember px-4 text-sm font-medium active:scale-[0.97]"
        >
          Start free
        </Link>
      </div>
    </motion.nav>
  );
}

/* ───────────────────────── hero ───────────────────────── */

type Tile = { icon: LucideIcon; label: string; pos: string; delay: string };
const TILES: Tile[] = [
  { icon: Dumbbell, label: 'Lifting', pos: 'left-[5%] top-[10%]', delay: '0s' },
  { icon: Timer, label: 'Rest timer', pos: 'right-[6%] top-[6%]', delay: '-2s' },
  { icon: LineChart, label: 'Progress', pos: 'left-[14%] bottom-[12%]', delay: '-4s' },
  { icon: CalendarRange, label: 'Training plan', pos: 'right-[15%] bottom-[10%]', delay: '-1s' },
  { icon: Sparkles, label: 'Coach', pos: 'left-[6%] top-[50%]', delay: '-5s' },
  { icon: HeartPulse, label: 'Recovery', pos: 'right-[5%] top-[46%]', delay: '-3s' },
];

function GlassTile({ icon: Icon, label, className, delay }: { icon: LucideIcon; label: string; className?: string; delay?: string }) {
  return (
    <span
      aria-hidden="true"
      title={label}
      style={{ animationDelay: delay }}
      className={cn('tile-float glass flex h-14 w-14 items-center justify-center rounded-[1.1rem] text-foreground/85 sm:h-16 sm:w-16 sm:rounded-[1.3rem]', className)}
    >
      <Icon size={24} strokeWidth={1.5} />
    </span>
  );
}

export function Hero() {
  const reduce = useReducedMotion();
  const rise = (d: number) => ({
    initial: reduce ? false : { opacity: 0, y: 22 },
    animate: { opacity: 1, y: 0 },
    transition: { duration: 0.9, ease: EASE, delay: d },
  });
  return (
    <header className="relative px-4 pt-28 sm:pt-36">
      <div className="relative mx-auto max-w-6xl">
        {/* floating tiles, wide screens */}
        <div className="pointer-events-none absolute inset-0 hidden md:block" aria-hidden="true">
          {TILES.map((t) => (
            <GlassTile key={t.label} icon={t.icon} label={t.label} delay={t.delay} className={cn('absolute', t.pos)} />
          ))}
        </div>

        <div className="relative mx-auto flex max-w-4xl flex-col items-center text-center">
          <motion.h1
            {...rise(0.25)}
            className="text-[clamp(3rem,10.5vw,7.75rem)] font-medium leading-[0.95] tracking-[-0.05em]"
          >
            <span className="block">The open-source</span>
            <span className="block">hypertrophy</span>
            <span className="block text-foreground/55">coach.</span>
          </motion.h1>
          <motion.p {...rise(0.4)} className="mt-7 max-w-[46ch] text-md leading-relaxed text-foreground/75 sm:text-lg">
            Every set planned. Every week adjusted to how you recover.
          </motion.p>
          <motion.div {...rise(0.52)} className="mt-9 flex flex-col items-center">
            <PillLink href="/auth">Start training free</PillLink>
          </motion.div>
          <motion.div {...rise(0.62)} className="mt-4">
            <a
              href={REPO_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[44px] items-center gap-1.5 text-base text-foreground/75 transition hover:text-foreground"
            >
              Steal our code (legally) <ArrowUpRight size={16} aria-hidden="true" />
            </a>
          </motion.div>
        </div>
      </div>

      <DeviceRow />
    </header>
  );
}

/** Phones: one large workout screen. Wider: three screens, overlapping, centre one larger. Fades out into the page at the bottom. */
function DeviceRow() {
  const reduce = useReducedMotion();
  return (
    <motion.div
      initial={reduce ? false : { opacity: 0, y: 50 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 1.1, ease: EASE, delay: 0.7 }}
      className="relative mx-auto mt-14 max-w-5xl sm:mt-20"
    >
      <div
        aria-hidden="true"
        className="absolute inset-x-[10%] top-[10%] h-[60%] rounded-full bg-white/[0.07] blur-[90px]"
      />
      <div
        className="relative flex max-h-[520px] items-start justify-center overflow-hidden [mask-image:linear-gradient(180deg,black_60%,transparent_100%)] sm:max-h-[720px]"
      >
        <DeviceFrame shot={SCREENS.home} priority className="z-0 mt-14 -mr-8 hidden w-[30%] max-w-[250px] sm:block lg:-mr-12" />
        <DeviceFrame shot={SCREENS.workout} priority className="z-10 w-[78vw] max-w-[340px] sm:w-[38%]" />
        <DeviceFrame shot={SCREENS.progress} priority className="z-0 mt-14 -ml-8 hidden w-[30%] max-w-[250px] sm:block lg:-ml-12" />
      </div>
    </motion.div>
  );
}
