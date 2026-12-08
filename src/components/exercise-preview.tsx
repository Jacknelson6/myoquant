"use client";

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

/**
 * A workout in one line: "6 exercises · about 54 min · Chest, Shoulders, Back". The exercises themselves are not
 * listed before Start: they show while building a plan, and in the workout behind each exercise's How to button.
 */
export function previewSummary(lines: PreviewLine[]): string {
  const sets = lines.reduce((sum, l) => sum + l.sets, 0);
  const muscles = [...new Set(lines.map((l) => getExerciseById(l.id)?.primaryMuscle).filter(Boolean))].slice(0, 3);
  return [
    `${lines.length} exercise${lines.length === 1 ? "" : "s"}`,
    ...(sets > 0 ? [`about ${sets * 3} min`] : []),
    ...(muscles.length ? [muscles.join(", ")] : []),
  ].join(" · ");
}
