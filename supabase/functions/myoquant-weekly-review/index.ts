import { createClient } from "@supabase/supabase-js";
import Anthropic from "@anthropic-ai/sdk";
import { generateReview, REVIEW_MODEL, type CreateMessage } from "../../../src/lib/review/generate.ts";
import { handleRequest, type StoredReview } from "./handler.ts";
import { OpenRouterError } from "./openrouter.ts";
import {
  chooseProvider, createAnthropicCaller, createGeminiCaller, createOpenAICaller, createOpenRouterCaller, unavailableCaller,
} from "./providers.ts";

const url = Deno.env.get("SUPABASE_URL");
const anon = Deno.env.get("SUPABASE_ANON_KEY");
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
if (!url || !anon || !serviceKey) throw new Error("Weekly review runtime configuration is missing.");

// The caller builds the request body (model, max_tokens, system, messages, output_config); this hands it to the SDK.
function anthropicMessages(client: Anthropic) {
  return { messages: { create: (body: Record<string, unknown>) => client.messages.create(body as unknown as Anthropic.MessageCreateParamsNonStreaming) } };
}

// One key from supabase/functions/.env picks the service (see providers.ts).
const provider = chooseProvider(Deno.env.toObject(), REVIEW_MODEL);
const models = provider?.models ?? [REVIEW_MODEL];
const create: CreateMessage =
  !provider ? unavailableCaller()
  : provider.name === "openrouter" ? createOpenRouterCaller({ apiKey: provider.apiKey })
  : provider.name === "openai" ? createOpenAICaller(provider.apiKey, provider.model)
  : provider.name === "gemini" ? createGeminiCaller(provider.apiKey, provider.model)
  : createAnthropicCaller(anthropicMessages(new Anthropic({ apiKey: provider.apiKey })), provider.model, {
      isRateLimit: (e) => e instanceof Anthropic.RateLimitError,
      status: (e) => (e instanceof Anthropic.APIError && typeof e.status === "number" ? e.status : 0),
    });
const allowedOrigins = (Deno.env.get("MYOQUANT_ALLOWED_ORIGINS") ?? "").split(",").map(s => s.trim()).filter(Boolean);
const columns = "id, summary, proposals";
// The claim and finish RPCs are service-only: they run with the service key for the user the handler has already verified.
const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

Deno.serve((req) => {
  const auth = req.headers.get("authorization") ?? "";
  const db = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: auth } } });
  let userId: string | null = null;
  const find = async (mesocycleId: string, week: number) => {
    const { data, error } = await db.from("weekly_reviews").select(columns).eq("mesocycle_id", mesocycleId).eq("week", week).maybeSingle();
    if (error) throw error;
    return data as StoredReview | null;
  };
  return handleRequest(req, {
    allowedOrigins,
    getUser: async (token) => { const { data: { user } } = await db.auth.getUser(token); userId = user?.id ?? null; return user ? { id: user.id } : null; },
    getClaims: async (token) => { const { data } = await db.auth.getClaims(token); return data ? data.claims as Record<string, unknown> : null; },
    findReview: find,
    mesocycleExists: async (id) => {
      const { data, error } = await db.from("mesocycles").select("id").eq("id", id).maybeSingle();
      if (error) throw error;
      return !!data;
    },
    claim: async (mesocycleId, week) => {
      if (!userId) throw new Error("authentication_required");
      const { data, error } = await admin.rpc("claim_weekly_review", { p_user_id: userId, p_mesocycle_id: mesocycleId, p_week: week });
      if (error) throw error;
      return data as string;
    },
    finish: async (attemptId, succeeded) => {
      if (!userId) throw new Error("authentication_required");
      const { error } = await admin.rpc("finish_weekly_review", { p_user_id: userId, p_attempt_id: attemptId, p_succeeded: succeeded });
      if (error) throw error;
    },
    insertReview: async (r) => {
      const { data, error } = await db.from("weekly_reviews").insert({ mesocycle_id: r.mesocycleId, week: r.week, summary: r.summary, proposals: r.proposals }).select(columns).single();
      return { data: error ? null : data as StoredReview, code: error?.code };
    },
    generate: (input) => generateReview(create, input, models),
    isRateLimit: (e) => e instanceof OpenRouterError && e.isRateLimit,
  });
});
