import type { Mesocycle } from "../training/types.ts";
import { AgentError } from "../agents/types.ts";
import { exerciseCatalog, prepareChange } from "../agents/domain.ts";
import { isDeloadWeek } from "../rir.ts";
import { canDeloadAt, deloadNow, workoutsForWeek } from "../training/weeks.ts";
import { proposalToOperation } from "./proposals.ts";
import { storeSnapshot, type StoreState } from "./snapshot.ts";
import type { ReviewProposal } from "./types.ts";
import type { Verdict } from "../home-summary.ts";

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

/**
 * The week's verdict, derived from data so the headline can never disagree with a
 * proposal: a pending deload always reads as a recovery problem.
 */
export function weeklyVerdict(rows: { done: number; target: number }[],
  visible: { proposal: ReviewProposal; index: number }[], decisions: Record<string, unknown> = {}): Verdict {
  const deload = visible.find(v => v.proposal.type === "deload_now" && decisions[v.index] !== "dismissed");
  if (deload && decisions[deload.index] === "applied")
    return { tone: "ok", label: "Deload moved up", sentence: "You moved the deload up, so next week is lighter while you recover." };
  if (deload)
    return { tone: "warn", label: "Recovery is lagging", sentence: "Fatigue built up, so your coach suggests moving the deload up." };
  const done = rows.reduce((s, r) => s + r.done, 0), target = rows.reduce((s, r) => s + r.target, 0);
  if (target === 0) return { tone: "good", label: "Week logged", sentence: "Every session is logged." };
  const ratio = done / target;
  const sets = `${done} of ${target} planned ${target === 1 ? "set" : "sets"}`;
  if (ratio < 0.85) return { tone: "ok", label: "Under plan", sentence: `You did ${sets}, a little under plan.` };
  if (ratio > 1.15) return { tone: "ok", label: "Over plan", sentence: `You did ${sets}, more than planned.` };
  return { tone: "good", label: "On plan", sentence: `You did ${sets}, right on plan.` };
}

export function errorCopy(status: number, code?: string): string {
  if (status === 429 || code === "review_limit_reached" || code === "rate_limited") return "You've used today's reviews. Try again tomorrow.";
  if (status === 409 || code === "review_in_progress") return "Your review is still being written. Check back in a minute.";
  return "Review unavailable. Retry";
}

/** What the card does after reading the stored review. A failed read never triggers a (billed) generation. */
export function afterLoad<T>(result: { review: T | null } | { error: string }):
  { kind: "show"; review: T } | { kind: "generate" } | { kind: "error"; message: string } {
  if ("error" in result) return { kind: "error", message: errorCopy(0) };
  return result.review ? { kind: "show", review: result.review } : { kind: "generate" };
}

/** The card needs a signed-in session, an active block and a reviewable week. */
export function showReviewCard(s: { signedIn: boolean; hasMeso: boolean; week: number | null }): boolean {
  return s.signedIn && s.hasMeso && s.week !== null;
}

const PROPOSAL_ERRORS: Record<string, string> = {
  unknown_target: "That exercise is no longer in next week's plan.",
  no_change: "Next week already has that change.",
  invalid_swap: "That swap isn't possible in this workout.",
  deload_too_early: "It's too early in the block to deload.",
  deload_not_earlier: "Your deload is already next week.",
  unknown_exercise: "That replacement exercise isn't available.",
};

/** Resolves a proposal into a mesocycle update. Throws an Error with a user-facing message. */
export function planApply(state: StoreState, meso: Mesocycle, week: number, p: ReviewProposal, now = Date.now()): Partial<Mesocycle> {
  try {
    const snapshot = storeSnapshot(state);
    const op = proposalToOperation(meso, week + 1, p, id => exerciseCatalog(snapshot).find(e => e.id === id));
    if ("kind" in op) { const next = deloadNow(meso, week + 1); return { durationWeeks: next.durationWeeks, weekWorkouts: next.weekWorkouts }; }
    const weekWorkouts = prepareChange(snapshot, op, now, undefined, { allowAboveMrv: true }).patch.mesocycles?.[0]?.weekWorkouts;
    if (!weekWorkouts) throw new Error("no_change");
    return { weekWorkouts };
  } catch (e) {
    if (e instanceof AgentError) throw new Error(e.message);
    throw new Error(PROPOSAL_ERRORS[(e as Error).message] ?? "That change couldn't be applied.");
  }
}

/** Splits a review summary into a headline and short points. New reviews use "- " bullet lines;
 * older ones are a paragraph, so fall back to one point per sentence. */
export function splitSummary(text: string): { headline: string; points: string[] } {
  const lines = text.split("\n").map(l => l.trim()).filter(Boolean);
  const bullets = lines.filter(l => /^[-*\u2022]\s+/.test(l)).map(l => l.replace(/^[-*\u2022]\s+/, ""));
  if (bullets.length) {
    const head = lines.find(l => !/^[-*\u2022]\s+/.test(l));
    return head ? { headline: head, points: bullets } : { headline: bullets[0], points: bullets.slice(1) };
  }
  const sentences = text.replace(/\s+/g, " ").trim().split(/(?<=[.!?])\s+(?=[A-Z0-9])/).filter(Boolean);
  return { headline: sentences[0] ?? "", points: sentences.slice(1) };
}

export type VolumeStatus = "under" | "on" | "over";
/** Per-muscle sets vs the week's ramp target, shortfalls first. Muscles without a target are left out. */
export function volumeRows(muscles: { muscle: string; setsDone: number; rampTarget: number | null }[]):
  { muscle: string; done: number; target: number; status: VolumeStatus }[] {
  return muscles
    .filter((m): m is typeof m & { rampTarget: number } => m.rampTarget !== null && m.rampTarget > 0)
    .map(m => {
      const ratio = m.setsDone / m.rampTarget;
      const status: VolumeStatus = ratio < 0.85 ? "under" : ratio > 1.15 ? "over" : "on";
      return { muscle: m.muscle, done: m.setsDone, target: m.rampTarget, status, ratio };
    })
    .sort((a, b) => a.ratio - b.ratio)
    .map(({ muscle, done, target, status }) => ({ muscle, done, target, status }));
}
