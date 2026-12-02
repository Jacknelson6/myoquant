import type { Exercise, Mesocycle } from "../types.ts";
import { getExerciseById } from "../../exercises.ts";
import { proposalsFor } from "./volume.ts";

/**
 * Banner helper kept for the workout page. Delegates to the RP early-deload proposal
 * (more than half the trained muscles needed a recovery session in the last 2 weeks),
 * so it never fires on one bad day and respects dismissals.
 */
export function suggestEarlyDeload(
  meso: Mesocycle,
  week: number,
  lookup: (exerciseId: string) => Exercise | undefined = getExerciseById,
): { suggest: boolean; reason: string } {
  const proposal = proposalsFor({ meso, week, lookup }).find(p => p.kind === "early_deload");
  return proposal ? { suggest: true, reason: proposal.body } : { suggest: false, reason: "" };
}
