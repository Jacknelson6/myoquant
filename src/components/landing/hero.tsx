'use client';

import { motion, useReducedMotion } from 'framer-motion';
import { Star } from 'lucide-react';
import { DeviceFrame, EASE, GlassLink, REPO_URL, SCREENS, StartFree } from './primitives';

/* ───────────────────────── hero ───────────────────────── */

const PROOF = ['Built on Renaissance Periodization research', 'Open source, MIT', 'Works offline', 'Connects to Claude and ChatGPT'];

export function Hero() {
  const reduce = useReducedMotion();
  const rise = (d: number) => ({
    initial: reduce ? false : { opacity: 0, y: 22, filter: 'blur(6px)' },
    animate: { opacity: 1, y: 0, filter: 'blur(0px)' },
    transition: { duration: 0.9, ease: EASE, delay: d },
  });
  return (
    <header className="relative px-5 pt-32 sm:pt-40">
      <div className="relative mx-auto flex max-w-4xl flex-col items-center text-center">
        <motion.h1
          {...rise(0.2)}
          className="text-[clamp(2.9rem,9vw,6rem)] font-normal leading-[0.98] tracking-[-0.04em] [text-wrap:balance]"
        >
          <span className="block">The muscle‑building app</span>
          <span className="block text-foreground/45">that plans every set.</span>
        </motion.h1>
        <motion.p {...rise(0.32)} className="mt-7 hidden max-w-[50ch] text-lg leading-relaxed text-foreground/75 md:block">
          It sets your weights and reps, tracks how you recover and adjusts next week for you. Free and open source.
        </motion.p>
        <motion.div {...rise(0.44)} className="mt-9 flex flex-wrap items-center justify-center gap-3">
          <StartFree />
          <GlassLink href={REPO_URL} className="hidden sm:inline-flex">
            <Star size={17} aria-hidden="true" />
            Star on GitHub
          </GlassLink>
        </motion.div>
        <motion.p {...rise(0.52)} className="mt-4 text-sm text-text-muted">
          Free, all of it. No card.
        </motion.p>
        <motion.ul {...rise(0.6)} className="mt-10 hidden flex-wrap items-center justify-center gap-x-2 gap-y-2 sm:flex" aria-label="Why Myoquant">
          {PROOF.map((p, i) => (
            <li key={p} className="flex items-center gap-2 text-sm text-foreground/60">
              {i > 0 ? <span className="h-1 w-1 rounded-full bg-white/25" aria-hidden="true" /> : null}
              {p}
            </li>
          ))}
        </motion.ul>
      </div>

      <DeviceRow />
    </header>
  );
}

/** Phones: one large workout screen. Wider: three screens, overlapping, centre one larger, on a breathing ember glow. */
function DeviceRow() {
  const reduce = useReducedMotion();
  return (
    <motion.div
      initial={reduce ? false : { opacity: 0, y: 60 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 1.2, ease: EASE, delay: 0.65 }}
      className="relative mx-auto mt-14 max-w-5xl sm:mt-16"
    >
      <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-[6%] flex justify-center">
        <span
          className="ember-breathe block h-[420px] w-[min(820px,110vw)] rounded-full blur-[80px]"
          style={{ background: 'radial-gradient(closest-side, rgba(255,106,31,0.42), rgba(194,65,12,0.16) 55%, transparent 80%)' }}
        />
      </div>
      <div className="relative flex max-h-[540px] items-start justify-center overflow-hidden [mask-image:linear-gradient(180deg,black_62%,transparent_100%)] sm:max-h-[740px]">
        <DeviceFrame shot={SCREENS.home} priority className="z-0 mt-16 -mr-10 hidden w-[30%] max-w-[250px] -rotate-[4deg] sm:block lg:-mr-14" />
        <DeviceFrame shot={SCREENS.workout} priority className="z-10 w-[78vw] max-w-[340px] sm:w-[38%]" />
        <DeviceFrame shot={SCREENS.progress} priority className="z-0 mt-16 -ml-10 hidden w-[30%] max-w-[250px] rotate-[4deg] sm:block lg:-ml-14" />
      </div>
    </motion.div>
  );
}
