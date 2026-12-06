import type { Mesocycle, Workout } from "./types.ts";
import { getRIRForWeek } from "../rir.ts";

/** True when the lifter skipped this slot (it counts as closed, never as trained). */
export function isSlotSkipped(meso: Mesocycle, week: number, workoutId: string): boolean {
  return (meso.skippedWorkouts ?? []).some(s => s.week === week && s.workoutId === workoutId);
}

/** A slot is closed once it is trained or skipped. */
export function isSlotClosed(meso: Mesocycle, week: number, workoutId: string): boolean {
  return (meso.completedWorkouts ?? []).some(c => c.week === week && c.workoutId === workoutId) || isSlotSkipped(meso, week, workoutId);
}

/** First week with an open slot, even when history arrived out of order. */
export function currentTrainingWeek(meso: Mesocycle): number {
  for (let week = 1; week <= meso.durationWeeks; week++) {
    if (meso.workouts.some(w => !isSlotClosed(meso, week, w.id))) return week;
  }
  return meso.durationWeeks;
}

/** The week's Sessions that are still open (not trained, not skipped). */
export function openWorkoutsForWeek(meso: Mesocycle, week: number): Workout[] {
  return workoutsForWeek(meso, week).filter(w => !isSlotClosed(meso, week, w.id));
}

/**
 * Skip Sessions in one week: each named open slot closes as skipped (no record, no XP), so the plan moves on
 * once the week has no open slots. Trained, already skipped and unknown ids are ignored. Returns the field to
 * write with updateMesocycle.
 */
export function skipWorkouts(meso: Mesocycle, week: number, workoutIds: string[], now = Date.now()): Pick<Mesocycle, "skippedWorkouts"> {
  if (week < 1 || week > meso.durationWeeks) throw new Error("That week is not in this plan.");
  const open = new Set(openWorkoutsForWeek(meso, week).map(w => w.id));
  const added = [...new Set(workoutIds)].filter(id => open.has(id)).map(workoutId => ({ workoutId, week, skippedAt: now }));
  return { skippedWorkouts: [...(meso.skippedWorkouts ?? []), ...added] };
}

/** Highest week with a completed session, or 0 when nothing is trained yet. */
export function lastTrainedWeek(meso: Mesocycle): number {
  return (meso.completedWorkouts ?? []).reduce((max, r) => Math.max(max, r.week), 0);
}

export function isBlockComplete(meso: Mesocycle): boolean {
  return meso.workouts.length > 0 && Array.from({ length: meso.durationWeeks }, (_, i) => i + 1)
    .every(week => meso.workouts.every(w => isSlotClosed(meso, week, w.id)));
}

/** Overrides apply only to the named week. History never supplies plan targets. */
export function workoutsForWeek(meso: Mesocycle, week: number): Workout[] {
  return meso.weekWorkouts?.[String(week)] ?? meso.workouts;
}

export function plannedWorkout(meso: Mesocycle, workoutId: string, week: number): Workout {
  const template = workoutsForWeek(meso, week).find(w => w.id === workoutId);
  if (!template) throw new Error("Workout does not belong to this plan.");
  const deload = week === meso.durationWeeks;
  const last = [...(meso.completedWorkouts ?? [])].filter(c => c.workoutId === workoutId && c.week < week)
    .sort((a, b) => b.week - a.week)[0];
  return {
    ...template, completed: false, completedAt: undefined, feedback: undefined,
    isReview: undefined, targetWeek: week, mesocycleId: meso.id,
    exercises: template.exercises.map(ex => {
      const previous = last?.exercises.find(e => e.exerciseId === ex.exerciseId);
      const count = deload ? Math.max(1, Math.ceil(ex.targetSets / 2)) : ex.targetSets;
      return { ...ex, feedback: undefined, targetSets: count, targetRIR: getRIRForWeek(week, meso.durationWeeks),
        sets: Array.from({ length: count }, (_, i) => ({
          weight: ex.suggestedWeight ?? previous?.sets[i]?.weight ?? previous?.sets.at(-1)?.weight ?? 0,
          reps: deload ? Math.max(1, ex.targetReps - 4) : ex.targetReps, completed: false,
        })),
      };
    }),
  };
}

/** Shortest block an early deload may leave: two training weeks plus the deload. */
export const MIN_DELOAD_BLOCK_WEEKS = 3;

/** True when `deloadNow(meso, deloadWeek)` would succeed. */
export function canDeloadAt(meso: Mesocycle, deloadWeek: number): boolean {
  return deloadWeek >= MIN_DELOAD_BLOCK_WEEKS && deloadWeek < meso.durationWeeks;
}

/**
 * Moves the deload earlier so `deloadWeek` becomes the block's last week.
 * Drops only the overrides after it. The deload week keeps its own override (for example an applied swap); plannedWorkout halves it.
 * Completed history is never touched. Throws when the block would be too short or the deload is not earlier.
 */
export function deloadNow(meso: Mesocycle, deloadWeek: number): Mesocycle {
  if (deloadWeek < MIN_DELOAD_BLOCK_WEEKS) throw new Error("deload_too_early");
  if (deloadWeek >= meso.durationWeeks) throw new Error("deload_not_earlier");
  const weekWorkouts = Object.fromEntries(Object.entries(meso.weekWorkouts ?? {}).filter(([k]) => Number(k) <= deloadWeek));
  return { ...meso, durationWeeks: deloadWeek, weekWorkouts };
}
