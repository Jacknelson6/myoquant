import { createClient } from "@supabase/supabase-js";
import { createRemoteJWKSet, jwtVerify } from "npm:jose@6.2.12";
import { createMcpHandler } from "../../../src/lib/agents/http.ts";
import { supabaseRepository } from "../../../src/lib/agents/repository.ts";

const url = Deno.env.get("SUPABASE_URL");
const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
if (!url || !key) throw new Error("Supabase runtime configuration is missing.");
const allowedOrigins = (Deno.env.get("MYOQUANT_ALLOWED_ORIGINS") ?? "").split(",").map(s => s.trim()).filter(Boolean);
const resource = Deno.env.get("MYOQUANT_PUBLIC_MCP_URL") ?? "https://myoquant.com/mcp";
const issuer = `${url}/auth/v1`;
const jwks = createRemoteJWKSet(new URL(`${issuer}/.well-known/jwks.json`));
const admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

Deno.serve(createMcpHandler({
  resource, issuer,
  resourceMetadataUrl: new URL("/.well-known/oauth-protected-resource", resource).toString(),
  verifyToken: async (token) => {
    const { payload } = await jwtVerify(token, jwks, { issuer, algorithms: ["ES256", "RS256"], requiredClaims: ["exp", "sub"] });
    const clientId = payload.client_id;
    if (typeof payload.sub !== "string" || typeof clientId !== "string") throw new Error("not_an_oauth_token");
    return { userId: payload.sub, clientId };
  },
  resolveGrant: async (userId, clientId) => {
    const { data, error } = await admin.rpc("agent_grant_hash", { p_user_id: userId, p_client_id: clientId });
    if (error) throw new Error(error.message);
    return (data as string | null) ?? null;
  },
  repository: tokenHash => supabaseRepository(url, key, tokenHash),
  allowedOrigins,
}));
