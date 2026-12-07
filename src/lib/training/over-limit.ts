import { ALL_MUSCLE_GROUPS, type Exercise, type Mesocycle, type MuscleGroup, type VolumeLandmarks } from "./types.ts";
import { recalculateRamp } from "../volume-calc.ts";

/**
 * The one over-limit rule (#82, spec #81, ADR 0002). When a change would put a muscle over its Limit (MRV) the lifter
 * is asked "Recovering well?" instead of being refused. Yes keeps the change and marks good recovery for that muscle
 * and week on the plan (Mesocycle.goodRecoveryWeeks); No trims the extra sets back to the Limit with a one-line note.
 * The plan editor, the weekly review card and the AI connector (prepareChange) all decide with this module.
 */
export const RECOVERING_WELL = "Recovering well?";

/** How the trim note starts. Lifter-facing copy says "limit" in lower case mid-sentence, as the rest of the app does. */
export const TRIM_NOTE_START = "Trimmed to your limit";

/** One muscle over its Limit: its weighted sets for the week, the Limit and how far over. */
export interface MuscleOver { muscle: MuscleGroup; sets: number; limit: number; over: number }
/** A good-recovery mark: the lifter said Yes, recovering well, to going over the Limit for this muscle in this week. */
export interface GoodRecoveryMark { muscle: MuscleGroup; week: number }

type Lookup = (id: string) => Pick<Exercise, "primaryMuscle" | "secondaryMuscles"> | undefined;
type PlannedExercise = { exerciseId: string; targetSets: number };
type PlannedWorkout<E extends PlannedExercise> = { id: string; exercises: E[] };

/** Weighted sets per muscle for a week: a primary muscle counts each set, a secondary muscle half. */
export function weekVolume(workouts: PlannedWorkout<PlannedExercise>[], lookup: Lookup): Record<MuscleGroup, number> {
  const volume = Object.fromEntries(ALL_MUSCLE_GROUPS.map(m => [m, 0])) as Record<MuscleGroup, number>;
  for (const w of workouts) for (const e of w.exercises) {
    const ex = lookup(e.exerciseId);
    if (!ex) continue;
    volume[ex.primaryMuscle] += e.targetSets;
    for (const m of ex.secondaryMuscles) volume[m] += e.targetSets * 0.5;
  }
  return volume;
}

const overOf = (volume: Record<MuscleGroup, number>, limits: Record<MuscleGroup, VolumeLandmarks>): MuscleOver[] =>
  ALL_MUSCLE_GROUPS.filter(m => limits[m] && volume[m] > limits[m].mrv)
    .map(m => ({ muscle: m, sets: volume[m], limit: limits[m].mrv, over: volume[m] - limits[m].mrv }));

const list = (items: string[]) => items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;

/**
 * The muscles a proposed week puts over their Limit and the trimmed week that fits, or null when every muscle is
 * within its Limit. Trimming takes one set at a time from the muscle's own exercises (then exercises that train it
 * as a secondary muscle), sets that were added versus `before` first, never below one set per exercise and never in
 * a `fixed` workout (a completed slot).
 */
export function checkOverLimit<E extends PlannedExercise, W extends PlannedWorkout<E>>(workouts: W[], limits: Record<MuscleGroup, VolumeLandmarks>,
  lookup: Lookup, opts: { before?: PlannedWorkout<PlannedExercise>[]; fixed?: (workoutId: string) => boolean } = {}): { over: MuscleOver[]; trimmed: W[]; note: string } | null {
  const before = opts.before ?? [];
  const over = overOf(weekVolume(workouts, lookup), limits);
  if (!over.length) return null;
  const trimmed = workouts.map(w => ({ ...w, exercises: w.exercises.map(e => ({ ...e })) }));
  const had = (workoutId: string, exerciseId: string) =>
    before.find(w => w.id === workoutId)?.exercises.find(e => e.exerciseId === exerciseId)?.targetSets ?? 0;
  for (;;) {
    const still = overOf(weekVolume(trimmed, lookup), limits).sort((a, b) => b.over - a.over)[0];
    if (!still) break;
    const slots = trimmed.flatMap((w, wi) => w.exercises.map((e, ei) => ({ w, e, order: wi * 1000 + ei })))
      .filter(s => s.e.targetSets > 1 && !opts.fixed?.(s.w.id));
    const own = slots.filter(s => lookup(s.e.exerciseId)?.primaryMuscle === still.muscle);
    const pool = own.length ? own : slots.filter(s => lookup(s.e.exerciseId)?.secondaryMuscles.includes(still.muscle));
    if (!pool.length) break;
    const added = (s: typeof pool[number]) => s.e.targetSets - had(s.w.id, s.e.exerciseId);
    pool.sort((a, b) => added(b) - added(a) || b.e.targetSets - a.e.targetSets || b.order - a.order);
    pool[0].e.targetSets -= 1;
  }
  const after = weekVolume(trimmed, lookup);
  const note = `${TRIM_NOTE_START}: ${list(over.map(o => `${o.muscle} ${o.sets} to ${after[o.muscle]} sets`))}.`;
  return { over, trimmed, note };
}

/**
 * The plan editor's version for one muscle's block ramp: over when the peak week is above the Limit, trimmed by
 * bringing the peak down to the Limit (start and deload stay). Null when the peak fits. With `before` (the ramp the
 * step started from) it is also null when no week gained sets: every step up that leaves the peak over asks, as
 * checkOverLimit asks for any week edit that leaves a muscle over, while a step down never asks.
 */
export function checkRampOverLimit(progression: number[], limit: number, before?: number[]): { over: number; trimmed: number[]; note: string } | null {
  if (progression.length < 2) return null;
  const start = progression[0], peak = progression[progression.length - 2], deload = progression[progression.length - 1];
  if (peak <= limit) return null;
  if (before && !progression.some((sets, i) => sets > (before[i] ?? 0))) return null;
  return { over: peak - limit, trimmed: recalculateRamp(Math.min(start, limit), limit, deload, progression.length),
    note: `Trimmed your peak to your limit of ${limit} sets.` };
}

/** Every good-recovery mark on a plan, oldest first. The learned Limit (#85) reads these as up signals. */
export const goodRecoveryWeeks = (meso: Pick<Mesocycle, "goodRecoveryWeeks">): GoodRecoveryMark[] => meso.goodRecoveryWeeks ?? [];

/** True when the lifter said Yes, recovering well, for this muscle in this week of the plan. */
export const recoveredWell = (meso: Pick<Mesocycle, "goodRecoveryWeeks">, muscle: MuscleGroup, week: number) =>
  goodRecoveryWeeks(meso).some(m => m.muscle === muscle && m.week === week);

/** The plan's marks with these muscles added for a week (no duplicates). */
export function withGoodRecovery(meso: Pick<Mesocycle, "goodRecoveryWeeks">, muscles: MuscleGroup[], week: number): GoodRecoveryMark[] {
  const marks = [...goodRecoveryWeeks(meso)];
  for (const muscle of muscles) if (!marks.some(m => m.muscle === muscle && m.week === week)) marks.push({ muscle, week });
  return marks;
}
