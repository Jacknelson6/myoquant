'use client';

/**
 * Shared chrome for the standalone marketing pages (pricing, features) so they
 * match the homepage: a glass pill nav and a quiet footer, both with the GitHub link.
 */

import Link from 'next/link';
import { Star } from 'lucide-react';
import { MyoquantMark } from '@/components/brand';
import { MarketingMenu } from '@/components/marketing-menu';

const REPO_URL = 'https://github.com/Jacknelson6/myoquant';
// No display class here: callers set it, so `hidden md:inline-flex` is not overridden by a base inline-flex.
const LINK =
  'min-h-[44px] min-w-[44px] items-center justify-center whitespace-nowrap rounded-full px-3.5 text-sm text-foreground/70 transition hover:text-foreground';

export function MarketingNav() {
  return (
    <nav
      aria-label="Main"
      className="glass fixed inset-x-3 top-3 z-[var(--z-nav)] mx-auto flex max-w-3xl items-center justify-between rounded-full px-2 py-1.5"
    >
      <Link href="/" className="inline-flex min-h-[44px] items-center gap-2 px-3 text-md tracking-tight" aria-label="Myoquant home">
        <MyoquantMark size={18} />
        <span className="font-medium">myoquant</span>
      </Link>
      <div className="flex items-center gap-0.5">
        <Link href="/#how" className={`${LINK} hidden md:inline-flex`}>How it works</Link>
        <Link href="/pricing" className={`${LINK} hidden md:inline-flex`}>Pricing</Link>
        <a href={REPO_URL} target="_blank" rel="noopener noreferrer" className={`${LINK} hidden gap-1.5 px-3 md:inline-flex`} aria-label="Myoquant on GitHub">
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
    </nav>
  );
}

export function MarketingFooter() {
  return (
    <footer className="border-t border-border">
      <div className="mx-auto flex max-w-6xl flex-col gap-6 px-5 py-10 sm:flex-row sm:items-center sm:justify-between sm:px-8">
        <div className="flex items-center gap-2.5">
          <MyoquantMark size={20} />
          <span className="text-sm tracking-tight">
            <span className="font-medium">myoquant</span>
          </span>
          <span className="ml-2 text-xs text-text-muted">Your personal hypertrophy coach.</span>
        </div>
        <nav aria-label="Footer" className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
          <Link href="/features" className="inline-flex min-h-[44px] min-w-[44px] items-center text-text-muted transition hover:text-foreground">
            Features
          </Link>
          <Link href="/pricing" className="inline-flex min-h-[44px] min-w-[44px] items-center text-text-muted transition hover:text-foreground">
            Pricing
          </Link>
          <Link href="/privacy" className="inline-flex min-h-[44px] min-w-[44px] items-center text-text-muted transition hover:text-foreground">
            Privacy
          </Link>
          <Link href="/terms" className="inline-flex min-h-[44px] min-w-[44px] items-center text-text-muted transition hover:text-foreground">
            Terms
          </Link>
          <a href={REPO_URL} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-[44px] min-w-[44px] items-center text-text-muted transition hover:text-foreground">
            GitHub
          </a>
          <Link href="/auth" className="inline-flex min-h-[44px] min-w-[44px] items-center text-text-muted transition hover:text-foreground">
            Sign in
          </Link>
        </nav>
      </div>
    </footer>
  );
}
