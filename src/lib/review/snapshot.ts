import type { Exercise, Mesocycle, RestCheckin, UserProfile, Workout } from "../training/types.ts";
import type { SplitTemplate } from "../splits.ts";
import type { Snapshot } from "../agents/types.ts";
import type { DaySchedule } from "../training/day-schedule.ts";

export interface StoreState {
  profile: UserProfile | null;
  favoriteExercises: string[];
  customExercises: Exercise[];
  customSplits: SplitTemplate[];
  onboardingComplete: boolean;
  activeWorkout: Workout | null;
  mesocycles: Mesocycle[];
  /** Rest day check-ins; progress reads their days for the daily streak. */
  restCheckins?: RestCheckin[];
  daySchedule?: DaySchedule;
}

/** Builds the agent-domain snapshot from app store state so edits validate through prepareChange. */
export function storeSnapshot(s: StoreState): Snapshot {
  return {
    revision: 0, epoch: 0, profile: s.profile,
    preferences: { favoriteExercises: s.favoriteExercises, customExercises: s.customExercises, customSplits: s.customSplits,
      onboardingComplete: s.onboardingComplete, activeWorkout: s.activeWorkout,
      ...(s.daySchedule ? { daySchedule: s.daySchedule } : {}) },
    mesocycles: s.mesocycles, history: [],
    ...(s.restCheckins ? { restCheckins: s.restCheckins } : {}),
  };
}
