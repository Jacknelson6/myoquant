import { z } from "zod";
import type { Exercise, Mesocycle } from "../training/types.ts";
import type { Operation } from "../agents/schema.ts";
import { workoutsForWeek } from "../training/weeks.ts";
import type { ReviewProposal, WeeklyReview } from "./types.ts";

const why = { title: z.string().min(1).max(120), rationale: z.string().min(1).max(600) };
const proposal = z.discriminatedUnion("type", [
  z.object({ type: z.literal("set_sets"), workoutId: z.string().min(1), exerciseId: z.string().min(1), targetSets: z.number().int().min(1).max(10), ...why }).strict(),
  z.object({ type: z.literal("swap_exercise"), workoutId: z.string().min(1), exerciseId: z.string().min(1), newExerciseId: z.string().min(1), ...why }).strict(),
  z.object({ type: z.literal("deload_now"), ...why }).strict(),
]);
const review = z.object({ summary: z.string().min(1).max(1500), proposals: z.array(proposal).max(3) }).strict();

export function parseReviewOutput(raw: unknown): WeeklyReview {
  const parsed = review.safeParse(raw);
  if (!parsed.success) throw new Error("invalid_review");
  const clean = (t: string) => t.replace(/\s*\u2014\s*/g, ", ").replace(/\s+\u2013\s+/g, ", ");
  const d = parsed.data;
  return { summary: clean(d.summary), proposals: d.proposals.map(p => ({ ...p, title: clean(p.title), rationale: clean(p.rationale) })) };
}

export function proposalToOperation(meso: Mesocycle, week: number, p: ReviewProposal,
  lookup: (id: string) => Exercise | undefined): Operation | { kind: "deload_now" } {
  if (p.type === "deload_now") return { kind: "deload_now" };
  if (p.type === "swap_exercise") {
    if (!lookup(p.newExerciseId)) throw new Error("unknown_exercise");
    if (p.newExerciseId === p.exerciseId) throw new Error("invalid_swap");
    const target = workoutsForWeek(meso, week).find(w => w.id === p.workoutId);
    if (target?.exercises.some(e => e.exerciseId === p.newExerciseId)) throw new Error("invalid_swap");
  }
  let matched = false;
  const op: Operation = {
    action: "edit_week", mesocycleId: meso.id, week,
    workouts: workoutsForWeek(meso, week).map(w => ({ id: w.id, name: w.name, dayOfWeek: w.dayOfWeek,
      exercises: w.exercises.map(e => {
        const hit = w.id === p.workoutId && e.exerciseId === p.exerciseId;
        if (hit) {
          matched = true;
          if (p.type === "set_sets" && p.targetSets === e.targetSets) throw new Error("no_change");
        }
        return { exerciseId: hit && p.type === "swap_exercise" ? p.newExerciseId : e.exerciseId,
          targetSets: hit && p.type === "set_sets" ? p.targetSets : e.targetSets, targetReps: e.targetReps,
          ...(e.suggestedWeight !== undefined && !(hit && p.type === "swap_exercise") ? { suggestedWeight: e.suggestedWeight } : {}) };
      }) })),
  };
  if (!matched) throw new Error("unknown_target");
  return op;
}
