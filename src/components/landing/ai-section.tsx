'use client';

import { Bot, Check, MessageSquareText, Plug, type LucideIcon } from 'lucide-react';
import { Reveal, SectionHeading } from './primitives';

const CLIENTS: { icon: LucideIcon; name: string; line: string }[] = [
  { icon: MessageSquareText, name: 'Claude', line: 'Add connector: myoquant.com/mcp' },
  { icon: Bot, name: 'ChatGPT', line: 'Add connector: myoquant.com/mcp' },
  { icon: Plug, name: 'Any MCP client', line: 'myoquant.com/mcp' },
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
          Connect Claude or ChatGPT to ask about your training, then preview any change it suggests before it is applied. No API keys. You sign in and approve.
        </SectionHeading>
      </Reveal>
      <Reveal delay={0.1} className="mt-12 grid gap-4 md:grid-cols-3">
        {CLIENTS.map(({ icon: Icon, name, line }) => (
          <div key={name} className="glass flex flex-col gap-4 rounded-3xl p-6">
            <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white/[0.08]">
              <Icon size={22} strokeWidth={1.5} aria-hidden="true" />
            </span>
            <div>
              <h3 className="text-[19px] font-medium tracking-tight">{name}</h3>
              <p className="mt-1.5 break-words font-mono text-[13px] leading-snug text-text-muted">{line}</p>
            </div>
          </div>
        ))}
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
