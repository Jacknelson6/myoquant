"use client";

import { onUserDataCleared, useAppStore, type AppState } from "@/lib/store";
import { useNow } from "@/lib/use-now";
import { storeProgress } from "@/lib/progress/celebrations";
import type { Progress } from "@/lib/progress/engine";

type ProgressInputs = Pick<AppState, "profile" | "mesocycles" | "customExercises" | "onboardingComplete" | "restCheckins" | "daySchedule"> & { learned: string[] };
let cached: { inputs: ProgressInputs; dayEnd: number; progress: Progress } | null = null;
onUserDataCleared(() => { cached = null; });

/** The last moment of the local day holding `now`: progress read at it counts today's Sessions and today's week. */
export function endOfDay(now: Date): number {
  const d = new Date(now);
  d.setHours(23, 59, 59, 999);
  return d.getTime();
}

/**
 * Streak, XP, level and badges for the lifter's current data, shared by every caller. Recomputed only when
 * the training data or Rest day check-ins change or the day rolls over, never on every clock tick.
 */
export function progressOf(inputs: ProgressInputs, dayEnd: number): Progress {
  if (cached && cached.dayEnd === dayEnd && cached.inputs.profile === inputs.profile && cached.inputs.mesocycles === inputs.mesocycles
    && cached.inputs.customExercises === inputs.customExercises && cached.inputs.onboardingComplete === inputs.onboardingComplete
    && cached.inputs.learned === inputs.learned && cached.inputs.restCheckins === inputs.restCheckins
    && cached.inputs.daySchedule === inputs.daySchedule) {
    return cached.progress;
  }
  const { learned, ...state } = inputs;
  const progress = storeProgress({ ...state, favoriteExercises: [], customSplits: [], activeWorkout: null, progressSeen: { learned } }, dayEnd);
  cached = { inputs, dayEnd, progress };
  return progress;
}

export function useProgress(): Progress {
  const profile = useAppStore((s) => s.profile);
  const mesocycles = useAppStore((s) => s.mesocycles);
  const customExercises = useAppStore((s) => s.customExercises);
  const onboardingComplete = useAppStore((s) => s.onboardingComplete);
  const learned = useAppStore((s) => s.progressSeen.learned);
  const restCheckins = useAppStore((s) => s.restCheckins);
  const daySchedule = useAppStore((s) => s.daySchedule);
  const dayEnd = endOfDay(useNow());
  return progressOf({ profile, mesocycles, customExercises, onboardingComplete, restCheckins, daySchedule, learned }, dayEnd);
}
