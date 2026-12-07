import type { Mesocycle } from "../training/types.ts";
import { AgentError, type PreparedChange, type Snapshot } from "../agents/types.ts";
import { prepareChange } from "../agents/domain.ts";
import { TRIM_NOTE_START } from "../training/over-limit.ts";
import type { Decision, DecidableReview, DecisionChoice } from "./decide.ts";
import { storeSnapshot, type StoreState } from "./snapshot.ts";
import type { ReviewProposal } from "./types.ts";
import type { Verdict } from "../home-summary.ts";

export { reviewableWeek, visibleProposals } from "./decide.ts";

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

/** A review as the card holds it (src/lib/review/client.ts StoredReview) with the plan and week it reviews. */
export type CardReview = DecidableReview & { id: string };

/**
 * The card's Apply or Dismiss: the connector's decide_review_suggestion run on the store's state (ADR 0002), so the app
 * and an AI make the same plan change and record the same decisions. fields is the plan update an Apply makes.
 * An Apply that would put a muscle over its Limit returns only `question` until the lifter answers "Recovering well?"
 * (recoveringWell): Yes applies it with good-recovery marks, No applies it trimmed to the Limit with `note`.
 * Throws an Error with a user-facing message.
 */
export function decideOnCard(state: StoreState, review: CardReview, index: number, choice: DecisionChoice, now = Date.now(), recoveringWell?: boolean):
  { fields?: Pick<Mesocycle, "durationWeeks" | "weekWorkouts" | "goodRecoveryWeeks">; decisions: Record<string, Decision>; question?: NonNullable<PreparedChange["recoveringWell"]>; note?: string } {
  const snapshot: Snapshot = { ...storeSnapshot(state), weeklyReviews: [{ ...review, summary: "", createdAt: 0 }] };
  try {
    const prepared = prepareChange(snapshot, { action: "decide_review_suggestion", reviewId: review.id, suggestionId: index, decision: choice }, now, undefined, { recoveringWell });
    if (prepared.recoveringWell) return { decisions: review.decisions as Record<string, Decision>, question: prepared.recoveringWell };
    const { patch } = prepared;
    const meso = patch.mesocycles?.find(m => m.id === review.mesocycleId);
    const note = recoveringWell === false ? prepared.warnings.find(w => w.startsWith(TRIM_NOTE_START)) : undefined;
    return { ...(meso ? { fields: { durationWeeks: meso.durationWeeks, weekWorkouts: meso.weekWorkouts, ...(meso.goodRecoveryWeeks ? { goodRecoveryWeeks: meso.goodRecoveryWeeks } : {}) } } : {}),
      decisions: patch.reviewDecisions![0].decisions, ...(note ? { note } : {}) };
  } catch (e) {
    throw new Error(e instanceof AgentError ? e.message : "That change couldn't be applied.");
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
