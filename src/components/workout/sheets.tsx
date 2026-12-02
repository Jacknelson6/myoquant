"use client";

import { useState } from "react";
import type { ExerciseFeedback, WorkoutFeedback } from "@/lib/store";
import { Button, Sheet } from "@/components/ui";
import { cn } from "@/lib/utils";
import { JOINT_OPTIONS, JOINT_TO_SESSION } from "./flow";

// --- Single-choice row used by the feedback sheets ---
export function ChoiceRow<T extends string | number>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T | null;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <div>
      <p className="mb-2 text-sm text-text-muted">{label}</p>
      <div role="radiogroup" aria-label={label} className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
        {options.map((o) => {
          const on = value === o.value;
          return (
            <button
              key={String(o.value)}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => onChange(o.value)}
              className={cn(
                "h-11 rounded-full text-sm font-semibold transition-[background-color,color,transform] duration-150 active:scale-[0.97]",
                on ? "bg-accent text-background" : "bg-white/[0.06] text-text-muted pointer-fine:hover:text-foreground"
              )}
            >
              {o.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

// --- Exercise feedback sheet ---
export function ExerciseFeedbackSheet({
  open,
  exerciseName,
  onSubmit,
  onClose,
}: {
  open: boolean;
  exerciseName: string;
  onSubmit: (feedback: ExerciseFeedback) => void;
  onClose: () => void;
}) {
  const [jointFeel, setJointFeel] = useState<ExerciseFeedback["jointFeel"] | null>(null);
  const canSubmit = jointFeel !== null;

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Exercise done"
      description={exerciseName}
      footer={
        <Button
          block
          disabled={!canSubmit}
          onClick={() => {
            if (jointFeel !== null) onSubmit({ jointFeel });
          }}
        >
          Continue
        </Button>
      }
    >
      <div className="space-y-5 pb-1">
        <ChoiceRow label="Any joint pain?" value={jointFeel} options={JOINT_OPTIONS} onChange={setJointFeel} />
      </div>
    </Sheet>
  );
}

// --- Workout feedback sheet (joint pain only when no exercise answer exists) ---
export function WorkoutFeedbackSheet({
  open,
  derivedJoint,
  onSubmit,
  onClose,
}: {
  open: boolean;
  /** Worst joint answer from the exercise sheets, if any were answered. */
  derivedJoint: WorkoutFeedback["jointIssues"] | null;
  onSubmit: (feedback: WorkoutFeedback) => void;
  onClose: () => void;
}) {
  const [joint, setJoint] = useState<ExerciseFeedback["jointFeel"] | null>(null);
  const [notes, setNotes] = useState("");

  function submit(skip?: boolean) {
    const asked = joint ? JOINT_TO_SESSION[joint] : null;
    onSubmit({
      jointIssues: derivedJoint ?? (skip ? "none" : asked ?? "none"),
      notes: skip ? undefined : notes.trim() || undefined,
    });
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Anything to note?"
      description="A quick note helps the coach plan your next sessions."
      footer={
        <div className="flex gap-2">
          <Button variant="ghost" onClick={() => submit(true)} className="flex-1">
            Skip
          </Button>
          <Button onClick={() => submit()} className="flex-[2]">
            See results
          </Button>
        </div>
      }
    >
      <div className="space-y-5 pb-1">
        {derivedJoint === null && (
          <ChoiceRow label="Any joint pain today?" value={joint} options={JOINT_OPTIONS} onChange={setJoint} />
        )}
        <label className="block">
          <span className="mb-2 block text-sm text-text-muted">Notes (optional)</span>
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="How the session went, anything that felt off"
            className="h-24 w-full resize-none rounded-xl border border-border bg-background p-3 text-sm placeholder:text-text-muted focus:border-border-strong"
          />
        </label>
      </div>
    </Sheet>
  );
}
