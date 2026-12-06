// Cloudflare Pages: forward the public MCP address to your own Supabase Edge Function,
// the same job the /mcp redirects in netlify.toml do on Netlify. Used by the files in functions/.
// Reads NEXT_PUBLIC_SUPABASE_URL (already set for the app build), or MYOQUANT_MCP_FUNCTION_URL to point elsewhere.

export interface ProxyContext {
  request: Request;
  env: Record<string, string | undefined>;
}

const HOP_BY_HOP = ["host", "connection", "keep-alive", "transfer-encoding", "upgrade", "cf-connecting-ip", "x-forwarded-host"];

export function mcpFunctionUrl(env: Record<string, string | undefined>): string | null {
  const explicit = env.MYOQUANT_MCP_FUNCTION_URL?.trim();
  if (explicit) return explicit.replace(/\/$/, "");
  const supabase = env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  return supabase ? `${supabase.replace(/\/$/, "")}/functions/v1/myoquant-mcp` : null;
}

/** `suffix` is the path under the function: "" for /mcp, "/.well-known/oauth-protected-resource" for discovery. */
export async function proxyToMcp({ request, env }: ProxyContext, suffix: string, fetchImpl: typeof fetch = fetch): Promise<Response> {
  const base = mcpFunctionUrl(env);
  if (!base) {
    return Response.json({ error: "mcp_not_configured" }, { status: 404, headers: { "cache-control": "no-store" } });
  }
  const target = new URL(base + suffix);
  target.search = new URL(request.url).search;
  const headers = new Headers(request.headers);
  for (const h of HOP_BY_HOP) headers.delete(h);
  const hasBody = request.method !== "GET" && request.method !== "HEAD";
  const res = await fetchImpl(target.toString(), {
    method: request.method,
    headers,
    body: hasBody ? await request.arrayBuffer() : undefined,
    redirect: "manual",
  });
  // The Workers runtime asks the function for gzip on its own; a client that never asked for it gets plain bytes.
  if (/\b(gzip|br|deflate|zstd)\b/.test(request.headers.get("accept-encoding") ?? "") || !res.headers.has("content-encoding")) return res;
  const plain = new Headers(res.headers);
  plain.delete("content-encoding");
  plain.delete("content-length");
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: plain });
}

/** The wearables edge function, for the Oura OAuth callback on myoquant.com (spec #52). */
export function wearablesFunctionUrl(env: Record<string, string | undefined>): string | null {
  const explicit = env.MYOQUANT_WEARABLES_FUNCTION_URL?.trim();
  if (explicit) return explicit.replace(/\/$/, "");
  const supabase = env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  return supabase ? `${supabase.replace(/\/$/, "")}/functions/v1/myoquant-wearables` : null;
}

/**
 * GET /api/wearables/oura/callback: Oura sends the browser here with `code` and `state`. Forwards the query to the
 * function and passes its redirect (back to Settings) through untouched. Nothing else is accepted.
 */
export async function proxyOuraCallback({ request, env }: ProxyContext, fetchImpl: typeof fetch = fetch): Promise<Response> {
  if (request.method !== "GET") return new Response(null, { status: 405, headers: { allow: "GET" } });
  const base = wearablesFunctionUrl(env);
  if (!base) return Response.json({ error: "wearables_not_configured" }, { status: 404, headers: { "cache-control": "no-store" } });
  const target = new URL(`${base}/oura/callback`);
  target.search = new URL(request.url).search;
  const res = await fetchImpl(target.toString(), { method: "GET", redirect: "manual" });
  const headers = new Headers({ "cache-control": "no-store" });
  const location = res.headers.get("location");
  if (location) headers.set("location", location);
  return new Response(null, { status: res.status, headers });
}
