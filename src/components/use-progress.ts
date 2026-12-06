"use client";

import { onUserDataCleared, useAppStore, type AppState } from "@/lib/store";
import { useNow } from "@/lib/use-now";
import { storeProgress } from "@/lib/progress/celebrations";
import type { Progress } from "@/lib/progress/engine";

type ProgressInputs = Pick<AppState, "profile" | "mesocycles" | "customExercises" | "onboardingComplete">;
let cached: { inputs: ProgressInputs; dayEnd: number; progress: Progress } | null = null;
onUserDataCleared(() => { cached = null; });

/** The last moment of the local day holding `now`: progress read at it counts today's Sessions and today's week. */
export function endOfDay(now: Date): number {
  const d = new Date(now);
  d.setHours(23, 59, 59, 999);
  return d.getTime();
}

/**
 * Streak, XP, level, badges and unlocks for the lifter's current data, shared by every caller. Recomputed only when
 * the training data changes (a new or synced Session) or the day rolls over, never on every clock tick.
 */
export function progressOf(inputs: ProgressInputs, dayEnd: number): Progress {
  if (cached && cached.dayEnd === dayEnd && cached.inputs.profile === inputs.profile && cached.inputs.mesocycles === inputs.mesocycles
    && cached.inputs.customExercises === inputs.customExercises && cached.inputs.onboardingComplete === inputs.onboardingComplete) {
    return cached.progress;
  }
  const progress = storeProgress({ ...inputs, favoriteExercises: [], customSplits: [], activeWorkout: null }, dayEnd);
  cached = { inputs, dayEnd, progress };
  return progress;
}

export function useProgress(): Progress {
  const profile = useAppStore((s) => s.profile);
  const mesocycles = useAppStore((s) => s.mesocycles);
  const customExercises = useAppStore((s) => s.customExercises);
  const onboardingComplete = useAppStore((s) => s.onboardingComplete);
  const dayEnd = endOfDay(useNow());
  return progressOf({ profile, mesocycles, customExercises, onboardingComplete }, dayEnd);
}
