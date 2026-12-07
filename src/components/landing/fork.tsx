'use client';

import { Star } from 'lucide-react';
import { MyoquantMark } from '@/components/brand';
import { GlassLink, REPO_URL, Reveal, SectionHeading, StartFree } from './primitives';

// Steps match README.md and package.json (npm install, npm run dev, Supabase URL and anon key in .env.local).
const LINES: { cmd: string; note?: string }[] = [
  { cmd: `git clone ${REPO_URL}` },
  { cmd: 'cd myoquant && npm install' },
  { cmd: 'cp .env.example .env.local', note: '# Supabase URL + anon key' },
  { cmd: 'npm run dev' },
];

export function MakeItYours() {
  return (
    <section className="mx-auto max-w-6xl px-5 py-[clamp(4.5rem,11vh,8rem)] sm:px-8">
      <div className="grid grid-cols-[minmax(0,1fr)] items-center gap-12 lg:grid-cols-[1fr_1.1fr] lg:gap-20">
        <Reveal>
          <SectionHeading align="left" title="Open source." soft="Make it yours.">
            Every training rule is in the code. Read it, change it, or run your own copy. MIT licensed.
          </SectionHeading>
          <div className="mt-8">
            <GlassLink href={REPO_URL}>
              <Star size={17} aria-hidden="true" />
              Star on GitHub
            </GlassLink>
          </div>
        </Reveal>
        <Reveal delay={0.1}>
          <div className="card overflow-hidden">
            <div className="flex items-center gap-1.5 border-b border-white/10 px-5 py-3.5" aria-hidden="true">
              <span className="h-2.5 w-2.5 rounded-full bg-white/25" />
              <span className="h-2.5 w-2.5 rounded-full bg-white/15" />
              <span className="h-2.5 w-2.5 rounded-full bg-white/10" />
            </div>
            <pre className="overflow-x-auto p-5 font-mono text-sm leading-[1.9] sm:p-6" tabIndex={0} aria-label="Setup commands">
              <code>
                {LINES.map((l) => (
                  <span key={l.cmd} className="block whitespace-pre">
                    <span className="select-none text-ember/70">$ </span>
                    {l.cmd}
                    {l.note ? <span className="text-foreground/40">{'   '}{l.note}</span> : null}
                  </span>
                ))}
              </code>
            </pre>
          </div>
        </Reveal>
      </div>
    </section>
  );
}

/** Closing call to action: the one place the page is drenched in ember heat. */
export function Close() {
  return (
    <section className="px-3 pb-[clamp(3rem,8vh,5rem)] pt-[clamp(2rem,6vh,4rem)] sm:px-5">
      <Reveal>
        <div className="relative mx-auto max-w-6xl overflow-hidden rounded-[24px] border border-ember/25 px-6 py-[clamp(4rem,12vh,7.5rem)] text-center">
          <div aria-hidden="true" className="absolute inset-0"
            style={{ background: 'radial-gradient(120% 90% at 50% 115%, rgba(255,106,31,0.55) 0%, rgba(194,65,12,0.28) 38%, rgba(14,15,17,0) 72%), #121315' }} />
          <div className="relative flex flex-col items-center">
            <MyoquantMark size={34} />
            <h2 className="mt-7 max-w-[16ch] text-[clamp(2.3rem,5.6vw,4.5rem)] font-normal leading-[1.02] tracking-[-0.04em] [text-wrap:balance]">
              Your training deserves better than a spreadsheet.
            </h2>
            <StartFree className="mt-10" />
            <p className="mt-4 text-sm text-foreground/70">Free, all of it. No card.</p>
          </div>
        </div>
      </Reveal>
    </section>
  );
}
