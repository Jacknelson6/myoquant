'use client';

import Link from 'next/link';
import { motion } from 'framer-motion';
import { BarChart3, Sparkles, Layers, MessageSquare, TrendingUp } from 'lucide-react';
import { MarketingNav, MarketingFooter } from '@/components/marketing-chrome';

const FEATURES = [
  {
    icon: BarChart3,
    title: 'Volume-landmark progression',
    body: 'Every muscle is tracked between the least work that still builds it and the most you can recover from. Weekly sets climb toward that ceiling, then you deload before fatigue catches up.',
  },
  {
    icon: Sparkles,
    title: 'Auto-generated training split',
    body: 'Set muscle priorities and available days; Myoquant distributes volume across the week, balancing frequency, recovery, and exercise selection. Compounds first, synergists grouped, isolations last.',
  },
  {
    icon: Layers,
    title: 'Priority-based programming',
    body: 'Sort muscles into Emphasize, Grow, Maintain, and Skip. Emphasized muscles earn higher frequency and volume ceilings; Maintain muscles hold at minimum effective dose, and Skip muscles get no sets. Every set is purposeful.',
  },
  {
    icon: MessageSquare,
    title: 'Recovery-based autoregulation',
    body: 'A quick pre-workout recovery check-in adapts each muscle’s session, and you log pump and joint feedback per exercise. Volume adjusts from your actual recovery, not a static template.',
  },
  {
    icon: TrendingUp,
    title: 'End-of-block reports',
    body: 'After each plan, review progressive-overload percentage per muscle, top exercises ranked by pump and progression, and updated volume-landmark estimates for your next block.',
  },
];

export default function FeaturesPage() {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <MarketingNav />
      <div className="mx-auto max-w-3xl px-6 pb-24 pt-32">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ type: 'spring', stiffness: 100, damping: 20 }}
          className="text-center"
        >
          <h1 className="text-4xl md:text-display-xl font-bold tracking-tighter mb-12 md:mb-4">Everything Myoquant can do</h1>
          <p className="hidden text-text-muted text-lg mb-16 max-w-xl mx-auto md:block">
            The volume-landmark framework and autoregulation, working together across plan, train,
            and progress.
          </p>
        </motion.div>

        <div className="space-y-4">
          {FEATURES.map((feature, i) => {
            const Icon = feature.icon;
            return (
              <motion.div
                key={feature.title}
                initial={{ opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ type: 'spring', stiffness: 90, damping: 20, delay: 0.1 + i * 0.06 }}
                className="flex gap-4 rounded-[16px] border border-border bg-surface p-6"
              >
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[16px] bg-accent-muted">
                  <Icon size={20} className="text-accent-text" aria-hidden="true" />
                </div>
                <div>
                  <h2 className="text-lg font-semibold tracking-tight">{feature.title}</h2>
                  <p className="mt-1.5 hidden text-sm leading-relaxed text-text-muted md:block">{feature.body}</p>
                </div>
              </motion.div>
            );
          })}
        </div>

        <div className="mt-12 flex flex-col items-center gap-3 sm:flex-row sm:justify-center">
          <Link
            href="/auth"
            className="inline-flex min-h-[44px] h-12 items-center justify-center rounded-[16px] btn-ember px-8 text-sm font-semibold active:scale-[0.97]"
          >
            Create free account
          </Link>
          <Link
            href="/"
            className="inline-flex min-h-[44px] h-12 items-center justify-center rounded-[16px] border border-border-strong px-8 text-sm font-semibold text-foreground transition hover:bg-surface-hover active:scale-[0.97]"
          >
            Back to home
          </Link>
        </div>
      </div>
      <MarketingFooter />
    </div>
  );
}
