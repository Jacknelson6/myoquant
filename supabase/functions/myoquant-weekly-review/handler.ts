import type { ReviewInput, WeeklyReview } from "../../../src/lib/review/types.ts";

/** Must match the literal in claim_weekly_review (migration 20261116310000). */
export const MAX_REVIEWS_PER_DAY = 5;
export const MAX_BODY_CHARS = 60_000;
const MAX_MUSCLES = 20, MAX_EXERCISES = 60, MAX_WORKOUTS = 7, MAX_REST_CHECKINS = 14;

export interface StoredReview { id: string; summary: string; proposals: unknown }
export interface HandlerDeps {
  allowedOrigins: string[];
  getUser(token: string): Promise<{ id: string } | null>;
  /** Verified claims, or null when they cannot be read. */
  getClaims(token: string): Promise<Record<string, unknown> | null>;
  findReview(mesocycleId: string, week: number): Promise<StoredReview | null>;
  mesocycleExists(mesocycleId: string): Promise<boolean>;
  /** Records a pending model-call attempt; rejects with a message of review_limit_reached, review_in_progress or forbidden. */
  claim(mesocycleId: string, week: number): Promise<string>;
  finish(attemptId: string, succeeded: boolean): Promise<void>;
  insertReview(row: { mesocycleId: string; week: number; summary: string; proposals: unknown }): Promise<{ data: StoredReview | null; code?: string }>;
  generate(input: ReviewInput): Promise<WeeklyReview>;
  isRateLimit(e: unknown): boolean;
}

export async function handleRequest(req: Request, deps: HandlerDeps): Promise<Response> {
  const origin = req.headers.get("origin") ?? "";
  const headers = new Headers({
    "Cache-Control": "no-store", "Vary": "Origin",
    "Access-Control-Allow-Headers": "authorization, content-type, apikey", "Access-Control-Allow-Methods": "POST, OPTIONS",
  });
  if (deps.allowedOrigins.includes(origin)) headers.set("Access-Control-Allow-Origin", origin);
  const fail = (error: string, status: number) => Response.json({ error }, { status, headers });
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (req.method !== "POST") return fail("method_not_allowed", 405);

  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer /i, "");
  if (!token) return fail("unauthorized", 401);
  try {
    if (!await deps.getUser(token)) return fail("unauthorized", 401);
    // Third-party OAuth client tokens carry a client_id claim and must not reach user data.
    const claims = await deps.getClaims(token).catch(() => null);
    if (!claims) return fail("unauthorized", 401);
    if (claims.client_id !== undefined) return fail("forbidden", 403);

    const text = await req.text();
    if (text.length > MAX_BODY_CHARS) return fail("input_too_large", 413);
    let parsed: unknown;
    try { parsed = JSON.parse(text); } catch { return fail("invalid_input", 400); }
    const input = parsed as ReviewInput | null;
    if (!input || typeof input !== "object" || typeof input.mesocycleId !== "string" || !input.mesocycleId
      || !Number.isInteger(input.week) || input.week < 1 || input.week > 12
      || !Array.isArray(input.muscles) || input.muscles.length > MAX_MUSCLES
      || !Array.isArray(input.exercises) || input.exercises.length > MAX_EXERCISES
      || !Array.isArray(input.nextWeekWorkouts) || input.nextWeekWorkouts.length > MAX_WORKOUTS
      || (input.restCheckins !== undefined && (!Array.isArray(input.restCheckins) || input.restCheckins.length > MAX_REST_CHECKINS)))
      return fail("invalid_input", 400);

    const existing = await deps.findReview(input.mesocycleId, input.week);
    if (existing) return Response.json(existing, { headers });
    if (!await deps.mesocycleExists(input.mesocycleId)) return fail("unknown_mesocycle", 404);

    let attemptId: string;
    try { attemptId = await deps.claim(input.mesocycleId, input.week); }
    catch (e) {
      const m = (e as Error).message ?? "";
      if (m.includes("review_limit_reached")) return fail("review_limit_reached", 429);
      if (m.includes("review_in_progress")) return fail("review_in_progress", 409);
      if (m.includes("forbidden")) return fail("forbidden", 403);
      throw e;
    }
    const finish = (ok: boolean) => deps.finish(attemptId, ok).catch(err => console.error("finish_weekly_review failed", err));

    try {
      const review = await deps.generate(input);
      const { data, code } = await deps.insertReview({ mesocycleId: input.mesocycleId, week: input.week, summary: review.summary, proposals: review.proposals });
      if (data) { await finish(true); return Response.json(data, { headers }); }
      if (code === "23505") {
        const stored = await deps.findReview(input.mesocycleId, input.week);
        if (stored) { await finish(true); return Response.json(stored, { headers }); }
      }
      throw new Error(`insert_failed:${code ?? "unknown"}`);
    } catch (e) {
      console.error("weekly review failed", e);
      await finish(false);
      const code = deps.isRateLimit(e) ? "rate_limited" : (e as Error).message === "review_refused" ? "review_refused" : "review_unavailable";
      return fail(code, 502);
    }
  } catch (e) {
    console.error("weekly review request failed", e);
    return fail("review_unavailable", 502);
  }
}
