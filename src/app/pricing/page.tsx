'use client';

import Link from 'next/link';
import { motion } from 'framer-motion';
import { Check } from 'lucide-react';
import { MarketingNav, MarketingFooter } from '@/components/marketing-chrome';

export default function PricingPage() {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <MarketingNav />
      <div className="mx-auto max-w-4xl px-6 pb-24 pt-32 text-center">
        <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ type: 'spring', stiffness: 100, damping: 20 }}>
          <h1 className="text-4xl md:text-6xl font-light tracking-[-0.03em] mb-4">Simple, transparent pricing</h1>
          <p className="text-text-muted text-lg mb-16">Start free with one active mesocycle. Upgrade for unlimited training blocks.</p>
        </motion.div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 max-w-2xl mx-auto">
          {/* Free tier */}
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.1, type: 'spring', stiffness: 100, damping: 20 }}
            className="rounded-2xl border border-border bg-surface p-8 text-left"
          >
            <h2 className="text-lg font-normal mb-1">Free</h2>
            <p className="text-3xl font-light mb-1">$0</p>
            <p className="text-sm text-text-muted mb-6">Free forever, one active mesocycle</p>
            <ul className="space-y-3 mb-8">
              {['1 active mesocycle', 'Full exercise library', 'Volume progression', 'Post-set feedback'].map((f) => (
                <li key={f} className="flex items-center gap-2 text-sm text-foreground">
                  <Check size={14} className="text-accent-text shrink-0" aria-hidden="true" />
                  {f}
                </li>
              ))}
            </ul>
            <Link
              href="/auth"
              className="flex min-h-[44px] w-full items-center justify-center rounded-full bg-foreground px-4 text-center text-sm font-medium text-background transition hover:bg-white"
            >
              Get started free
            </Link>
          </motion.div>

          {/* Pro tier */}
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.2, type: 'spring', stiffness: 100, damping: 20 }}
            className="rounded-2xl border border-accent/40 bg-surface p-8 text-left relative overflow-hidden"
          >
            <h2 className="text-lg font-normal mb-1">Pro</h2>
            <p className="text-3xl font-light mb-1">$5<span className="text-lg font-normal text-text-muted">/mo</span></p>
            <p className="text-sm text-text-muted mb-6">Billed monthly</p>
            <ul className="space-y-3 mb-8">
              {['Unlimited mesocycles', 'Full exercise library', 'Volume progression', 'Post-set feedback', 'Mesocycle reports', 'Priority support', 'Cloud sync across devices'].map((f) => (
                <li key={f} className="flex items-center gap-2 text-sm text-foreground">
                  <Check size={14} className="text-accent-text shrink-0" aria-hidden="true" />
                  {f}
                </li>
              ))}
            </ul>
            <Link
              href="/auth"
              className="flex min-h-[44px] w-full items-center justify-center rounded-full bg-accent px-4 text-center text-sm font-medium text-background transition hover:bg-white"
            >
              Start Pro
            </Link>
          </motion.div>
        </div>

        <p className="mt-12 text-sm text-text-muted">Cancel anytime. No long-term commitment.</p>
      </div>
      <MarketingFooter />
    </div>
  );
}
