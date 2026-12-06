"use client";

import { useState } from "react";
import type { Mesocycle, Workout } from "@/lib/store";
import type { UserProfile, WeightUnit } from "@/lib/training/types";
import { buildSession } from "@/lib/training/engine/session";
import { getExerciseById } from "@/lib/exercises";

export interface PreviewLine { id: string; name: string; sets: number; reps: number }

/** What Start workout will prescribe for one day (before any check-in), as name and sets × reps lines. */
export function previewLines(
  meso: Mesocycle, workout: Workout, week: number, weightUnit: WeightUnit,
  profile?: UserProfile | null,
): PreviewLine[] {
  let built = workout;
  try {
    built = buildSession({ meso, workoutId: workout.id, week, lookup: getExerciseById, weightUnit, profile: profile ?? undefined });
  } catch { built = workout; }
  return built.exercises.map((ex) => ({
    id: ex.exerciseId,
    name: getExerciseById(ex.exerciseId)?.name ?? ex.exerciseId,
    sets: ex.targetSets,
    reps: ex.targetReps,
  }));
}

/** A workout's exercises at a glance: up to `max`, then "+N more", which opens the rest in place. */
export function ExercisePreview({ lines, max = 4 }: { lines: PreviewLine[]; max?: number }) {
  const [expanded, setExpanded] = useState(false);
  if (lines.length === 0) return null;
  const shown = expanded ? lines : lines.slice(0, max);
  const more = lines.length - shown.length;
  return (
    <ul className="mt-4 divide-y divide-white/[0.06] border-y border-white/[0.06]" aria-label="Exercises">
      {shown.map((l, i) => (
        <li key={`${l.id}-${i}`} className="flex items-center justify-between gap-3 py-2 text-base">
          <span className="truncate text-foreground/90">{l.name}</span>
          <span className="shrink-0 font-mono text-sm tabular-nums text-text-muted">
            {l.sets} × {l.reps}
          </span>
        </li>
      ))}
      {more > 0 && (
        <li>
          <button type="button" onClick={() => setExpanded(true)} aria-expanded={false}
            className="flex min-h-[44px] w-full items-center py-2 text-left text-sm text-text-muted transition-colors pointer-fine:hover:text-foreground">
            +{more} more
          </button>
        </li>
      )}
    </ul>
  );
}
