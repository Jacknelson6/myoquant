import { getExerciseById } from "./exercises.ts";
import { weekState, type WeekState } from "./home-summary.ts";
import { automaticLandmarks, effectiveLandmarks } from "./training/landmarks.ts";
import type { Mesocycle, MuscleGroup, RestCheckin, UserProfile, VolumeLandmarks } from "./training/types.ts";

/**
 * Derived values shared by every screen. Each remembers its last inputs (by identity: the store makes new objects
 * only when data changes) and returns the same result until one of them changes. So a value is computed once per
 * change, however many components read it, and a component that memoizes on it never re-renders for nothing.
 */
function lastResult<A extends unknown[], R>(fn: (...args: A) => R): ((...args: A) => R) & { clear(): void } {
  let last: { args: A; result: R } | null = null;
  const read = (...args: A): R => {
    if (last && last.args.length === args.length && last.args.every((a, i) => Object.is(a, args[i]))) return last.result;
    const result = fn(...args);
    last = { args, result };
    return result;
  };
  return Object.assign(read, { clear: () => { last = null; } });
}

type Landmarks = Record<MuscleGroup, VolumeLandmarks>;

/** The landmarks the coach uses right now (see effectiveLandmarks). Null before the profile exists. */
export const effectiveLandmarksOf = lastResult((profile: UserProfile | null, mesocycles: Mesocycle[], restCheckins?: readonly RestCheckin[]): Landmarks | null =>
  profile ? effectiveLandmarks({ profile, mesocycles, lookup: getExerciseById, restCheckins }) : null);

/** Experience defaults plus the learned Limit, before overrides and the eating phase. */
export const automaticLandmarksOf = lastResult((profile: UserProfile | null, mesocycles: Mesocycle[], restCheckins?: readonly RestCheckin[]): Landmarks | null =>
  profile ? automaticLandmarks({ profile, mesocycles, lookup: getExerciseById, restCheckins }) : null);

/**
 * The plan's week state, recomputed when the plan changes or the local day rolls over. `cacheDay` (the local day key)
 * is only a cache key: it makes the memo miss after midnight; the state itself reads `now`.
 */
export const weekStateOf = lastResult((meso: Mesocycle, cacheDay: string, now: number = Date.now()): WeekState => {
  void cacheDay;
  return weekState(meso, now);
});

/** Forget every remembered value (sign-out wipes the data they were computed from). */
export function clearDerived() {
  effectiveLandmarksOf.clear();
  automaticLandmarksOf.clear();
  weekStateOf.clear();
}
