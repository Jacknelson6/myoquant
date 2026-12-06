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
  'Build your next plan',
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
          Connect Claude or ChatGPT and it can edit your training for you. You approve every change.
        </SectionHeading>
      </Reveal>
      <Reveal delay={0.1} className="mt-12 hidden gap-4 md:grid md:grid-cols-3">
        {CLIENTS.map(({ logo, name, line }) => (
          <div key={name} className="glass flex flex-col gap-4 rounded-[24px] p-6">
            <span className="flex h-12 w-12 items-center justify-center rounded-[16px] bg-white/[0.08]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={logo} alt="" aria-hidden="true" width={24} height={24} className="h-6 w-6" />
            </span>
            <div>
              <h3 className="text-lg font-medium tracking-tight">{name}</h3>
              <p className="mt-1.5 break-words font-mono text-sm leading-snug text-text-muted">{line}</p>
            </div>
          </div>
        ))}
      </Reveal>
      <Reveal delay={0.12}>
        <div className="card mx-auto mt-10 max-w-4xl p-6 sm:p-7 md:mt-8">
          {/* Phones: the connector sits in this card (one card instead of four). Desktop has the three cards above. */}
          <div className="mb-5 flex items-center gap-4 border-b border-white/[0.08] pb-5 md:hidden">
            <ul className="flex shrink-0 -space-x-3" aria-label="Claude, ChatGPT or any MCP client">
              {CLIENTS.map(({ logo, name }) => (
                <li
                  key={name}
                  className="flex h-11 w-11 items-center justify-center rounded-full bg-[#26272c] ring-2 ring-[#18191d]"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={logo} alt="" aria-hidden="true" width={20} height={20} className="h-5 w-5" />
                </li>
              ))}
            </ul>
            <p className="min-w-0 font-mono text-sm text-foreground/85">myoquant.com/mcp</p>
          </div>
          <p className="text-md font-medium">Ask it to make changes, like:</p>
          <ul className="mt-4 grid gap-x-8 gap-y-3 sm:grid-cols-2">
            {ACTIONS.map((a) => (
              <li key={a} className="flex items-start gap-3 text-base text-foreground/85">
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
                <p className="text-md font-medium">{p.title}</p>
                <p className="mt-1 hidden text-sm md:block leading-relaxed text-text-muted">{p.body}</p>
              </div>
            </li>
          ))}
        </ul>
      </Reveal>
    </section>
  );
}
