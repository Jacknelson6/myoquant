'use client';

import { BookOpen } from 'lucide-react';
import { Reveal, SectionHeading } from './primitives';

type Rule = { rule: string; source: string };

// Every rule below is in docs/RP-PROGRESSION.md with the same page citations.
const SOHT = 'Scientific Principles of Hypertrophy Training';
const ROW_ONE: Rule[] = [
  { rule: 'Add reps until you pass the top of the range, then add the smallest weight jump.', source: `${SOHT}, p. 90` },
  { rule: 'Err light on every weight jump. You should still hit at least the same reps at the same effort.', source: `${SOHT}, p. 94` },
  { rule: 'When the next weight is too big a leap, keep adding reps past the top of the range first, then jump.', source: `${SOHT}, pp. 95 and 273` },
  { rule: 'Reps left in the tank start at 4 in week one and fall to 0 in the last hard week. Then you deload.', source: `${SOHT}, pp. 92 to 93` },
  { rule: 'Beginners never train closer than 2 reps from failure.', source: `${SOHT}, p. 341` },
];
const ROW_TWO: Rule[] = [
  { rule: 'The first set must land in your rep range. Later sets may fall slightly short.', source: `${SOHT}, p. 252` },
  { rule: 'After week one, challenge, pump and soreness decide whether to add 2 to 4 sets or drop 1 to 2.', source: `${SOHT}, Table 2.2, pp. 96 to 97` },
  { rule: 'Still sore from last time? Hold your sets. No extra volume until you have healed.', source: `${SOHT}, Table 2.3, p. 99` },
  { rule: 'Recovery sessions are only suggested after two weak sessions in a row, never one bad day.', source: `${SOHT}, pp. 155 to 156; Recovering From Training, p. 32` },
  { rule: 'Cutting? Add sets about one at a time, because your ceiling for volume drops.', source: 'An Intro to Volume Landmarks' },
];

function RuleCard({ r, copy }: { r: Rule; copy?: boolean }) {
  return (
    <li aria-hidden={copy || undefined} className="glass mr-4 flex w-[280px] shrink-0 flex-col justify-between rounded-2xl p-5 sm:w-[340px]">
      <p className="text-[15px] leading-snug text-foreground/90">{r.rule}</p>
      <p className="mt-4 flex items-start gap-2 text-[12px] leading-snug text-text-muted">
        <BookOpen size={13} className="mt-px shrink-0" aria-hidden="true" />
        {r.source}
      </p>
    </li>
  );
}

function Row({ rules, reverse, label }: { rules: Rule[]; reverse?: boolean; label: string }) {
  // The list is doubled so the loop is seamless. The copy is hidden from assistive tech.
  return (
    <div className="mq overflow-hidden [mask-image:linear-gradient(90deg,transparent,black_7%,black_93%,transparent)]">
      <ul aria-label={label} className={`mq-track flex w-max ${reverse ? 'mq-rev' : ''}`}>
        {rules.map((r) => <RuleCard key={r.rule} r={r} />)}
        {rules.map((r) => <RuleCard key={`dup-${r.rule}`} r={r} copy />)}
      </ul>
    </div>
  );
}

export function Proof() {
  return (
    <section className="py-[clamp(5rem,12vh,8rem)]">
      <Reveal className="px-6">
        <SectionHeading title="Not vibes." soft="Every rule is cited.">
          Myoquant does not guess. Each decision it makes follows a published rule, and we show you where it came from.
        </SectionHeading>
      </Reveal>
      <Reveal delay={0.1} className="mt-14 space-y-4">
        <Row rules={ROW_ONE} label="Progression rules, with sources" />
        <Row rules={ROW_TWO} reverse label="Volume and recovery rules, with sources" />
      </Reveal>
    </section>
  );
}
