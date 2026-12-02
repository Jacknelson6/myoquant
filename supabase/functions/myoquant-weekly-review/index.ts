import { createClient } from "@supabase/supabase-js";
import { generateReview, REVIEW_MODEL } from "../../../src/lib/review/generate.ts";
import { handleRequest, type StoredReview } from "./handler.ts";
import { createOpenRouterCaller, modelsFromEnv, OpenRouterError } from "./openrouter.ts";

const url = Deno.env.get("SUPABASE_URL");
const anon = Deno.env.get("SUPABASE_ANON_KEY");
const openrouterKey = Deno.env.get("OPENROUTER_API_KEY");
if (!url || !anon || !openrouterKey) throw new Error("Weekly review runtime configuration is missing.");
const openrouter = createOpenRouterCaller({ apiKey: openrouterKey });
const models = modelsFromEnv({ OPENROUTER_MODEL: Deno.env.get("OPENROUTER_MODEL") ?? undefined, OPENROUTER_FALLBACK_MODEL: Deno.env.get("OPENROUTER_FALLBACK_MODEL") ?? undefined }, REVIEW_MODEL);
const allowedOrigins = (Deno.env.get("MYOQUANT_ALLOWED_ORIGINS") ?? "").split(",").map(s => s.trim()).filter(Boolean);
const columns = "id, summary, proposals";

Deno.serve((req) => {
  const auth = req.headers.get("authorization") ?? "";
  const db = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: auth } } });
  const find = async (mesocycleId: string, week: number) => {
    const { data, error } = await db.from("weekly_reviews").select(columns).eq("mesocycle_id", mesocycleId).eq("week", week).maybeSingle();
    if (error) throw error;
    return data as StoredReview | null;
  };
  return handleRequest(req, {
    allowedOrigins,
    getUser: async (token) => { const { data: { user } } = await db.auth.getUser(token); return user ? { id: user.id } : null; },
    getClaims: async (token) => { const { data } = await db.auth.getClaims(token); return data ? data.claims as Record<string, unknown> : null; },
    findReview: find,
    mesocycleExists: async (id) => {
      const { data, error } = await db.from("mesocycles").select("id").eq("id", id).maybeSingle();
      if (error) throw error;
      return !!data;
    },
    claim: async (mesocycleId, week) => {
      const { data, error } = await db.rpc("claim_weekly_review", { p_mesocycle_id: mesocycleId, p_week: week });
      if (error) throw error;
      return data as string;
    },
    finish: async (attemptId, succeeded) => {
      const { error } = await db.rpc("finish_weekly_review", { p_attempt_id: attemptId, p_succeeded: succeeded });
      if (error) throw error;
    },
    insertReview: async (r) => {
      const { data, error } = await db.from("weekly_reviews").insert({ mesocycle_id: r.mesocycleId, week: r.week, summary: r.summary, proposals: r.proposals }).select(columns).single();
      return { data: error ? null : data as StoredReview, code: error?.code };
    },
    generate: (input) => generateReview(openrouter, input, models),
    isRateLimit: (e) => e instanceof OpenRouterError && e.isRateLimit,
  });
});
