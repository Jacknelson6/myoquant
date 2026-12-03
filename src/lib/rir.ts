/**
 * Reps left in the tank, per week (Scientific Principles of Hypertrophy Training, pp. 92-93, 122, 341, 345).
 *
 * Accumulation weeks count down from 4 left (3 in blocks of 3 or fewer hard weeks) to 0 in the
 * last hard week, spread evenly and rounded half down; the last week of the block is the deload.
 *   6-week block: 4, 3, 2, 1, 0, deload
 *   5-week block: 4, 3, 1, 0, deload
 *   4-week block: 3, 1, 0, deload
 * Beginners never go below 2 left.
 */
import type { TrainingAge } from "./training/types.ts";

export const DELOAD_RIR = 8;
export const BEGINNER_RIR_FLOOR = 2;

const roundHalfDown = (x: number) => Math.max(0, Math.ceil(x - 0.5));

/** Reps-left targets for the hard weeks of a block (deload excluded). */
export function accumulationRIR(accumulationWeeks: number, trainingAge: TrainingAge = "intermediate"): number[] {
  const n = Math.max(1, Math.floor(accumulationWeeks));
  const start = Math.min(4, n);
  const schedule = n === 1 ? [0] : Array.from({ length: n }, (_, i) => roundHalfDown(start * (1 - i / (n - 1))));
  return trainingAge === "beginner" ? schedule.map(v => Math.max(BEGINNER_RIR_FLOOR, v)) : schedule;
}

/**
 * Reps-left target for a week of the block.
 * @param weekNumber 1-indexed week
 * @param totalWeeks total weeks including the deload
 * @param trainingAge beginners never go below 2 left (default intermediate)
 */
export function getRIRForWeek(weekNumber: number, totalWeeks: number, trainingAge: TrainingAge = "intermediate"): number {
  if (isDeloadWeek(weekNumber, totalWeeks)) return DELOAD_RIR;
  const schedule = accumulationRIR(totalWeeks - 1, trainingAge);
  return schedule[Math.min(Math.max(weekNumber, 1), schedule.length) - 1];
}

/** Short label for display (e.g. "3 RIR"). */
export function getRIRLabel(weekNumber: number, totalWeeks: number, trainingAge: TrainingAge = "intermediate"): string {
  return `${getRIRForWeek(weekNumber, totalWeeks, trainingAge)} RIR`;
}

export function isDeloadWeek(weekNumber: number, totalWeeks: number): boolean {
  return weekNumber === totalWeeks;
}

/** Every week's target for a block, deload included. */
export function getMesocycleRIRProgression(totalWeeks: number, trainingAge: TrainingAge = "intermediate"): number[] {
  return Array.from({ length: totalWeeks }, (_, i) => getRIRForWeek(i + 1, totalWeeks, trainingAge));
}
