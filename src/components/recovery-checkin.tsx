"use client";

import { useEffect, useMemo, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { X } from "lucide-react";
import { useAppStore } from "@/lib/store";
import { getExerciseById } from "@/lib/exercises";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui";
import { layoutSpring } from "@/lib/motion";
import type { MuscleGroup, RecoveryCheckIn, Soreness, Workout } from "@/lib/training/types";
import { TrainerBubbleSlot } from "@/components/trainer/trainer";
import { useTrainerLesson } from "@/components/trainer/use-trainer-lesson";
import { LEVEL_WORDS, localDay, readinessHoldsLoad, readinessSnapshot } from "@/lib/training/recovery";
import { syncRecovery } from "@/lib/wearables/client";
import { TONE_DOT } from "@/components/ui";
import { LEVEL_TONE } from "@/components/settings/recovery-section";

/** The Check-in waits this long for a fresh Oura sync; it never blocks starting the workout. */
const SYNC_WAIT_MS = 2000;

const sleepWords = (mins: number) => `${Math.floor(mins / 60)} h ${mins % 60} min of sleep`;

/** Today's recovery above the soreness questions (spec #52). Soreness answers stay the lifter's own. */
function RecoveryRow({ ignore, onIgnore }: { ignore: boolean; onIgnore: (v: boolean) => void }) {
  const recovery = useAppStore((s) => s.recovery);
  const profile = useAppStore((s) => s.profile);
  const connection = recovery?.connection;
  if (!connection) return null;
  if (connection.status !== "connected") {
    return (
      <p className="mb-4 rounded-2xl bg-white/[0.05] px-3 py-2.5 text-sm text-text-muted">
        {connection.status === "not_sharing" ? "Oura is not sharing data, so recovery changes nothing today." : "Reconnect Oura in Settings to use recovery data."}
      </p>
    );
  }
  const reading = readinessSnapshot(recovery.days, localDay(), true);
  if (!reading) {
    return (
      <p className="mb-4 rounded-2xl bg-white/[0.05] px-3 py-2.5 text-sm text-text-muted">
        No recovery data for today yet. Open the Oura app to sync.
      </p>
    );
  }
  const holds = readinessHoldsLoad(reading, profile);
  const parts = [reading.score !== undefined ? `Oura readiness ${reading.score}, ${LEVEL_WORDS[reading.level].toLowerCase()}.` : `Recovery ${LEVEL_WORDS[reading.level].toLowerCase()}.`,
    reading.sleepMinutes !== undefined ? `${sleepWords(reading.sleepMinutes)}.` : ""].filter(Boolean);
  return (
    <div className="mb-4 rounded-2xl bg-white/[0.05] px-3 py-2.5">
      <p className="flex items-center gap-2 text-sm">
        <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", TONE_DOT[LEVEL_TONE[reading.level]])} aria-hidden="true" />
        <span>{parts.join(" ")}</span>
      </p>
      <p className="mt-0.5 text-xs text-text-muted">This morning{holds && !ignore ? ". Weights hold today." : ""}</p>
      {(reading.level === "low" || reading.level === "very_low") && (
        <button
          type="button"
          role="switch"
          aria-checked={ignore}
          onClick={() => onIgnore(!ignore)}
          className="mt-1 flex min-h-[44px] w-full items-center justify-between gap-3 text-left text-sm text-foreground/85 outline-none focus-visible:ring-2 focus-visible:ring-accent-text"
        >
          Ignore recovery data today
          <span className={cn("relative h-6 w-10 shrink-0 rounded-full transition-colors duration-150", ignore ? "bg-accent-text" : "bg-white/15")} aria-hidden="true">
            <span className={cn("absolute top-0.5 h-5 w-5 rounded-full bg-white transition-[left] duration-150 motion-reduce:transition-none", ignore ? "left-[18px]" : "left-0.5")} />
          </span>
        </button>
      )}
    </div>
  );
}

// Status color lives only in the small dot; the choice itself stays monochrome.
const OPTIONS: { value: Soreness; label: string; dot: string }[] = [
  { value: 0, label: "Fresh", dot: "bg-success" },
  { value: 1, label: "Okay", dot: "bg-warning" },
  { value: 2, label: "Sore", dot: "bg-danger" },
];

/** iOS sheet curve (UIKit-like): fast start, long gentle settle. */
const SHEET_EASE = [0.32, 0.72, 0, 1] as const;
/** How long the sheet takes to slide away before the workout starts. */
const EXIT_MS = 240;

function musclesOf(workout: Workout | null): MuscleGroup[] {
  if (!workout) return [];
  return [...new Set(workout.exercises
    .map((e) => getExerciseById(e.exerciseId)?.primaryMuscle)
    .filter((m): m is MuscleGroup => !!m))];
}

export function RecoveryCheckInSheet() {
  const pending = useAppStore((s) => s.pendingStart);
  const startWorkout = useAppStore((s) => s.startWorkout);
  const clearPendingStart = useAppStore((s) => s.clearPendingStart);
  const [checkIn, setCheckIn] = useState<RecoveryCheckIn>({});
  const [ignoreReadiness, setIgnoreReadiness] = useState(false);
  const connected = useAppStore((s) => !!s.recovery?.connection);
  // Opening the Check-in asks for today's reading; the cached one shows at once and updates if this returns in time.
  useEffect(() => {
    if (pending && connected) void syncRecovery({ timeoutMs: SYNC_WAIT_MS });
  }, [pending, connected]);
  const reduceMotion = useReducedMotion();
  // Start the workout only after the sheet has slid away, so its exit is never cut off when the page swaps underneath.
  const [leaving, setLeaving] = useState<{ checkIn?: RecoveryCheckIn } | null>(null);
  const muscles = useMemo(() => musclesOf(pending), [pending]);
  const lesson = useTrainerLesson(pending);
  if (!pending) return null;

  function start(withCheckIn: boolean) {
    if (leaving || !pending) return;
    const workout = pending;
    const answers = withCheckIn ? checkIn : undefined;
    const opts = { ignoreReadiness };
    setLeaving({ checkIn: answers });
    // A timer, not onAnimationComplete: the workout must start even if animation frames are throttled.
    window.setTimeout(() => {
      startWorkout(workout, answers, opts);
      setCheckIn({});
      setIgnoreReadiness(false);
      setLeaving(null);
    }, EXIT_MS);
  }

  // Closing the check-in cancels the start; you go back to the week view.
  function dismiss() {
    if (leaving) return;
    setCheckIn({});
    setIgnoreReadiness(false);
    clearPendingStart();
  }

  const open = !leaving;
  return (
    <motion.div
      className="fixed inset-0 z-[var(--z-modal)] flex items-end bg-black/60"
      role="dialog"
      aria-modal="true"
      aria-label="Recovery check-in"
      initial={{ opacity: 0 }}
      animate={{ opacity: open ? 1 : 0 }}
      transition={{ duration: open ? 0.2 : EXIT_MS / 1000, ease: "easeOut" }}
      onClick={dismiss}
    >
      <motion.div
        className="glass-sheet mx-auto w-full max-w-md rounded-b-none px-4 pt-2 pb-[max(env(safe-area-inset-bottom),24px)] shadow-2xl"
        initial={reduceMotion ? { opacity: 0 } : { transform: "translateY(100%)" }}
        animate={reduceMotion ? { opacity: open ? 1 : 0 } : { transform: open ? "translateY(0%)" : "translateY(100%)" }}
        transition={{ duration: open ? 0.4 : EXIT_MS / 1000, ease: SHEET_EASE }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mx-auto mb-3 h-1 w-9 rounded-full bg-text-muted/40" aria-hidden="true" />
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="text-sm font-medium text-accent-text">{pending.name}</p>
            <p className="mb-1 text-lg font-semibold">Any soreness?</p>
          </div>
          <button
            type="button"
            onClick={dismiss}
            aria-label="Close without starting"
            className="-mr-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-text-muted"
          >
            <X size={18} />
          </button>
        </div>
        <RecoveryRow ignore={ignoreReadiness} onIgnore={setIgnoreReadiness} />
        <p className="mb-4 text-sm text-text-muted">Not sure? Skip.</p>
        <TrainerBubbleSlot concept={lesson.concept} onDismiss={lesson.dismiss} className="mb-4" />
        <div className="space-y-3">
          {muscles.map((m) => {
            const selected = checkIn[m] ?? 0;
            return (
              <div key={m}>
                <p className="mb-1.5 text-sm text-foreground/85">{m}</p>
                <div role="radiogroup" aria-label={`${m} soreness`} className="grid grid-cols-3 gap-1 rounded-2xl bg-white/[0.05] p-1">
                  {OPTIONS.map((o) => {
                    const on = selected === o.value;
                    return (
                      <button
                        key={o.value}
                        type="button"
                        role="radio"
                        aria-checked={on}
                        onClick={() => setCheckIn((c) => ({ ...c, [m]: o.value }))}
                        className={cn(
                          "relative min-h-[52px] rounded-xl px-1.5 py-1.5 text-[13px] font-medium leading-tight outline-none transition-[color,transform] duration-150 ease-out active:scale-[0.97] focus-visible:ring-2 focus-visible:ring-accent-text",
                          on ? "text-foreground" : "text-text-muted"
                        )}
                      >
                        {on && (
                          <motion.span
                            layoutId={`checkin-thumb-${m}`}
                            className="absolute inset-0 rounded-xl bg-white/[0.1] shadow-sm"
                            transition={reduceMotion ? { duration: 0 } : layoutSpring}
                            aria-hidden="true"
                          />
                        )}
                        <span className="relative flex flex-col items-center gap-1 text-center [text-wrap:balance]">
                          <span className={cn("h-1.5 w-1.5 rounded-full", o.dot, !on && "opacity-50")} aria-hidden="true" />
                          {o.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
        <div className="mt-5 flex gap-2">
          <Button variant="secondary" onClick={() => start(false)} className="flex-1">
            Skip
          </Button>
          <Button onClick={() => start(true)} className="flex-[2]">
            Start workout
          </Button>
        </div>
      </motion.div>
    </motion.div>
  );
}
