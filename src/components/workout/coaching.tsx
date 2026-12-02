"use client";

import { Sparkles, ShieldAlert, X } from "lucide-react";
import type { StimulusCheck } from "@/lib/store";
import { Button } from "@/components/ui";
import { cn } from "@/lib/utils";
import { firstExposurePrompt } from "@/lib/training/engine/progression";
import { CHALLENGE_OPTIONS, PUMP_CHECK_OPTIONS, REPS_LEFT_OPTIONS } from "./flow";

/** One calm line from the coach under the exercise name. At most two lines. */
export function CoachLine({ text }: { text: string }) {
  return (
    <p className="mt-2 flex items-start gap-2 text-sm text-foreground/80">
      <Sparkles size={14} className="mt-[3px] shrink-0 text-accent-text" aria-hidden="true" />
      <span className="line-clamp-2">{text}</span>
    </p>
  );
}

/** Progress is paused on this exercise because of joint pain last time. */
export function PainNotice({ onSwap }: { onSwap: () => void }) {
  return (
    <div className="card-flat mt-2 flex items-center gap-3 p-3">
      <ShieldAlert size={16} className="shrink-0 text-text-muted" aria-hidden="true" />
      <p className="min-w-0 flex-1 text-sm text-foreground/80">
        Paused progress here because of joint pain last time. Want to swap this exercise?
      </p>
      <Button size="sm" variant="secondary" onClick={onSwap}>
        Swap
      </Button>
    </div>
  );
}

/** First time with this lift: ask for a starting weight instead of guessing one. */
export function FirstExposureNote({ min, max, targetRIR }: { min: number; max: number; targetRIR: number }) {
  return (
    <p className="card-flat mt-2 p-3 text-sm text-foreground/80">
      {firstExposurePrompt({ min, max }, targetRIR)}
    </p>
  );
}

function Chips<T extends number>({
  label,
  options,
  value,
  suggested,
  onPick,
}: {
  label: string;
  options: readonly { value: T; label: string }[];
  value?: T;
  /** Outlined, not selected: the answer we expect. */
  suggested?: T;
  onPick: (v: T) => void;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
      {options.map((o) => {
        const on = value === o.value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onPick(o.value)}
            className={cn(
              "h-11 rounded-full text-sm font-semibold transition-[background-color,color,transform] duration-150 active:scale-[0.97]",
              on
                ? "bg-accent text-background"
                : "bg-white/[0.06] text-text-muted pointer-fine:hover:text-foreground",
              !on && suggested === o.value && "ring-1 ring-inset ring-white/30 text-foreground"
            )}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

/** Asked once per exercise, after its last set. One tap saves; the X leaves it blank. Never blocks the next lift. */
export function RepsLeftQuestion({
  value,
  suggested,
  onPick,
  onReopen,
  onDismiss,
}: {
  value?: number;
  suggested?: number;
  onPick: (reps: number) => void;
  onReopen: () => void;
  onDismiss: () => void;
}) {
  if (value !== undefined) {
    const shown = value >= 4 ? "4 or more" : String(value);
    return (
      <p className="mt-3 flex items-center justify-between gap-2 text-sm text-text-muted">
        <span>
          Last set: {shown} {value === 1 ? "rep" : "reps"} left
        </span>
        <button
          type="button"
          className="h-11 px-2 text-sm text-foreground/80 underline-offset-2 pointer-fine:hover:underline"
          onClick={onReopen}
        >
          Change
        </button>
      </p>
    );
  }
  return (
    <div className="card-flat mt-3 p-3">
      <div className="mb-2 flex items-start justify-between gap-2">
        <p className="text-sm text-foreground/80">How many reps did you have left on that last set?</p>
        <button
          type="button"
          aria-label="Skip this question"
          onClick={onDismiss}
          className="-mr-2 -mt-2 flex h-11 w-11 shrink-0 items-center justify-center text-text-muted pointer-fine:hover:text-foreground"
        >
          <X size={16} aria-hidden="true" />
        </button>
      </div>
      <Chips label="Reps left on the last set" options={REPS_LEFT_OPTIONS} suggested={suggested} onPick={onPick} />
    </div>
  );
}

/** Week 1 only: how hard the muscle worked and how big the pump was. Saved once both are tapped. */
export function StimulusQuestion({
  muscle,
  draft,
  saved,
  onChange,
}: {
  muscle: string;
  draft: Partial<StimulusCheck>;
  saved?: StimulusCheck;
  onChange: (next: Partial<StimulusCheck>) => void;
}) {
  const value = saved ?? draft;
  return (
    <div className="card-flat mt-3 space-y-3 p-3">
      <div>
        <p className="mb-2 text-sm text-foreground/80">How hard did your {muscle.toLowerCase()} work?</p>
        <Chips
          label={`How hard your ${muscle.toLowerCase()} worked`}
          options={CHALLENGE_OPTIONS}
          value={value.challenge}
          onPick={(challenge) => onChange({ ...value, challenge })}
        />
      </div>
      <div>
        <p className="mb-2 text-sm text-foreground/80">Pump?</p>
        <Chips label="Pump" options={PUMP_CHECK_OPTIONS} value={value.pump} onPick={(pump) => onChange({ ...value, pump })} />
      </div>
    </div>
  );
}
