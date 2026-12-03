"use client";

import { Check, Sparkles } from "lucide-react";
import { motion, useReducedMotion } from "framer-motion";
import type { WorkoutSet } from "@/lib/store";
import { cn } from "@/lib/utils";
import { spring } from "@/lib/motion";

// --- Log button: a quiet ring that fills with a success tick once the set is logged ---
export function LogButton({ checked, onCheck, disabled, setNumber }: { checked: boolean; onCheck: () => void; disabled?: boolean; setNumber?: number }) {
  const reduce = useReducedMotion();
  return (
    <motion.button
      type="button"
      onClick={onCheck}
      disabled={disabled}
      aria-label={checked ? `Undo set${setNumber ? ` ${setNumber}` : ""}` : "Log set"}
      aria-pressed={checked}
      className={cn(
        "flex h-11 w-11 min-w-[44px] items-center justify-center rounded-full border transition-colors disabled:opacity-100",
        checked ? "border-success bg-success" : "border-border-strong bg-transparent pointer-fine:hover:border-text-muted"
      )}
      whileTap={reduce ? undefined : { scale: 1.1 }}
      transition={spring.bouncy}
    >
      {checked && (
        <motion.span
          initial={reduce ? { opacity: 0 } : { scale: 0, opacity: 0 }}
          animate={reduce ? { opacity: 1 } : { scale: 1, opacity: 1 }}
          transition={spring.bouncy}
        >
          <Check size={18} className="text-background" strokeWidth={3} aria-hidden="true" />
        </motion.span>
      )}
    </motion.button>
  );
}

const PILL =
  "h-11 w-full min-w-0 rounded-full border text-center text-[15px] tabular-nums outline-none transition-colors placeholder:font-normal placeholder:text-text-muted/70 focus:border-border-strong disabled:opacity-100 disabled:[-webkit-text-fill-color:currentColor]";

function pillTone(opts: { shake: boolean; locked: boolean; isTarget: boolean }) {
  if (opts.shake) return "border-2 border-danger bg-background text-danger animate-[shake_0.4s_ease-in-out]";
  if (opts.locked) return "border-transparent bg-white/[0.06] font-semibold text-foreground";
  if (opts.isTarget) return "border-border bg-white/[0.04] font-normal text-text-muted";
  return "border-border-strong bg-white/[0.06] font-semibold text-foreground";
}

export interface SetRowProps {
  index: number;
  set: WorkoutSet;
  unit: string;
  /** The set to do next: gets a ring. */
  current: boolean;
  /** The workout is a read-only review. Logged sets stay editable, and tapping the tick undoes them. */
  locked: boolean;
  /** Weight and reps still show the coach's target (the lifter has not typed). */
  weightIsTarget: boolean;
  repsIsTarget: boolean;
  weightPlaceholder: string;
  repsPlaceholder: string;
  shakeWeight: boolean;
  shakeReps: boolean;
  /** "That looked easy" line for this row, already worded. */
  hint?: string;
  onWeight: (value: string) => void;
  onReps: (value: string) => void;
  onLog: () => void;
}

export function SetRow(p: SetRowProps) {
  const { set } = p;
  const hasWeight = set.weight > 0 || !!set.bodyweight;
  const down = !!set.target?.downSet;
  return (
    <div>
      <div
        className={cn(
          "grid grid-cols-[32px_minmax(0,1fr)_minmax(0,1fr)_44px] items-center gap-2 rounded-full p-0.5",
          set.completed ? "bg-success/[0.08]" : p.current && "bg-white/[0.04] ring-1 ring-inset ring-white/25"
        )}
      >
        <div className="flex flex-col items-center">
          <span
            className={cn(
              "flex h-8 w-8 items-center justify-center rounded-full text-sm tabular-nums",
              set.completed
                ? "bg-success/20 text-success"
                : p.current
                  ? "text-foreground ring-1 ring-inset ring-white/40"
                  : "bg-white/[0.06] text-text-muted"
            )}
          >
            {set.completed ? <Check size={16} strokeWidth={3} aria-label={`Set ${p.index + 1} done`} /> : p.index + 1}
          </span>
          {down && (
            <span className="mt-0.5 whitespace-nowrap rounded-full bg-white/[0.06] px-1.5 text-[11px] leading-4 text-text-muted">
              lighter
            </span>
          )}
        </div>
        <input
          type="number"
          inputMode="decimal"
          value={hasWeight ? set.weight : ""}
          placeholder={p.weightPlaceholder}
          aria-label={`Set ${p.index + 1} weight in ${p.unit}. Enter 0 for bodyweight.`}
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => p.onWeight(e.target.value)}
          disabled={p.locked}
          className={cn(PILL, pillTone({ shake: p.shakeWeight, locked: p.locked || set.completed, isTarget: p.weightIsTarget }))}
        />
        <input
          type="number"
          inputMode="numeric"
          value={set.reps || ""}
          placeholder={p.repsPlaceholder}
          aria-label={`Set ${p.index + 1} reps`}
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => p.onReps(e.target.value)}
          disabled={p.locked}
          className={cn(PILL, pillTone({ shake: p.shakeReps, locked: p.locked || set.completed, isTarget: p.repsIsTarget }))}
        />
        <div className="flex justify-center">
          <LogButton checked={set.completed} onCheck={p.onLog} disabled={p.locked} setNumber={p.index + 1} />
        </div>
      </div>
      {p.hint && !set.completed && (
        <p className="mt-1 flex items-start gap-1.5 px-3 text-xs text-foreground/80">
          <Sparkles size={12} className="mt-0.5 shrink-0" aria-hidden="true" />
          {p.hint}
        </p>
      )}
    </div>
  );
}
