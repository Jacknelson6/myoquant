// Pure rules for the per-exercise "Rep range and weight step" editor (no React, no store).
// The engine already reads WorkoutExercise.repRange and loadStep; this is what writes them.
import type { Mesocycle, RepBand, WeightUnit, Workout, WorkoutExercise, WorkoutSet } from "../../lib/training/types.ts";
import { REP_BANDS, retargetRemaining, type RepRange } from "../../lib/training/engine/progression.ts";

export const REP_RANGE_FLOOR = 3;
export const REP_RANGE_CEILING = 40;

export const BAND_CHOICES: { value: RepBand; label: string }[] = [
  { value: "heavy", label: "5 to 10 heavy" },
  { value: "moderate", label: "10 to 20 moderate" },
  { value: "light", label: "20 to 30 light" },
];

/** The weight jumps offered in each unit, smallest first. */
export const WEIGHT_STEP_CHOICES: Record<WeightUnit, number[]> = {
  kg: [0.5, 1, 1.25, 2, 2.5, 5],
  lbs: [1, 2.5, 5, 10],
};

/** Whole reps between 3 and 40 with min below max. Garbage in (NaN, swapped, equal) still gives a valid range. */
export function constrainRepRange(range: RepRange): RepRange {
  const whole = (n: number, fallback: number) => (Number.isFinite(n) ? Math.round(n) : fallback);
  const clamp = (n: number) => Math.min(REP_RANGE_CEILING, Math.max(REP_RANGE_FLOOR, n));
  let min = clamp(whole(range.min, REP_RANGE_FLOOR));
  let max = clamp(whole(range.max, REP_RANGE_CEILING));
  if (min >= max) {
    if (min >= REP_RANGE_CEILING) min = REP_RANGE_CEILING - 1;
    max = min + 1;
  }
  return { min, max };
}

/** The band a range matches exactly, or "custom". */
export function bandOfRange(range: RepRange): RepBand | "custom" {
  const hit = (Object.keys(REP_BANDS) as RepBand[]).find((b) => REP_BANDS[b].min === range.min && REP_BANDS[b].max === range.max);
  return hit ?? "custom";
}

/** Move one choice up (+1) or down (-1) from `current`, even when `current` is not itself a choice. Stops at the ends. */
export function stepChoice(choices: number[], current: number, dir: 1 | -1): number {
  if (dir > 0) return choices.find((c) => c > current) ?? choices[choices.length - 1];
  return [...choices].reverse().find((c) => c < current) ?? choices[0];
}

export interface ExerciseOverride {
  /** A new rep range, `null` to go back to the exercise's band, or leave out to keep what is there. */
  repRange?: RepRange | null;
  /** A new weight step, `null` to go back to the default for the equipment, or leave out to keep what is there. */
  loadStep?: number | null;
}

function overrideOn(ex: WorkoutExercise, o: ExerciseOverride): WorkoutExercise {
  const next = { ...ex };
  if (o.repRange === null) delete next.repRange;
  else if (o.repRange) next.repRange = constrainRepRange(o.repRange);
  if (o.loadStep === null) delete next.loadStep;
  else if (o.loadStep !== undefined && o.loadStep > 0) next.loadStep = o.loadStep;
  return next;
}

/**
 * The mesocycle with an exercise's rep range and weight step set on one Workout: the template and every
 * week override that holds the same exercise. Other exercises and workouts are untouched, and nothing already
 * logged changes (sessions are separate objects).
 */
export function applyExerciseOverride(meso: Mesocycle, workoutId: string, exerciseId: string, override: ExerciseOverride): Mesocycle {
  const onWorkout = (w: Workout): Workout =>
    w.id !== workoutId ? w : { ...w, exercises: w.exercises.map((ex) => (ex.exerciseId === exerciseId ? overrideOn(ex, override) : ex)) };
  const weekWorkouts = meso.weekWorkouts
    ? Object.fromEntries(Object.entries(meso.weekWorkouts).map(([week, ws]) => [week, ws.map(onWorkout)]))
    : meso.weekWorkouts;
  return { ...meso, workouts: meso.workouts.map(onWorkout), weekWorkouts };
}

/**
 * Targets for the sets still to do after the rep range changes mid-session.
 * With a logged set: re-project from the last one lifted (lighter sets where the new range needs it).
 * Before any set is logged: keep each set's weight and move its reps into the new range.
 * Values the lifter typed and logged sets are never touched.
 */
export function retargetForRange(input: {
  sets: WorkoutSet[];
  range: RepRange;
  step: number;
  isTyped: (setIdx: number, field: "w" | "r") => boolean;
}): { setIdx: number; patch: Partial<WorkoutSet> }[] {
  const { sets, range, step, isTyped } = input;
  let lastIdx = -1;
  sets.forEach((s, i) => { if (s.completed && s.reps > 0) lastIdx = i; });
  const open = sets.map((s, i) => ({ s, i })).filter(({ s, i }) => !s.completed && i > lastIdx);
  if (open.length === 0) return [];
  const targets = lastIdx >= 0
    ? retargetRemaining({
        logged: { weight: sets[lastIdx].weight, reps: sets[lastIdx].reps },
        loggedIdx: lastIdx,
        remaining: open.map(({ s, i }) => ({ idx: i, weight: s.weight, weightFixed: isTyped(i, "w") })),
        range,
        step,
      })
    : open.map(({ s, i }) => ({ idx: i, target: { weight: s.weight, reps: Math.min(range.max, Math.max(range.min, s.target?.reps ?? s.reps)) } }));
  return targets.map(({ idx, target }) => {
    const patch: Partial<WorkoutSet> = { target };
    if (!isTyped(idx, "w") && target.weight !== sets[idx].weight) patch.weight = target.weight;
    if (!isTyped(idx, "r")) patch.reps = target.reps;
    return { setIdx: idx, patch };
  });
}
