'use client';

import { Check } from 'lucide-react';
import { Reveal, SectionHeading } from './primitives';

// Official marks (Claude and MCP from Simple Icons, OpenAI from LobeHub), shown to say which apps connect.
const CLIENTS: { logo: string; name: string; line: string }[] = [
  { logo: '/landing/logos/claude.svg', name: 'Claude', line: 'Add connector: myoquant.com/mcp' },
  { logo: '/landing/logos/openai.svg', name: 'ChatGPT', line: 'Add connector: myoquant.com/mcp' },
  { logo: '/landing/logos/modelcontextprotocol.svg', name: 'Any MCP client', line: 'myoquant.com/mcp' },
];

// What a connected AI can actually change (matches docs/MCP.md write scopes).
const ACTIONS = [
  'Build your next mesocycle',
  'Swap an exercise or change next week\'s sets',
  'Start a workout and log your sets',
  'Update your settings and exercise library',
];

// Claims match docs/MCP.md: scoped OAuth grants, preview then apply, undo only while nothing newer is saved.
const POINTS = [
  { title: 'Your data stays yours', body: 'You choose what each app can do, and you can revoke it any time.' },
  { title: 'Every change is previewed', body: 'You see the exact change before anything is applied.' },
  { title: 'Undo what it changed', body: 'Reverse an applied change, as long as nothing newer has been saved.' },
];

export function BringYourAi() {
  return (
    <section className="mx-auto max-w-5xl px-6 py-[clamp(4rem,10vh,7rem)]">
      <Reveal>
        <SectionHeading title="Bring your own" soft="AI.">
          Connect Claude or ChatGPT and it does more than answer questions: it can make real changes in the app for you. You see every change before it is applied. No API keys. You sign in and choose what it can do.
        </SectionHeading>
      </Reveal>
      <Reveal delay={0.1} className="mt-12 grid gap-4 md:grid-cols-3">
        {CLIENTS.map(({ logo, name, line }) => (
          <div key={name} className="glass flex flex-col gap-4 rounded-3xl p-6">
            <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white/[0.08]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={logo} alt="" aria-hidden="true" width={24} height={24} className="h-6 w-6" />
            </span>
            <div>
              <h3 className="text-[19px] font-medium tracking-tight">{name}</h3>
              <p className="mt-1.5 break-words font-mono text-[13px] leading-snug text-text-muted">{line}</p>
            </div>
          </div>
        ))}
      </Reveal>
      <Reveal delay={0.12}>
        <div className="card mx-auto mt-8 max-w-4xl p-6 sm:p-7">
          <p className="text-[17px] font-medium">Ask it to make changes, like:</p>
          <ul className="mt-4 grid gap-x-8 gap-y-3 sm:grid-cols-2">
            {ACTIONS.map((a) => (
              <li key={a} className="flex items-start gap-3 text-[15px] text-foreground/85">
                <Check size={17} className="mt-0.5 shrink-0 text-foreground/80" aria-hidden="true" />
                {a}
              </li>
            ))}
          </ul>
        </div>
      </Reveal>
      <Reveal delay={0.15}>
        <ul className="mx-auto mt-12 grid max-w-4xl gap-x-10 gap-y-6 md:grid-cols-3">
          {POINTS.map((p) => (
            <li key={p.title} className="flex gap-3">
              <Check size={18} className="mt-0.5 shrink-0 text-foreground/80" aria-hidden="true" />
              <div>
                <p className="text-[16px] font-medium">{p.title}</p>
                <p className="mt-1 text-[14px] leading-relaxed text-text-muted">{p.body}</p>
              </div>
            </li>
          ))}
        </ul>
      </Reveal>
    </section>
  );
}
