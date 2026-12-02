'use client';

import { Check } from 'lucide-react';
import { PillLink, REPO_URL, Reveal } from './primitives';

// Steps match README.md and package.json (npm install, npm run dev, Supabase URL and anon key in .env.local).
const LINES: { cmd: string; note?: string }[] = [
  { cmd: `git clone ${REPO_URL}` },
  { cmd: 'cd myoquant && npm install' },
  { cmd: 'cp .env.example .env.local', note: '# add your Supabase URL + anon key' },
  { cmd: 'npm run dev' },
];

export function MakeItYours() {
  return (
    <section className="mx-auto max-w-6xl px-6 py-[clamp(4rem,10vh,7rem)] sm:px-10">
      <div className="grid grid-cols-[minmax(0,1fr)] items-center gap-12 lg:grid-cols-[1fr_1.1fr] lg:gap-16">
        <Reveal>
          <h2 className="text-[clamp(2.1rem,4.4vw,3.4rem)] font-light leading-[1.05] tracking-[-0.035em] [text-wrap:balance]">
            Make it <span className="text-foreground/50">yours.</span>
          </h2>
          <p className="mt-5 max-w-[44ch] text-[16px] leading-relaxed text-text-muted">
            Myoquant is open source. Fork it, change it, run it on your own server.
          </p>
          <ul className="mt-7 space-y-3.5">
            {['Change the UI', 'Adjust the training rules', 'Self-host it'].map((b) => (
              <li key={b} className="flex gap-3 text-[15px]">
                <Check size={18} className="mt-0.5 shrink-0 text-foreground/80" aria-hidden="true" />
                {b}
              </li>
            ))}
          </ul>
          <div className="mt-9 flex flex-wrap items-center gap-3">
            <PillLink href={REPO_URL} external>Fork on GitHub</PillLink>
            <PillLink href={REPO_URL} external tone="glass">Browse source</PillLink>
            <span className="px-2 text-[13px] text-text-muted">MIT licensed</span>
          </div>
        </Reveal>
        <Reveal delay={0.12}>
          <div className="glass overflow-hidden rounded-3xl">
            <div className="flex items-center gap-1.5 border-b border-white/10 px-5 py-3.5" aria-hidden="true">
              <span className="h-2.5 w-2.5 rounded-full bg-white/25" />
              <span className="h-2.5 w-2.5 rounded-full bg-white/15" />
              <span className="h-2.5 w-2.5 rounded-full bg-white/10" />
            </div>
            <pre className="overflow-x-auto p-5 font-mono text-[13px] leading-[1.9] sm:p-6 sm:text-[14px]" tabIndex={0} aria-label="Setup commands">
              <code>
                {LINES.map((l) => (
                  <span key={l.cmd} className="block whitespace-pre">
                    <span className="select-none text-foreground/40">$ </span>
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

export function Close() {
  return (
    <section className="px-6 pb-[clamp(5rem,12vh,8rem)] pt-[clamp(3rem,8vh,5rem)] text-center">
      <Reveal>
        <h2 className="mx-auto max-w-[18ch] text-[clamp(2.2rem,5.2vw,4rem)] font-light leading-[1.05] tracking-[-0.035em] [text-wrap:balance]">
          Your training deserves better than a spreadsheet.
        </h2>
        <PillLink href="/auth" className="mt-9">Start training free</PillLink>
      </Reveal>
    </section>
  );
}
