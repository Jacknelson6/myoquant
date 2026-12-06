import type { Goal, TrainingGoal, UserProfile } from "./types.ts";

/**
 * The lifter's ranked goals (Settings > Profile > Goal). `goals` is the ordered list (1 to 4, most important first);
 * `goal` stays the single engine goal every older reader uses (training engine, cloud column, MCP). It is the first
 * ranked goal the engine knows; "fat-loss" has no engine mode of its own, so a list led by it falls through to the
 * next ranked goal, or to maintenance when fat loss is the only pick.
 */
export const GOAL_OPTIONS: readonly TrainingGoal[] = ["hypertrophy", "strength", "fat-loss", "maintenance"];
export const MAX_GOALS = GOAL_OPTIONS.length;

export const GOAL_LABELS: Record<TrainingGoal, string> = {
  hypertrophy: "Build muscle",
  strength: "Get stronger",
  "fat-loss": "Lose fat",
  maintenance: "Stay healthy",
};

const ENGINE_GOALS: readonly Goal[] = ["hypertrophy", "strength", "maintenance"];
const isTrainingGoal = (v: unknown): v is TrainingGoal => typeof v === "string" && (GOAL_OPTIONS as readonly string[]).includes(v);
const isEngineGoal = (v: unknown): v is Goal => typeof v === "string" && (ENGINE_GOALS as readonly string[]).includes(v);

/** A clean ranked list from untrusted input: known goals only, no repeats, at most 4. Empty falls back to [fallback]. */
export function cleanGoals(value: unknown, fallback: Goal = "hypertrophy"): TrainingGoal[] {
  const list = Array.isArray(value) ? [...new Set(value.filter(isTrainingGoal))].slice(0, MAX_GOALS) : [];
  return list.length ? list : [isEngineGoal(fallback) ? fallback : "hypertrophy"];
}

/** The engine goal for a ranked list: the first goal the engine knows, else maintenance. */
export function engineGoal(goals: readonly TrainingGoal[]): Goal {
  return goals.find(isEngineGoal) ?? "maintenance";
}

/** The ranked goals of a profile. Profiles saved before the list existed read as [goal]. */
export function goalsOf(profile: Pick<UserProfile, "goal" | "goals"> | null | undefined): TrainingGoal[] {
  if (!profile) return ["hypertrophy"];
  // A list whose engine goal disagrees with `goal` is stale (an older client or agent changed only `goal`).
  if (profile.goals?.length && engineGoal(cleanGoals(profile.goals, profile.goal)) === profile.goal) return cleanGoals(profile.goals, profile.goal);
  return [isEngineGoal(profile.goal) ? profile.goal : "hypertrophy"];
}

/** Both fields for a new ranked list, so `goal` never drifts from `goals`. */
export function withGoals(value: unknown, fallback?: Goal): { goals: TrainingGoal[]; goal: Goal } {
  const goals = cleanGoals(value, fallback);
  return { goals, goal: engineGoal(goals) };
}

/** A single-goal change from an older reader: the new goal moves to the top, the rest keep their order. */
export function promoteGoal(goals: readonly TrainingGoal[], goal: Goal): TrainingGoal[] {
  return [goal, ...goals.filter((g) => g !== goal)].slice(0, MAX_GOALS);
}

/** "Build muscle, then Get stronger, then Lose fat" for prompts. */
export const goalsSentence = (goals: readonly TrainingGoal[]): string =>
  goals.map((g) => GOAL_LABELS[g].toLowerCase()).join(", then ");

/** Persisted-store migration (store version 2): a saved profile without ranked goals gets goals = [goal]. */
export function migrateProfileGoals<T>(persisted: T): T {
  const state = persisted as { profile?: UserProfile | null } | null | undefined;
  if (!state?.profile || typeof state.profile !== "object") return persisted;
  return { ...state, profile: { ...state.profile, goals: goalsOf(state.profile) } } as T;
}
