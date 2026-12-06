import type { Mesocycle, Workout } from "./types.ts";
import { copyMesocycle } from "./plan.ts";
import { currentTrainingWeek, isBlockComplete, openWorkoutsForWeek, skipWorkouts } from "./weeks.ts";

/**
 * The plan menu's rules (skip this week, duplicate, end, rename, delete), shared by the app's plan menu and store and
 * by the AI connector (ADR 0002), so the same plan and input give the same answer on both surfaces.
 */

/** Why a plan action is refused: a stable code for the connector and a plain sentence for the lifter. */
export type PlanRefusalCode = "workout_in_progress" | "plan_not_active" | "plan_complete" | "nothing_to_skip" | "workout_not_open" | "plan_has_sessions";
export interface PlanRefusal { code: PlanRefusalCode; reason: string }

/** What the rules need besides the plan: the in-progress workout and the lifter's plans (to find its owner). */
export interface PlanMenuContext {
  activeWorkout: Workout | null | undefined;
  mesocycles: Mesocycle[];
  /** Finished workouts, when the caller has them: a history row on the plan counts as a logged session too. */
  history?: { mesocycleId?: string | null }[];
}

/** A workout in progress (not a finished one open for review) belongs to the plan it was started on. */
export function workoutInProgressOn(ctx: PlanMenuContext, mesocycleId: string): boolean {
  const w = ctx.activeWorkout;
  if (!w || w.isReview) return false;
  return (w.mesocycleId ?? ctx.mesocycles.find((m) => m.active)?.id) === mesocycleId;
}

/** A plan with a logged session keeps it: it can be ended, never deleted. */
export const hasLoggedSessions = (meso: Mesocycle, ctx?: Pick<PlanMenuContext, "history">): boolean =>
  !!meso.completedWorkouts?.length || !!ctx?.history?.some((h) => h.mesocycleId === meso.id);

const busy = (verb: string): PlanRefusal => ({ code: "workout_in_progress", reason: `You have a workout in progress. Finish or discard it before you ${verb} this plan.` });

/** Skip this week: an active, unfinished plan with open workouts this week and no workout of its own in progress. */
export function skipBlocker(meso: Mesocycle, ctx: PlanMenuContext): PlanRefusal | null {
  if (!meso.active) return { code: "plan_not_active", reason: "Only the active plan can skip a week." };
  if (isBlockComplete(meso)) return { code: "plan_complete", reason: "This plan is complete. There is no week left to skip." };
  if (!openWorkoutsForWeek(meso, currentTrainingWeek(meso)).length) return { code: "nothing_to_skip", reason: "This week has no open workouts to skip." };
  if (workoutInProgressOn(ctx, meso.id)) return busy("skip a week of");
  return null;
}

/** End plan: the active plan, unless a workout from it is in progress. History is kept. */
export function endBlocker(meso: Mesocycle, ctx: PlanMenuContext): PlanRefusal | null {
  if (!meso.active) return { code: "plan_not_active", reason: "This plan is not active, so there is nothing to end." };
  if (workoutInProgressOn(ctx, meso.id)) return busy("end");
  return null;
}

/** Delete plan: only a plan with no logged sessions, and not while a workout from it is in progress. */
export function deleteBlocker(meso: Mesocycle, ctx: PlanMenuContext): PlanRefusal | null {
  if (workoutInProgressOn(ctx, meso.id)) return busy("delete");
  if (hasLoggedSessions(meso, ctx)) return { code: "plan_has_sessions", reason: "This plan has logged sessions, so it can only be ended. Ending keeps its history." };
  return null;
}

/**
 * Skip this week: closes the named open workouts of the current week (all of them by default) as skipped.
 * Returns the week, the workouts skipped and the field to write, or a refusal.
 */
export function skipThisWeek(meso: Mesocycle, ctx: PlanMenuContext, workoutIds?: string[], now = Date.now()):
  { ok: true; week: number; skipped: Workout[]; fields: Pick<Mesocycle, "skippedWorkouts"> } | { ok: false; refusal: PlanRefusal } {
  const blocked = skipBlocker(meso, ctx);
  if (blocked) return { ok: false, refusal: blocked };
  const week = currentTrainingWeek(meso);
  const open = openWorkoutsForWeek(meso, week);
  const ids = workoutIds ?? open.map((w) => w.id);
  if (!ids.length || ids.some((id) => !open.some((w) => w.id === id))) {
    return { ok: false, refusal: { code: "workout_not_open", reason: `Choose workouts that are still open in week ${week}.` } };
  }
  return { ok: true, week, skipped: open.filter((w) => ids.includes(w.id)), fields: skipWorkouts(meso, week, ids, now) };
}

/** Duplicate plan: an inactive copy under a new name with no logged sessions (the heaviest loads carry over). */
export function duplicatePlan(meso: Mesocycle, name: string, input: { id?: string; createdAt?: number } = {}): Mesocycle {
  return { ...copyMesocycle(meso, input), name: name.trim(), active: false };
}
