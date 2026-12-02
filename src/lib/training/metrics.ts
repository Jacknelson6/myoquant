/**
 * A set the user actually performed. Skipped sets are saved as completed with
 * 0 reps, so reps (not weight) separate real work from skips. Weight can be 0
 * for bodyweight moves or machines with no added load.
 */
export function isLoggedSet(set: { completed: boolean; reps: number }): boolean {
  return set.completed && set.reps > 0;
}

export function estimate1RM(weight: number, reps: number): number {
  if (weight <= 0 || reps <= 0) return 0;
  if (reps === 1) return weight;
  if (reps > 15) return estimate1RM(weight, 15);
  const epley = weight * (1 + reps / 30);
  const brzycki = weight * (36 / (37 - reps));
  return Math.round(((epley + brzycki) / 2) * 10) / 10;
}
