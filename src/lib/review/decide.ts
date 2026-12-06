// The review card's rules for Ember's weekly suggestions, shared by the app's review card and the connector's
// decide_review_suggestion (ADR 0002): which suggestions the card shows, and what applying or dismissing one does.
// Both surfaces run the decision through prepareChange (src/lib/agents/domain.ts), which calls decideSuggestion here.
import type { Exercise, Mesocycle } from "../training/types.ts";
import type { Operation } from "../agents/schema.ts";
import { AgentError } from "../agents/types.ts";
import { isDeloadWeek } from "../rir.ts";
import { canDeloadAt, deloadNow, workoutsForWeek } from "../training/weeks.ts";
import { proposalToOperation } from "./proposals.ts";
import type { ReviewProposal } from "./types.ts";

export type Decision = "applied" | "dismissed";
export type DecisionChoice = "apply" | "dismiss";
/** What a decision needs of a stored review. decisions are keyed by the proposal's index in the stored list. */
export interface DecidableReview { mesocycleId: string; week: number; proposals: ReviewProposal[]; decisions: Record<string, Decision> }

/** Most recent fully completed week that is not the deload week, or null. */
export function reviewableWeek(meso: Mesocycle): number | null {
  for (let w = meso.durationWeeks; w >= 1; w--) {
    if (isDeloadWeek(w, meso.durationWeeks)) continue;
    const slots = workoutsForWeek(meso, w);
    const done = (meso.completedWorkouts ?? []).filter(r => r.week === w);
    if (slots.length && slots.every(s => done.some(r => r.workoutId === s.id))) return w;
  }
  return null;
}

/** Proposals apply to week + 1. When that is the deload or past the block, undecided proposals are not actionable.
 * deload_now is also hidden when deloadNow would refuse it (the block would be under 3 weeks).
 * Decided proposals always stay visible, so an applied deload_now (which shortens the block) still shows "Applied".
 * Each entry keeps its index in the stored list: decisions are keyed by that index. */
export function visibleProposals(meso: Mesocycle, week: number, proposals: ReviewProposal[],
  decisions: Record<string, unknown> = {}): { proposal: ReviewProposal; index: number }[] {
  const actionable = week + 1 < meso.durationWeeks;
  const shown = proposals.map((proposal, index) => ({ proposal, index })).filter(({ proposal, index }) =>
    decisions[index] !== undefined ||
    (actionable && (proposal.type !== "deload_now" || canDeloadAt(meso, week + 1))));
  // A deload that is still on the table (shown and not dismissed) wins: an undecided
  // "add sets" suggestion would contradict it, so it is not offered alongside.
  const deloading = shown.some(({ proposal, index }) => proposal.type === "deload_now" && decisions[index] !== "dismissed");
  if (!deloading) return shown;
  const baseline = workoutsForWeek(meso, week + 1);
  return shown.filter(({ proposal: p, index }) => {
    if (decisions[index] !== undefined || p.type !== "set_sets") return true;
    const current = baseline.find(w => w.id === p.workoutId)?.exercises.find(e => e.exerciseId === p.exerciseId)?.targetSets;
    return current !== undefined && p.targetSets < current;
  });
}

/** Whether the app shows this review's card: its plan is the active plan and the review is of its reviewable week. */
export const reviewOnCard = (meso: Mesocycle | undefined, week: number): meso is Mesocycle =>
  !!meso?.active && reviewableWeek(meso) === week;

const PROPOSAL_ERRORS: Record<string, string> = {
  unknown_target: "That exercise is no longer in next week's plan.",
  no_change: "Next week already has that change.",
  invalid_swap: "That swap isn't possible in this workout.",
  deload_too_early: "It's too early in the plan to deload.",
  deload_not_earlier: "Your deload is already next week.",
  unknown_exercise: "That replacement exercise isn't available.",
};
const proposalRefusal = (e: unknown) => {
  const code = (e as Error).message;
  return new AgentError(code in PROPOSAL_ERRORS ? code : "invalid_change", PROPOSAL_ERRORS[code] ?? "That change couldn't be applied.");
};

/**
 * Checks one Apply or Dismiss as the review card offers it and returns the review's new decisions, plus the plan
 * change an Apply makes: an edit_week of the next week, or the plan with its deload moved up.
 * Refusals: suggestion_not_found, suggestion_already_decided, suggestion_not_visible (the card does not show it),
 * workout_in_progress (Apply never changes the plan under a workout) and the proposal's own codes (PROPOSAL_ERRORS).
 */
export function decideSuggestion(meso: Mesocycle | undefined, review: DecidableReview, index: number, choice: DecisionChoice,
  context: { workoutInProgress: boolean; lookup: (id: string) => Exercise | undefined }):
  { proposal: ReviewProposal; decisions: Record<string, Decision>; edit?: Operation; deloaded?: Mesocycle } {
  const proposal = review.proposals[index];
  if (!proposal) throw new AgentError("suggestion_not_found", "That review has no suggestion with that ID. Read get_weekly_reviews for each suggestion's index.");
  if (review.decisions[String(index)] !== undefined)
    throw new AgentError("suggestion_already_decided", `That suggestion was already ${review.decisions[String(index)]}.`);
  if (!reviewOnCard(meso, review.week) || !visibleProposals(meso, review.week, review.proposals, review.decisions).some(v => v.index === index))
    throw new AgentError("suggestion_not_visible", "The review card no longer offers that suggestion: its week has passed, the plan changed or another suggestion replaced it.");
  const decisions = { ...review.decisions, [String(index)]: choice === "apply" ? "applied" as const : "dismissed" as const };
  if (choice === "dismiss") return { proposal, decisions };
  if (context.workoutInProgress) throw new AgentError("workout_in_progress", "You have a workout in progress. Finish or discard it before you apply a suggestion to your plan.");
  try {
    const change = proposalToOperation(meso, review.week + 1, proposal, context.lookup);
    return "kind" in change ? { proposal, decisions, deloaded: deloadNow(meso, review.week + 1) } : { proposal, decisions, edit: change };
  } catch (e) { throw proposalRefusal(e); }
}
