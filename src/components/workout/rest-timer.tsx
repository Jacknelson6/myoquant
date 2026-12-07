"use client";

import { useEffect, useRef, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { Timer } from "lucide-react";
import { cn } from "@/lib/utils";
import type { Exercise } from "@/lib/store";
import { SELECTED_CHIP } from "@/components/ui/chip";

/** Rest length choices offered from the timer. */
export const REST_PRESETS = [60, 90, 120, 180] as const;

const ISOLATION_NAME = /fly|raise|curl|extension|pec deck|kickback|pushdown|push-down|face pull|shrug|calf|crunch|pullover/i;

/**
 * Default rest for an exercise: 2:00 for compound lifts, 1:30 for isolations.
 * The exercise data has no compound flag, so a lift that trains other muscles
 * besides its primary one (and is not a fly, raise, curl and so on) counts as compound.
 */
export function defaultRestSeconds(exercise: Exercise | undefined): number {
  if (!exercise) return 120;
  const others = (exercise.secondaryMuscles ?? []).filter((m) => m !== exercise.primaryMuscle);
  const isolation = others.length === 0 || ISOLATION_NAME.test(exercise.name);
  return isolation ? 90 : 120;
}

export function formatClock(totalSeconds: number): string {
  const s = Math.max(0, Math.ceil(totalSeconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export interface RestState {
  /** Date.now() when the rest started. */
  startedAt: number;
  /** Absolute end time, so the countdown survives re-renders and tab switches. */
  endsAt: number;
}

/**
 * Compact floating rest bar (Hevy pattern): progress, big time, -15s, +15s, Skip,
 * and the real next target. Tap the time to pick a different rest length.
 */
export function RestTimer({
  rest,
  next,
  onChange,
  onSkip,
  onPreset,
}: {
  rest: RestState;
  /** e.g. { label: "Next: set 2", chip: "60 kg × 8" } */
  next?: { label: string; chip?: string };
  onChange: (rest: RestState) => void;
  onSkip: () => void;
  /** Called with the chosen length in seconds; the parent restarts the rest at that length. */
  onPreset: (seconds: number) => void;
}) {
  const reduce = useReducedMotion();
  const [now, setNow] = useState(() => Date.now());
  const [picking, setPicking] = useState(false);
  const buzzedFor = useRef<number | null>(null);

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 250);
    // Catch up immediately when the tab becomes visible again.
    const onVisible = () => document.visibilityState === "visible" && setNow(Date.now());
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  const total = Math.max(1, rest.endsAt - rest.startedAt);
  const remainingMs = Math.max(0, rest.endsAt - now);
  const done = remainingMs <= 0;
  const fraction = Math.min(1, remainingMs / total);

  useEffect(() => {
    if (!done || buzzedFor.current === rest.endsAt) return;
    buzzedFor.current = rest.endsAt;
    if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
      try {
        navigator.vibrate([200, 100, 200]);
      } catch {
        // Some browsers throw without a user gesture; the visual state still changes.
      }
    }
  }, [done, rest.endsAt]);

  const adjust = (deltaSec: number) => {
    const t = Date.now();
    const endsAt = Math.max(t, Math.max(t, rest.endsAt) + deltaSec * 1000);
    onChange({ startedAt: rest.startedAt, endsAt });
  };

  const currentLength = Math.round(total / 1000);

  return (
    <motion.div
      role="timer"
      aria-label="Rest timer"
      initial={reduce ? { opacity: 0 } : { y: 24, opacity: 0 }}
      animate={reduce ? { opacity: 1 } : { y: 0, opacity: 1 }}
      exit={reduce ? { opacity: 0 } : { y: 24, opacity: 0 }}
      transition={{ duration: 0.24, ease: [0.32, 0.72, 0, 1] }}
      className="glass-sheet overflow-hidden"
    >
      <div className="h-[2px] w-full bg-white/[0.06]" aria-hidden="true">
        <div
          className={cn("h-full bg-ember", !reduce && "transition-[width] duration-300 ease-linear")}
          style={{ width: `${fraction * 100}%` }}
        />
      </div>

      <div className="flex items-center gap-2 px-3 pt-2.5">
        <button
          type="button"
          onClick={() => adjust(-15)}
          className="h-11 min-w-[56px] rounded-[16px] bg-white/[0.06] px-3 font-mono text-sm tabular-nums text-foreground transition-colors pointer-coarse:active:scale-95 pointer-fine:hover:bg-white/[0.1]"
          aria-label="Remove 15 seconds"
        >
          -15s
        </button>
        <button
          type="button"
          onClick={() => setPicking((p) => !p)}
          aria-expanded={picking}
          aria-label={`${done ? "Rest over" : `${formatClock(remainingMs / 1000)} rest left`}. Change rest length`}
          className="flex min-h-[44px] flex-1 flex-col items-center justify-center rounded-[16px]"
        >
          <span
            className={cn("num-display font-mono text-4xl", done ? "text-ember" : "text-foreground")}
            aria-live={done ? "assertive" : "off"}
          >
            {done ? "Go" : formatClock(remainingMs / 1000)}
          </span>
        </button>
        <button
          type="button"
          onClick={() => adjust(15)}
          className="h-11 min-w-[56px] rounded-[16px] bg-white/[0.06] px-3 font-mono text-sm tabular-nums text-foreground transition-colors pointer-coarse:active:scale-95 pointer-fine:hover:bg-white/[0.1]"
          aria-label="Add 15 seconds"
        >
          +15s
        </button>
        <button
          type="button"
          onClick={onSkip}
          className={cn(
            "h-11 rounded-[16px] px-3 text-sm transition-colors pointer-coarse:active:scale-95",
            done ? "font-semibold text-ember" : "text-text-muted pointer-fine:hover:text-foreground"
          )}
        >
          {done ? "Done" : "Skip"}
        </button>
      </div>

      {picking && (
        <div className="flex items-center gap-1.5 px-3 pt-2" role="group" aria-label="Rest length">
          <Timer size={14} className="mr-0.5 shrink-0 text-text-muted" aria-hidden="true" />
          {REST_PRESETS.map((sec) => (
            <button
              key={sec}
              type="button"
              aria-pressed={currentLength === sec}
              onClick={() => {
                onPreset(sec);
                setPicking(false);
              }}
              className={cn(
                "h-11 flex-1 rounded-full text-sm font-semibold tabular-nums",
                currentLength === sec ? SELECTED_CHIP : "bg-white/[0.06] text-foreground"
              )}
            >
              {formatClock(sec)}
            </button>
          ))}
        </div>
      )}

      <p className="flex items-center justify-center gap-2 truncate px-4 pb-3 pt-1.5 text-xs text-text-muted">
        <span className="truncate">
          {done ? "Rest over. " : ""}
          {next?.label}
        </span>
        {next?.chip && (
          <span className="shrink-0 font-mono tabular-nums text-foreground/85">{next.chip}</span>
        )}
      </p>
    </motion.div>
  );
}
