'use client';

import Link from 'next/link';
import { motion, useReducedMotion } from 'framer-motion';
import { Check } from 'lucide-react';
import { MarketingNav, MarketingFooter } from '@/components/marketing-chrome';

// One plan, and it is free. Only list what the app actually does today.
const INCLUDED = [
  'Unlimited mesocycles',
  'A target for every set, with the reason why',
  'Weekly sets that adapt to how you recover',
  'Full exercise library',
  'Works offline, syncs across your devices',
  'Connect Claude or ChatGPT',
  'Open source',
];

export default function PricingPage() {
  const reduce = useReducedMotion();
  const rise = (delay: number) => ({
    initial: reduce ? false : { opacity: 0, y: 20 },
    animate: { opacity: 1, y: 0 },
    transition: { delay, type: 'spring' as const, stiffness: 100, damping: 20 },
  });

  return (
    <div className="min-h-screen text-foreground">
      <MarketingNav />
      <main className="mx-auto max-w-4xl px-6 pb-24 pt-32 text-center">
        <motion.div {...rise(0)}>
          <h1 className="mb-4 text-4xl font-light tracking-[-0.03em] md:text-6xl">Free. All of it.</h1>
          <p className="mx-auto mb-14 max-w-[46ch] text-lg text-text-muted">
            There is one plan, and it costs nothing. Every feature, no limits, no card.
          </p>
        </motion.div>

        <motion.div {...rise(0.1)} className="card mx-auto max-w-md p-8 text-left">
          <p className="text-[17px]">Myoquant</p>
          <p className="mt-2 flex items-baseline gap-2">
            <span className="num-display text-[52px]">$0</span>
            <span className="text-text-muted">forever</span>
          </p>
          <ul className="mb-8 mt-6 space-y-3">
            {INCLUDED.map((f) => (
              <li key={f} className="flex items-start gap-2.5 text-[15px] text-foreground/90">
                <Check size={16} className="mt-0.5 shrink-0 text-foreground/80" aria-hidden="true" />
                {f}
              </li>
            ))}
          </ul>
          <Link
            href="/auth"
            className="flex min-h-[48px] w-full items-center justify-center rounded-full bg-foreground px-4 text-[15px] font-medium text-background transition hover:bg-white active:scale-[0.98]"
          >
            Start training free
          </Link>
        </motion.div>

        <p className="mt-10 text-sm text-text-muted">No credit card. No trial. Nothing to cancel.</p>
      </main>
      <MarketingFooter />
    </div>
  );
}
