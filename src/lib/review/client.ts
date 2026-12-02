import { supabase } from "../supabase.ts";
import { queueWrites } from "../outbox";
import { weeklyReviewDecisions } from "../cloud-rows";
import { errorCopy } from "./card-logic.ts";
import type { ReviewInput, ReviewProposal } from "./types.ts";

export type Decision = "applied" | "dismissed";
export interface StoredReview { id: string; summary: string; proposals: ReviewProposal[]; decisions: Record<string, Decision> }

/** Reads the stored review. `{ review: null }` means none exists yet; `{ error }` means the read itself failed. */
export async function loadReview(mesocycleId: string, week: number): Promise<{ review: StoredReview | null } | { error: string }> {
  try {
    const { data, error } = await supabase.from("weekly_reviews").select("id, summary, proposals, decisions")
      .eq("mesocycle_id", mesocycleId).eq("week", week).maybeSingle();
    if (error) return { error: error.message };
    return { review: data ? { ...(data as StoredReview), decisions: (data.decisions ?? {}) as Record<string, Decision> } : null };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

/** Client gives up after 45s; the edge function stops waiting on the model at 40s, so this is a backstop. */
export const REVIEW_TIMEOUT_MS = 45_000;
export const REVIEW_TIMEOUT_COPY = "The review took too long. Try again in a minute.";

/** One generation request. Never retried automatically. A timeout resolves `{ error, code: "timeout" }`. */
export async function requestReview(input: ReviewInput, timeoutMs = REVIEW_TIMEOUT_MS): Promise<{ review: StoredReview } | { error: string; code?: "timeout" }> {
  try {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return { error: errorCopy(401) };
    const res = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/myoquant-weekly-review`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}`, apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "" },
      body: JSON.stringify(input),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok || !body.id) return { error: errorCopy(res.status, body.error) };
    return { review: { id: body.id, summary: body.summary, proposals: body.proposals ?? [], decisions: {} } };
  } catch (e) {
    if (e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError")) return { error: REVIEW_TIMEOUT_COPY, code: "timeout" };
    return { error: errorCopy(0) };
  }
}

/**
 * Queues the choices through the outbox (ADR 0001), so they survive offline and replay in order.
 * Resolves once the write is queued; a send that fails shows on the sync chip, not here.
 */
export function saveDecisions(id: string, decisions: Record<string, Decision>): Promise<void> {
  return queueWrites(() => [weeklyReviewDecisions(id, decisions)]);
}
