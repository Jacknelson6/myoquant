import { createRemoteJWKSet, jwtVerify } from "npm:jose@6.2.12";
import { createMcpHandler } from "../../../src/lib/agents/http.ts";
import { supabaseAuthorize, supabaseRepository } from "../../../src/lib/agents/repository.ts";

const url = Deno.env.get("SUPABASE_URL");
const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
if (!url || !key) throw new Error("Supabase runtime configuration is missing.");
const allowedOrigins = (Deno.env.get("MYOQUANT_ALLOWED_ORIGINS") ?? "").split(",").map(s => s.trim()).filter(Boolean);
const resource = Deno.env.get("MYOQUANT_PUBLIC_MCP_URL") ?? "https://myoquant.com/mcp";
const issuer = `${url}/auth/v1`;
// Module scope, so the signing keys are fetched once per isolate and reused across requests; an unknown key id
// (rotation) refetches at most every 30 seconds.
const jwks = createRemoteJWKSet(new URL(`${issuer}/.well-known/jwks.json`), { cacheMaxAge: 60 * 60_000, cooldownDuration: 30_000 });

Deno.serve(createMcpHandler({
  resource, issuer,
  resourceMetadataUrl: new URL("/.well-known/oauth-protected-resource", resource).toString(),
  verifyToken: async (token) => {
    const { payload } = await jwtVerify(token, jwks, { issuer, algorithms: ["ES256", "RS256"], requiredClaims: ["exp", "sub"] });
    const clientId = payload.client_id;
    if (typeof payload.sub !== "string" || typeof clientId !== "string") throw new Error("not_an_oauth_token");
    return { userId: payload.sub, clientId };
  },
  // Grant, revocation, expiry and rate checks plus the state key in one database round trip (agent_authorize).
  authorize: supabaseAuthorize(url, key),
  repository: tokenHash => supabaseRepository(url, key, tokenHash),
  allowedOrigins,
  // One line per call for monitoring: tool, outcome and duration only, never training data (#74).
  log: line => console.log(JSON.stringify({ event: "mcp_call", ...line })),
}));
