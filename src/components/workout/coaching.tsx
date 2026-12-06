"use client";

import { X } from "lucide-react";
import type { StimulusCheck } from "@/lib/store";
import { Button, Sheet } from "@/components/ui";
import { Term, TrainerSays } from "@/components/trainer/trainer";
import { cn } from "@/lib/utils";
import { firstExposurePrompt } from "@/lib/training/engine/progression";
import { CHALLENGE_OPTIONS, PUMP_CHECK_OPTIONS, REPS_LEFT_OPTIONS } from "./flow";

/** The coach's note for one exercise, opened from the sparkle button on its card. */
export function CoachSheet({ open, exerciseName, text, onClose }: { open: boolean; exerciseName: string; text: string; onClose: () => void }) {
  return (
    <Sheet open={open} onClose={onClose} title="Coach" description={exerciseName}>
      <TrainerSays pose="thinking" size={64} className="pb-1">
        <p className="text-[15px] leading-relaxed">{text}</p>
      </TrainerSays>
    </Sheet>
  );
}

/** Progress is paused on this exercise because of joint pain last time. */
export function PainNotice({ onSwap, trainer = true }: { onSwap: () => void; trainer?: boolean }) {
  return (
    <TrainerSays
      pose="concerned"
      size={44}
      avatar={trainer}
      className="mt-2"
      action={
        <Button size="sm" variant="secondary" onClick={onSwap} className="-my-1 shrink-0">
          Swap
        </Button>
      }
    >
      <p>Paused here after joint pain last time. Swap it?</p>
    </TrainerSays>
  );
}

/** First time with this lift: ask for a starting weight instead of guessing one. */
export function FirstExposureNote({ min, max, targetRIR, trainer = true }: { min: number; max: number; targetRIR: number; trainer?: boolean }) {
  return (
    <TrainerSays pose="thinking" size={44} avatar={trainer} className="mt-2">
      <p>{firstExposurePrompt({ min, max }, targetRIR)}</p>
    </TrainerSays>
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

/** Asked once per exercise, after its last set: one inline chip row. One tap saves; the X leaves it blank. Never blocks the next lift. */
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
    const shown = value >= 4 ? "4+" : String(value);
    return (
      <p className="mt-3 flex items-center justify-between gap-2 text-sm text-text-muted">
        <span>{shown} left</span>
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
    <div className="mt-3 flex items-center gap-2">
      <p className="shrink-0 text-sm text-foreground/80"><Term id="reps-left">Reps left</Term>?</p>
      <div className="min-w-0 flex-1">
        <Chips label="Reps left on the last set" options={REPS_LEFT_OPTIONS} suggested={suggested} onPick={onPick} />
      </div>
      <button
        type="button"
        aria-label="Skip this question"
        onClick={onDismiss}
        className="-mr-2 flex h-11 w-9 shrink-0 items-center justify-center text-text-muted pointer-fine:hover:text-foreground"
      >
        <X size={16} aria-hidden="true" />
      </button>
    </div>
  );
}

/** Week 1 only: two compact rows for the muscle, effort and pump. Each saves only its own answer. */
export function StimulusQuestion({
  muscle,
  saved,
  draft,
  onPick,
}: {
  muscle: string;
  saved?: StimulusCheck;
  draft?: Partial<StimulusCheck>;
  onPick: (field: keyof StimulusCheck, value: 0 | 1 | 2 | 3) => void;
}) {
  const value = saved ?? draft;
  const m = muscle.toLowerCase();
  return (
    <div className="mt-3 space-y-2">
      <div className="flex items-center gap-2">
        <p className="w-14 shrink-0 text-sm text-foreground/80">Effort</p>
        <div className="min-w-0 flex-1">
          <Chips label={`How hard your ${m} worked`} options={CHALLENGE_OPTIONS} value={value?.challenge} onPick={(v) => onPick("challenge", v)} />
        </div>
      </div>
      <div className="flex items-center gap-2">
        <p className="w-14 shrink-0 text-sm text-foreground/80">Pump</p>
        <div className="min-w-0 flex-1">
          <Chips label={`Pump in your ${m}`} options={PUMP_CHECK_OPTIONS} value={value?.pump} onPick={(v) => onPick("pump", v)} />
        </div>
      </div>
    </div>
  );
}
