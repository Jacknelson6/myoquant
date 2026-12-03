import { createClient } from "@supabase/supabase-js";
import { handleRequest } from "./handler.ts";
import { OpenRouterError, postSystemOne } from "../myoquant-weekly-review/openrouter.ts";

const url = Deno.env.get("SUPABASE_URL");
const anon = Deno.env.get("SUPABASE_ANON_KEY");
// The pain check runs on OpenRouter's classifier only. Without OPENROUTER_API_KEY it reports no flags.
const openrouterKey = Deno.env.get("OPENROUTER_API_KEY")?.trim();
if (!url || !anon) throw new Error("Note check runtime configuration is missing.");
const model = Deno.env.get("JEV_MODEL")?.trim() || "jev-latest";
const allowedOrigins = (Deno.env.get("MYOQUANT_ALLOWED_ORIGINS") ?? "").split(",").map(s => s.trim()).filter(Boolean);

Deno.serve((req) => {
  const auth = req.headers.get("authorization") ?? "";
  const db = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: auth } } });
  return handleRequest(req, {
    allowedOrigins,
    model,
    getUser: async (token) => { const { data: { user } } = await db.auth.getUser(token); return user ? { id: user.id } : null; },
    getClaims: async (token) => { const { data } = await db.auth.getClaims(token); return data ? data.claims as Record<string, unknown> : null; },
    claim: async () => {
      const { error } = await db.rpc("claim_note_check");
      if (error) throw error;
    },
    classify: (body) => openrouterKey
      ? postSystemOne(body, { apiKey: openrouterKey })
      : Promise.reject(new OpenRouterError("note_check_unavailable", 0)),
  });
});
