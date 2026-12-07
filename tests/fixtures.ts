import type { Operation } from "../src/lib/agents/schema.ts";
import type { Patch, Snapshot } from "../src/lib/agents/types.ts";
import type { Exercise, Mesocycle, Workout } from "../src/lib/training/types.ts";
import { workoutsForWeek } from "../src/lib/training/weeks.ts";
import { VOLUME_DEFAULTS } from "../src/lib/volume-defaults.ts";

export const NOW = 1_800_000_000_000;
/** The connector fixture's weekly reviews: meso-a's current week 1 review and one of the older plan. */
export const FIXTURE_REVIEW_ID = "3f0c8d2e-5b7a-4c1e-9a6d-2b4f8e1c7a90";
export const OLD_REVIEW_ID = "7a1d0c3b-2e4f-4a5b-8c6d-9e0f1a2b3c4d";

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
  for (const { id, feedback } of patch.historyFeedback ?? []) {
    const row = next.history.find(h => h.id === id);
    if (row) { if (feedback) row.feedback = structuredClone(feedback); else delete row.feedback; }
  }
  for (const share of patch.shares ?? []) {
    next.shares = [{ slug: share.slug, mesocycleId: share.mesocycleId, createdAt: NOW, revokedAt: null }, ...(next.shares ?? []).filter(s => s.slug !== share.slug)];
  }
  for (const slug of patch.revokeShares ?? []) { const s = next.shares?.find(x => x.slug === slug); if (s) s.revokedAt = NOW; }
  for (const slug of patch.restoreShares ?? []) { const s = next.shares?.find(x => x.slug === slug); if (s) s.revokedAt = null; }
  for (const { id, decisions } of patch.reviewDecisions ?? []) { const r = next.weeklyReviews?.find(x => x.id === id); if (r) r.decisions = structuredClone(decisions); }
  for (const c of patch.restCheckins ?? []) next.restCheckins = [...(next.restCheckins ?? []).filter(x => x.day !== c.day), structuredClone(c)];
  if (patch.deleteRestCheckinDays) next.restCheckins = (next.restCheckins ?? []).filter(x => !patch.deleteRestCheckinDays!.includes(x.day));
  return next;
}

export function fixtureCustomExercise(): Exercise {
  return { id: "custom-curl", name: "My cable curl", primaryMuscle: "Biceps", secondaryMuscles: [],
    equipment: "cable", difficulty: "beginner", cues: ["Keep upper arms still."], tier: 2,
    mechanicalTension: "medium", stretchPosition: true, stabilityDemand: "low", fatigueRatio: "low",
    recommendedRepRange: { min: 8, max: 15 }, recommendedRIR: 2, notes: "Personal setup" };
}

/**
 * A lifter with a long history (#69): week 1 trained and week 2 started on meso-a, an older plan with a legacy
 * completed template, history rows that mirror plan slots plus 30 standalone rows (some with notes), and two share
 * links. Used to hold scoped connector reads to the full snapshot's answers.
 */
export function connectorFixture(start: (state: Snapshot) => Snapshot = s => s): Snapshot {
  const DAY = 86_400_000;
  let state = fixtureSnapshot(); completeThroughWeek(state, 1);
  state.mesocycles[0].completedWorkouts![0].exercises[0].repsInReserve = 2;
  state = start(state);
  const old: Mesocycle = { ...fixtureMesocycle(), id: "meso-old", name: "Older block", active: false, createdAt: NOW - 90 * DAY, completedWorkouts: [],
    workouts: [{ ...fixtureWorkout("legacy-a"), completed: true, completedAt: NOW - 70 * DAY - 7,
      exercises: [{ exerciseId: "bb-flat-bench", targetSets: 3, targetReps: 8, sets: [{ weight: 50, reps: 8, completed: true }] }] }] };
  state.mesocycles.push(old);
  const logged = (exerciseId: string, weight: number) => [{ exerciseId, targetSets: 3, targetReps: 10, sets: [{ weight, reps: 10, completed: true }, { weight, reps: 9, completed: true }] }];
  state.history.push({ id: "mirror-a", mesocycleId: "meso-a", name: "Push", dayOfWeek: 1, completed: true, startedAt: NOW - 3_600_000, completedAt: NOW - 1000, exercises: logged("bb-flat-bench", 60) });
  for (let i = 1; i <= 30; i++) {
    const mesocycleId = i % 3 === 0 ? null : i % 3 === 1 ? "meso-a" : "meso-old";
    state.history.push({ id: `h-${i}`, mesocycleId, name: i % 2 ? "Push" : "Pull", dayOfWeek: i % 7, completed: true,
      startedAt: NOW - i * DAY - 3_600_000, completedAt: NOW - i * DAY, exercises: logged(i % 2 ? "bb-flat-bench" : "lat-pulldown", 40 + i),
      ...(i % 4 === 0 ? { feedback: { jointIssues: "none" as const, notes: `Note ${i}` } } : i % 5 === 0 ? { feedback: { jointIssues: "mild" as const } } : {}) });
  }
  state.history.sort((a, b) => (b.completedAt ?? 0) - (a.completedAt ?? 0));
  state.shares = [{ slug: "ShareLinkNew1", mesocycleId: "meso-a", createdAt: NOW - DAY, revokedAt: null },
    { slug: "ShareLinkOld1", mesocycleId: "meso-old", createdAt: NOW - 60 * DAY, revokedAt: NOW - 30 * DAY }];
  const why = { title: "t", rationale: "r" };
  state.weeklyReviews = [
    { id: FIXTURE_REVIEW_ID, mesocycleId: "meso-a", week: 1, summary: "Week one.", createdAt: NOW - DAY, decisions: { "2": "dismissed" }, proposals: [
      { type: "set_sets", workoutId: "workout-a", exerciseId: "bb-flat-bench", targetSets: 5, ...why },
      { type: "swap_exercise", workoutId: "workout-b", exerciseId: "lat-pulldown", newExerciseId: "close-grip-pulldown", ...why },
      { type: "deload_now", ...why }] },
    { id: OLD_REVIEW_ID, mesocycleId: "meso-old", week: 1, summary: "An older plan.", createdAt: NOW - 70 * DAY, decisions: {},
      proposals: [{ type: "set_sets", workoutId: "legacy-a", exerciseId: "bb-flat-bench", targetSets: 4, ...why }] },
  ];
  return state;
}
