import { buildNoteCheckRequest, NOTE_MAX_CHARS, parseNoteCheckResponse } from "../../../src/lib/notes/flags.ts";
import { ALL_MUSCLE_GROUPS, type MuscleGroup } from "../../../src/lib/training/types.ts";

/** Must match the literal in claim_note_check (migration 20261116320000). */
export const MAX_NOTE_CHECKS_PER_DAY = 30;
export const MAX_BODY_BYTES = 8000;

export interface HandlerDeps {
  allowedOrigins: string[];
  model: string;
  getUser(token: string): Promise<{ id: string } | null>;
  /** Verified claims, or null when they cannot be read. */
  getClaims(token: string): Promise<Record<string, unknown> | null>;
  /** Records the attempt; rejects with a message of note_check_limit_reached or forbidden. */
  claim(): Promise<void>;
  /** Posts the systemone body and returns the raw JSON. Throws on any upstream failure. */
  classify(body: Record<string, unknown>): Promise<unknown>;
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
    if (new TextEncoder().encode(text).length > MAX_BODY_BYTES) return fail("invalid_input", 400);
    let parsed: unknown;
    try { parsed = JSON.parse(text); } catch { return fail("invalid_input", 400); }
    const body = parsed as { note?: unknown; muscles?: unknown } | null;
    if (!body || typeof body !== "object" || Array.isArray(body) || typeof body.note !== "string"
      || !Array.isArray(body.muscles) || body.muscles.length < 1 || body.muscles.length > ALL_MUSCLE_GROUPS.length
      || !body.muscles.every(m => typeof m === "string" && (ALL_MUSCLE_GROUPS as string[]).includes(m)))
      return fail("invalid_input", 400);
    const note = body.note.trim();
    if (note.length < 1 || note.length > NOTE_MAX_CHARS) return fail("invalid_input", 400);
    const muscles = [...new Set(body.muscles as MuscleGroup[])];

    try { await deps.claim(); }
    catch (e) {
      const m = (e as Error).message ?? "";
      if (m.includes("note_check_limit_reached")) return fail("note_check_limit_reached", 429);
      if (m.includes("forbidden")) return fail("forbidden", 403);
      throw e;
    }

    // Fail closed: any upstream or parsing problem means no flags, never an error the client has to handle.
    try {
      const raw = await deps.classify(buildNoteCheckRequest(note, muscles, deps.model) as unknown as Record<string, unknown>);
      return Response.json({ flags: parseNoteCheckResponse(raw, muscles) }, { headers });
    } catch (e) {
      console.error("note check failed", (e as Error).name);
      return Response.json({ flags: [] }, { headers });
    }
  } catch (e) {
    console.error("note check request failed", (e as Error).name);
    return fail("note_check_unavailable", 502);
  }
}
