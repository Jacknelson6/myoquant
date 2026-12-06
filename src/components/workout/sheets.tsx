"use client";

import { useState } from "react";
import type { ExerciseFeedback, WorkoutFeedback } from "@/lib/store";
import { Button, Sheet, SELECTED_CHIP } from "@/components/ui";
import { cn } from "@/lib/utils";
import { finishFeedback, JOINT_OPTIONS } from "./flow";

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
                on ? SELECTED_CHIP : "bg-white/[0.06] text-text-muted pointer-fine:hover:text-foreground"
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

// --- Workout feedback sheet: notes only. Joint pain was already asked once per exercise. ---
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
  const [notes, setNotes] = useState("");

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Anything to note?"
      footer={
        <div className="flex gap-2">
          <Button variant="ghost" onClick={() => onSubmit(finishFeedback(derivedJoint, ""))} className="flex-1">
            Skip
          </Button>
          <Button onClick={() => onSubmit(finishFeedback(derivedJoint, notes))} className="flex-[2]">
            See results
          </Button>
        </div>
      }
    >
      <div className="pb-1">
        <textarea
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          aria-label="Notes"
          placeholder="Optional"
          className="h-24 w-full resize-none rounded-[16px] border border-border bg-background p-3 text-sm placeholder:text-text-muted focus:border-border-strong"
        />
      </div>
    </Sheet>
  );
}
