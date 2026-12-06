import type { ReactNode } from "react";
import { MarketingFooter, MarketingNav } from "@/components/marketing-chrome";

/** Where privacy and deletion requests go. Confirm this inbox exists before /privacy goes live. */
export const CONTACT_EMAIL = "privacy@myoquant.com";
export const LEGAL_UPDATED = "December 6, 2026";

/** Plain reading layout for /privacy and /terms. */
export function LegalPage({ title, intro, children }: { title: string; intro: ReactNode; children: ReactNode }) {
  return (
    <div className="min-h-screen text-foreground">
      <MarketingNav />
      <main className="mx-auto max-w-2xl px-6 pb-24 pt-32">
        <h1 className="mb-3 text-4xl font-light tracking-[-0.03em]">{title}</h1>
        <p className="mb-2 text-sm text-text-muted">Last updated {LEGAL_UPDATED}</p>
        <div className="mb-10 text-[15px] leading-relaxed text-foreground/85">{intro}</div>
        <div className="space-y-10 text-[15px] leading-relaxed text-foreground/85 [&_h2]:mb-3 [&_h2]:text-xl [&_h2]:font-normal [&_h2]:text-foreground [&_li]:ml-5 [&_li]:list-disc [&_p+p]:mt-3 [&_ul]:mt-3 [&_ul]:space-y-1.5">
          {children}
        </div>
      </main>
      <MarketingFooter />
    </div>
  );
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h2>{title}</h2>
      {children}
    </section>
  );
}
