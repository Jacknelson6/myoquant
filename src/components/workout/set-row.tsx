"use client";

import { useRef, useState } from "react";
import { ArrowDown, Check, Lightbulb } from "lucide-react";
import { motion, useReducedMotion } from "framer-motion";
import type { WorkoutSet } from "@/lib/store";
import { cn } from "@/lib/utils";
import { spring } from "@/lib/motion";
import { parseRepsInput, parseWeightInput } from "./set-input";
import { focusNextSetInput } from "./input-accessory";
import { isSkippedSet } from "./flow";

// --- Log button: a quiet ring that fills with a success tick once the set is logged; a tap on the tick un-logs it ---
export function LogButton({ checked, onCheck, disabled, setNumber }: { checked: boolean; onCheck: () => void; disabled?: boolean; setNumber?: number }) {
  const reduce = useReducedMotion();
  return (
    <motion.button
      type="button"
      onClick={onCheck}
      disabled={disabled}
      aria-label={checked ? `Set${setNumber ? ` ${setNumber}` : ""} logged. Tap to unlog.` : "Log set"}
      aria-pressed={checked}
      className={cn(
        "flex h-11 w-11 min-w-[44px] items-center justify-center rounded-[16px] border transition-colors disabled:opacity-100",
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

const FIELD =
  "h-11 w-full min-w-0 rounded-[16px] border text-center text-base tabular-nums outline-none transition-colors placeholder:font-normal placeholder:text-text-muted/70 focus:border-border-strong disabled:opacity-100 disabled:[-webkit-text-fill-color:currentColor]";

function fieldTone(opts: { shake: boolean; locked: boolean; isTarget: boolean }) {
  if (opts.shake) return "border-2 border-danger bg-background text-danger animate-[shake_0.4s_ease-in-out]";
  if (opts.locked) return "border-transparent bg-white/[0.06] font-semibold text-foreground";
  if (opts.isTarget) return "border-border bg-white/[0.04] font-normal text-text-muted";
  return "border-border-strong bg-white/[0.06] font-semibold text-foreground";
}

export interface SetRowProps {
  index: number;
  /** Position of the exercise in the workout, for the input ids Next and validation focus use. */
  exerciseIdx: number;
  /** The lifter typed this set's reps, so a 0 is shown as 0 rather than a blank. */
  repsTyped: boolean;
  set: WorkoutSet;
  unit: string;
  /** The set to do next: one quiet neutral ring on its row, never orange over the inputs. */
  current: boolean;
  /** The workout is a read-only review. */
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
  /** Commit the typed text (on blur or Next). */
  onWeight: (value: string) => void;
  onReps: (value: string) => void;
  onLog: () => void;
}

/**
 * A typed field: holds its text while focused and commits it on blur (Next and
 * Done both blur). The last committed text is shown while it still matches the
 * stored value, so "0" stays "0" and "62,5" is not rewritten mid-set.
 */
function useDraft(stored: string, matches: (text: string) => boolean, commit: (text: string) => void) {
  const [draft, setDraft] = useState<string | null>(null);
  const [lastText, setLastText] = useState<string | null>(null);
  const shown = lastText !== null && matches(lastText) ? lastText : stored;
  return {
    value: draft ?? shown,
    onFocus: (e: React.FocusEvent<HTMLInputElement>) => {
      setDraft(shown);
      e.currentTarget.select();
    },
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => setDraft(e.target.value),
    onBlur: () => {
      if (draft !== null && draft !== shown) {
        setLastText(draft.trim().replace(",", "."));
        commit(draft);
      }
      setDraft(null);
    },
  };
}

const nextOnEnter = (e: React.KeyboardEvent<HTMLInputElement>) => {
  if (e.key !== "Enter") return;
  e.preventDefault();
  focusNextSetInput(e.currentTarget);
};

export function SetRow(p: SetRowProps) {
  const { set } = p;
  const rowRef = useRef<HTMLDivElement>(null);
  const hasWeight = set.weight > 0 || !!set.bodyweight;
  const down = !!set.target?.downSet;
  // A skipped set is closed with nothing logged: it reads as skipped, never as a green tick.
  const skippedSet = isSkippedSet(set);
  const weight = useDraft(
    hasWeight ? String(set.weight) : "",
    (text) => {
      const v = parseWeightInput(text);
      return !!v && v.weight === set.weight && v.bodyweight === !!set.bodyweight;
    },
    p.onWeight
  );
  const reps = useDraft(
    set.reps > 0 || p.repsTyped ? String(set.reps) : "",
    (text) => parseRepsInput(text) === set.reps,
    p.onReps
  );
  // Commit a field still being typed in before logging, so the log sees it.
  const log = () => {
    const active = document.activeElement;
    if (active instanceof HTMLInputElement && rowRef.current?.contains(active)) active.blur();
    p.onLog();
  };
  return (
    <div>
      <div
        ref={rowRef}
        className={cn(
          "grid grid-cols-[32px_minmax(0,1fr)_minmax(0,1fr)_44px] items-center gap-2 rounded-[16px] p-0.5",
          skippedSet ? "" : set.completed ? "bg-success/[0.08]" : p.current && "bg-white/[0.04] ring-1 ring-inset ring-white/25"
        )}
      >
        <div className="flex flex-col items-center">
          <span
            className={cn(
              "flex h-8 w-8 items-center justify-center rounded-full text-sm tabular-nums",
              skippedSet
                ? "font-mono text-text-muted"
                : set.completed
                ? "bg-success/20 text-success"
                : p.current
                  ? "font-mono text-foreground"
                  : "font-mono text-text-muted"
            )}
          >
            {skippedSet ? p.index + 1 : set.completed ? <Check size={16} strokeWidth={3} aria-label={`Set ${p.index + 1} done`} /> : p.index + 1}
          </span>
          {down && (
            <ArrowDown size={12} className="mt-0.5 text-text-muted" aria-label="Lighter set" role="img" />
          )}
        </div>
        {skippedSet ? (
          <p className="col-span-3 px-3 text-sm text-text-muted">Skipped</p>
        ) : (
          <>
            <input
              type="text"
              inputMode="decimal"
              enterKeyHint="next"
              autoComplete="off"
              data-set-input={`${p.exerciseIdx}-${p.index}-w`}
              {...weight}
              onKeyDown={nextOnEnter}
              placeholder={p.weightPlaceholder}
              aria-label={`Set ${p.index + 1} weight in ${p.unit}. Enter 0 for bodyweight.`}
              disabled={p.locked}
              className={cn(FIELD, fieldTone({ shake: p.shakeWeight, locked: p.locked || set.completed, isTarget: p.weightIsTarget }))}
            />
            <input
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              enterKeyHint="next"
              autoComplete="off"
              data-set-input={`${p.exerciseIdx}-${p.index}-r`}
              {...reps}
              onKeyDown={nextOnEnter}
              placeholder={p.repsPlaceholder}
              aria-label={`Set ${p.index + 1} reps`}
              disabled={p.locked}
              className={cn(FIELD, fieldTone({ shake: p.shakeReps, locked: p.locked || set.completed, isTarget: p.repsIsTarget }))}
            />
            <div className="flex justify-center">
              <LogButton checked={set.completed} onCheck={log} disabled={p.locked} setNumber={p.index + 1} />
            </div>
          </>
        )}
      </div>
      {p.hint && !set.completed && (
        <p className="mt-1 flex items-start gap-1.5 px-3 text-xs text-foreground/80">
          <Lightbulb size={12} className="mt-0.5 shrink-0" aria-hidden="true" />
          {p.hint}
        </p>
      )}
    </div>
  );
}
