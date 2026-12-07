'use client';

/**
 * myoquant.com homepage.
 *
 * Structure follows SideShift's landing (one clear promise and action, proof strip, a row of real product, a numbered
 * how-it-works where each step shows the product doing it, then a closing CTA).
 * The look is the app's own: charcoal surfaces, Geist, and ember as the one accent. Every image is a real app screenshot
 * (scripts/capture-screens.mjs); nothing is drawn or mocked.
 */

import { MarketingFooter, MarketingNav } from '@/components/marketing-chrome';
import { BringYourAi } from './ai-section';
import { MeetEmber } from './ember';
import { Close, MakeItYours } from './fork';
import { Hero } from './hero';
import { LandingStyles } from './primitives';
import { Steps } from './steps';

export function LandingPage({ exerciseCount }: { exerciseCount: number }) {
  return (
    <div className="overflow-x-hidden text-foreground selection:bg-ember/30">
      <LandingStyles />
      <MarketingNav />
      <main>
        <Hero />
        <Steps exerciseCount={exerciseCount} />
        <MeetEmber />
        <BringYourAi />
        <MakeItYours />
        <Close />
      </main>
      <MarketingFooter />
    </div>
  );
}
