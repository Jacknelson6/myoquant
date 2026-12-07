'use client';

import { Check } from 'lucide-react';
import { DeviceFrame, Reveal, SCREENS, SectionHeading } from './primitives';

// Official marks (Claude and MCP from Simple Icons, OpenAI from LobeHub), shown to say which apps connect.
const CLIENTS = [
  { logo: '/landing/logos/claude.svg', name: 'Claude' },
  { logo: '/landing/logos/openai.svg', name: 'ChatGPT' },
  { logo: '/landing/logos/modelcontextprotocol.svg', name: 'Any MCP client' },
];

// Claims match docs/MCP.md: scoped OAuth grants, preview then apply, undo only while nothing newer is saved.
const POINTS = ['Ask it to swap an exercise or build your next plan', 'You see every change before it is applied', 'Revoke access any time'];

export function BringYourAi() {
  return (
    <section className="mx-auto max-w-6xl px-5 py-[clamp(4.5rem,11vh,8rem)] sm:px-8">
      <div className="grid items-center gap-14 lg:grid-cols-[minmax(0,420px)_1fr] lg:gap-20">
        <Reveal delay={0.1} className="order-2 lg:order-1">
          <DeviceFrame shot={SCREENS.ai} maxH={560} className="mx-auto w-full max-w-[300px]" />
        </Reveal>
        <Reveal className="order-1 lg:order-2">
          <SectionHeading align="left" title="Bring your own" soft="AI.">
            Connect Claude or ChatGPT from Settings and talk to your training. It reads your plan and history and suggests changes you approve.
          </SectionHeading>
          <ul className="mt-8 flex flex-wrap gap-2" aria-label="Apps that connect">
            {CLIENTS.map(({ logo, name }) => (
              <li key={name} className="glass flex min-h-[44px] items-center gap-2.5 rounded-full pl-2 pr-4 text-sm">
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-white/[0.08]">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={logo} alt="" aria-hidden="true" width={16} height={16} className="h-4 w-4" />
                </span>
                {name}
              </li>
            ))}
          </ul>
          <ul className="mt-8 hidden space-y-3 md:block">
            {POINTS.map((p) => (
              <li key={p} className="flex gap-3 text-base text-foreground/85">
                <Check size={18} className="mt-0.5 shrink-0 text-ember" aria-hidden="true" />
                {p}
              </li>
            ))}
          </ul>
        </Reveal>
      </div>
    </section>
  );
}
