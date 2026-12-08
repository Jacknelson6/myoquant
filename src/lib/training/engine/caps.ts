// Set caps: how many sets one exercise, and one session, can usefully hold for a muscle.
// RP adds volume by adding sets until an exercise is "full", then adds another exercise rather than
// stacking more sets on the same one (SoHT 100-101). Owner decision 2026-12-04: no exercise goes past
// 5 sets, and only small muscles get 5; big muscles stop at 4. A muscle gets at most 10 sets in one session.
import type { MuscleGroup, Workout } from "../types.ts";

const SMALL_MUSCLES: ReadonlySet<MuscleGroup> = new Set<MuscleGroup>(["Shoulders", "Biceps", "Triceps", "Calves", "Abs"]);

export const MAX_SETS_PER_SESSION = 10;

/** Most sets one exercise gets in a session: 5 for small muscles, 4 for big ones (and unknown muscles). */
export function maxSetsPerExercise(muscle: MuscleGroup | undefined): number {
  return muscle && SMALL_MUSCLES.has(muscle) ? 5 : 4;
}

/** Most sets a muscle can get in one session with this many exercises for it. */
export function sessionCapacity(muscle: MuscleGroup, exerciseCount: number): number {
  return Math.min(MAX_SETS_PER_SESSION, exerciseCount * maxSetsPerExercise(muscle));
}

/** Most sets a muscle can get in a week of these workouts. */
export function weeklyCapacity(workouts: Workout[], muscle: MuscleGroup, muscleOf: (exerciseId: string) => MuscleGroup | undefined): number {
  let total = 0;
  for (const w of workouts) {
    const count = w.exercises.filter(e => muscleOf(e.exerciseId) === muscle).length;
    if (count > 0) total += sessionCapacity(muscle, count);
  }
  return total;
}

/**
 * Splits `total` across slots as evenly as possible without passing any slot's cap; what one slot cannot hold
 * goes to the others. Earlier slots take the remainder. Returns one count per slot (the sum may be below
 * `total` when every slot is full).
 */
export function splitAcross(total: number, caps: number[]): number[] {
  // One set at a time to the open slot with the fewest sets (earliest on a tie): even, and stays even when
  // a slot fills early. Totals are small (weekly sets), so this is cheap.
  const out = caps.map(() => 0);
  for (let left = Math.max(0, Math.round(total)); left > 0; left--) {
    let pick = -1;
    caps.forEach((cap, i) => { if (out[i] < cap && (pick < 0 || out[i] < out[pick])) pick = i; });
    if (pick < 0) break;
    out[pick]++;
  }
  return out;
}

/**
 * Splits `total` across slots starting from a planned shape (`base`, e.g. each exercise's planned sets), so the
 * week a lifter built runs as built. Sets past the plan go one at a time to the open slot with the fewest
 * (earliest on a tie); a total under the plan comes off the slot with the most (latest on a tie). No slot passes
 * its cap, and with `groups` (slot to group, e.g. exercise to session) no group passes its group cap. With an even
 * base and no groups this gives the same result as `splitAcross`.
 */
export function splitFrom(total: number, base: number[], caps: number[], groups?: { of: number[]; caps: number[] }): number[] {
  const out = caps.map((cap, i) => Math.max(0, Math.min(cap, Math.round(base[i] ?? 0))));
  const groupSum = (g: number) => out.reduce((sum, n, i) => (groups!.of[i] === g ? sum + n : sum), 0);
  const groupOpen = (i: number) => !groups || groupSum(groups.of[i]) < (groups.caps[groups.of[i]] ?? Infinity);
  const takeOne = (pred: (i: number) => boolean) => {
    let pick = -1;
    out.forEach((n, i) => { if (n > 0 && pred(i) && (pick < 0 || n >= out[pick])) pick = i; });
    if (pick >= 0) out[pick]--;
    return pick >= 0;
  };
  // A planned shape past a group's cap is trimmed first, from that group's biggest slot.
  if (groups) groups.caps.forEach((cap, g) => { while (groupSum(g) > cap && takeOne((i) => groups.of[i] === g)); });
  const target = Math.max(0, Math.round(total));
  let sum = out.reduce((a, b) => a + b, 0);
  while (sum < target) {
    let pick = -1;
    caps.forEach((cap, i) => { if (out[i] < cap && groupOpen(i) && (pick < 0 || out[i] < out[pick])) pick = i; });
    if (pick < 0) break;
    out[pick]++; sum++;
  }
  while (sum > target && takeOne(() => true)) sum--;
  return out;
}
