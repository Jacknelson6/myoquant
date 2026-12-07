"use client";

import { Button, Sheet } from "@/components/ui";
import { RECOVERING_WELL, type MuscleOver } from "@/lib/training/over-limit";

const sets = (n: number) => `${n} ${n === 1 ? "set" : "sets"}`;

/**
 * The over-limit question (src/lib/training/over-limit.ts): asked instead of a refusal whenever a change would put a
 * muscle over its Limit. Yes keeps the change, No trims it to the Limit, and closing it (swipe, backdrop, Escape)
 * changes nothing. The shared Sheet keeps the phone drawer rules: no bottom corners, no close X.
 */
export function RecoveringWellSheet({ over, onAnswer, onDismiss }: {
  /** Null keeps the sheet closed. */
  over: Pick<MuscleOver, "muscle" | "sets" | "limit">[] | null;
  onAnswer: (recoveringWell: boolean) => void;
  onDismiss: () => void;
}) {
  return (
    <Sheet open={over !== null} onClose={onDismiss} title={RECOVERING_WELL} hideClose
      footer={
        <div className="flex gap-2">
          <Button variant="glass" block onClick={() => onAnswer(false)}>No, trim to limit</Button>
          <Button block onClick={() => onAnswer(true)}>Yes, keep it</Button>
        </div>
      }>
      <ul className="space-y-1.5 text-sm">
        {(over ?? []).map((o) => (
          <li key={o.muscle} className="flex justify-between gap-3">
            <span>{o.muscle}</span>
            <span className="tabular-nums text-text-muted">{sets(o.sets)}, limit {o.limit}</span>
          </li>
        ))}
      </ul>
    </Sheet>
  );
}
