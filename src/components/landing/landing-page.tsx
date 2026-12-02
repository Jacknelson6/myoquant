'use client';

/**
 * myoquant.com homepage.
 *
 * Structure follows t3.codes (minimal header, huge centred headline with floating
 * tiles, product shots straight under it, a proof strip, a bring-your-own section,
 * feature splits, a fork section, a closing CTA). Look is the app's own: monochrome,
 * frosted glass over charcoal, light-weight type. Every screenshot is a real app screen.
 */

import { MarketingFooter } from '@/components/marketing-chrome';
import { BringYourAi } from './ai-section';
import { Features } from './features';
import { Close, MakeItYours } from './fork';
import { Guide } from './guide';
import { Hero, Nav } from './hero';
import { LandingStyles } from './primitives';
import { Proof } from './proof';

export function LandingPage() {
  return (
    <div className="overflow-x-hidden text-foreground selection:bg-white/20">
      <LandingStyles />
      <Nav />
      <main>
        <Hero />
        <Proof />
        <BringYourAi />
        <Features />
        <Guide />
        <MakeItYours />
        <Close />
      </main>
      <MarketingFooter />
    </div>
  );
}
