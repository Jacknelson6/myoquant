import type { Operation } from "../src/lib/agents/schema.ts";
import type { Patch, Snapshot } from "../src/lib/agents/types.ts";
import type { Exercise, Mesocycle, Workout } from "../src/lib/training/types.ts";
import { workoutsForWeek } from "../src/lib/training/weeks.ts";
import { VOLUME_DEFAULTS } from "../src/lib/volume-defaults.ts";

export const NOW = 1_800_000_000_000;

export function fixtureWorkout(id = "workout-a", exerciseId = "bb-flat-bench", dayOfWeek = 1): Workout {
  return { id, name: id === "workout-a" ? "Push" : "Pull", dayOfWeek, completed: false,
    exercises: [{ exerciseId, targetSets: 4, targetReps: 10, sets: [] }] };
}

export function fixtureMesocycle(): Mesocycle {
  return {
    id: "meso-a", name: "Four-week block", split: "Upper/Lower", durationWeeks: 4,
    startWeek: 0, active: true, createdAt: NOW - 100_000,
    workouts: [fixtureWorkout(), fixtureWorkout("workout-b", "lat-pulldown", 4)],
    volumeProgression: Object.fromEntries(Object.keys(VOLUME_DEFAULTS.intermediate).map(m => [m, [8, 10, 12, 4]])) as Mesocycle["volumeProgression"],
    weekWorkouts: {}, completedWorkouts: [],
  };
}

export function fixtureSnapshot(): Snapshot {
  return {
    revision: 7, epoch: 2,
    profile: { name: "Lifter", trainingAge: "intermediate", goal: "hypertrophy", availableDays: 2,
      weightUnit: "kg", dietPhase: "maintenance", volumeLandmarks: structuredClone(VOLUME_DEFAULTS.intermediate) },
    preferences: { favoriteExercises: [], customExercises: [], customSplits: [], onboardingComplete: true, activeWorkout: null },
    mesocycles: [fixtureMesocycle()], history: [],
  };
}

export function weekEdit(state: Snapshot, week = 1): Extract<Operation, { action: "edit_week" }> {
  const meso = state.mesocycles[0];
  return { action: "edit_week", mesocycleId: meso.id, week,
    workouts: workoutsForWeek(meso, week).map(w => ({ id: w.id, name: w.name, dayOfWeek: w.dayOfWeek,
      exercises: w.exercises.map(e => ({ exerciseId: e.exerciseId, targetSets: e.targetSets, targetReps: e.targetReps,
        ...(e.suggestedWeight !== undefined ? { suggestedWeight: e.suggestedWeight } : {}) })) })),
  };
}

export function completeSlot(state: Snapshot, week: number, workoutIndex = 0): void {
  const meso = state.mesocycles[0], workout = workoutsForWeek(meso, week)[workoutIndex];
  (meso.completedWorkouts ??= []).push({ workoutId: workout.id, week, completedAt: NOW - 1000,
    exercises: workout.exercises.map(e => ({ ...structuredClone(e), sets: [{ weight: 60, reps: 10, completed: true }] })) });
}

export function completeThroughWeek(state: Snapshot, week: number): void {
  for (let w = 1; w <= week; w++) for (let i = 0; i < state.mesocycles[0].workouts.length; i++) completeSlot(state, w, i);
}

/** Apply domain output in memory so a test can exercise a complete user workflow. */
export function applyPatch(state: Snapshot, patch: Patch): Snapshot {
  const next = structuredClone(state);
  if (patch.profile !== undefined) next.profile = structuredClone(patch.profile);
  if (patch.preferences) next.preferences = structuredClone(patch.preferences);
  for (const meso of patch.mesocycles ?? []) {
    const i = next.mesocycles.findIndex(m => m.id === meso.id);
    if (i < 0) next.mesocycles.push(structuredClone(meso)); else next.mesocycles[i] = structuredClone(meso);
  }
  next.mesocycles = next.mesocycles.filter(m => !patch.deleteMesocycleIds?.includes(m.id));
  next.history.push(...structuredClone(patch.history ?? []));
  return next;
}

export function fixtureCustomExercise(): Exercise {
  return { id: "custom-curl", name: "My cable curl", primaryMuscle: "Biceps", secondaryMuscles: [],
    equipment: "cable", difficulty: "beginner", cues: ["Keep upper arms still."], tier: 2,
    mechanicalTension: "medium", stretchPosition: true, stabilityDemand: "low", fatigueRatio: "low",
    recommendedRepRange: { min: 8, max: 15 }, recommendedRIR: 2, notes: "Personal setup" };
}
