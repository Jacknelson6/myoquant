import assert from "node:assert/strict";
import { test } from "node:test";
import { mcpFunctionUrl, proxyToMcp } from "../cloudflare/mcp-proxy.ts";

test("the MCP function URL comes from the app's Supabase URL, or an explicit override", () => {
  assert.equal(mcpFunctionUrl({}), null);
  assert.equal(mcpFunctionUrl({ NEXT_PUBLIC_SUPABASE_URL: "https://abc.supabase.co/" }), "https://abc.supabase.co/functions/v1/myoquant-mcp");
  assert.equal(mcpFunctionUrl({ NEXT_PUBLIC_SUPABASE_URL: "https://abc.supabase.co", MYOQUANT_MCP_FUNCTION_URL: "https://x.test/fn/" }), "https://x.test/fn");
});

test("forwards method, body, auth and query to the function and returns its response", async () => {
  let seen: { url: string; init: RequestInit } | undefined;
  const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => { seen = { url: String(url), init: init! }; return new Response("ok", { status: 202, headers: { "cache-control": "no-store" } }); }) as typeof fetch;
  const request = new Request("https://me.pages.dev/mcp?x=1", { method: "POST", body: '{"a":1}', headers: { authorization: "Bearer t", host: "me.pages.dev", "mcp-protocol-version": "2025-06-18" } });
  const res = await proxyToMcp({ request, env: { NEXT_PUBLIC_SUPABASE_URL: "https://abc.supabase.co" } }, "", fetchImpl);
  assert.equal(res.status, 202);
  assert.equal(res.headers.get("cache-control"), "no-store");
  assert.equal(seen!.url, "https://abc.supabase.co/functions/v1/myoquant-mcp?x=1");
  assert.equal(seen!.init.method, "POST");
  assert.equal(new TextDecoder().decode(seen!.init.body as ArrayBuffer), '{"a":1}');
  const h = new Headers(seen!.init.headers);
  assert.equal(h.get("authorization"), "Bearer t");
  assert.equal(h.get("mcp-protocol-version"), "2025-06-18");
  assert.equal(h.get("host"), null);
});

test("strips content-encoding only for clients that did not ask for compression", async () => {
  const fetchImpl = (async () => new Response("{}", { status: 401, headers: { "content-encoding": "gzip", "www-authenticate": "Bearer x" } })) as typeof fetch;
  const env = { NEXT_PUBLIC_SUPABASE_URL: "https://abc.supabase.co" };
  const plain = await proxyToMcp({ request: new Request("https://me.pages.dev/mcp", { method: "POST", body: "{}" }), env }, "", fetchImpl);
  assert.equal(plain.headers.get("content-encoding"), null);
  assert.equal(plain.status, 401);
  assert.equal(plain.headers.get("www-authenticate"), "Bearer x");
  const gz = await proxyToMcp({ request: new Request("https://me.pages.dev/mcp", { method: "POST", body: "{}", headers: { "accept-encoding": "gzip, br" } }), env }, "", fetchImpl);
  assert.equal(gz.headers.get("content-encoding"), "gzip");
});

test("discovery maps to the function's well-known path; GET sends no body; missing config is a 404", async () => {
  let url = "", body: unknown = "unset";
  const fetchImpl = (async (u: string | URL | Request, init?: RequestInit) => { url = String(u); body = init?.body; return new Response("{}"); }) as typeof fetch;
  await proxyToMcp({ request: new Request("https://me.pages.dev/.well-known/oauth-protected-resource/mcp"), env: { NEXT_PUBLIC_SUPABASE_URL: "https://abc.supabase.co" } }, "/.well-known/oauth-protected-resource", fetchImpl);
  assert.equal(url, "https://abc.supabase.co/functions/v1/myoquant-mcp/.well-known/oauth-protected-resource");
  assert.equal(body, undefined);
  const res = await proxyToMcp({ request: new Request("https://me.pages.dev/mcp"), env: {} }, "", fetchImpl);
  assert.equal(res.status, 404);
});

test("the Oura callback forwards only GET with its query, and passes the function's redirect through", async () => {
  const { proxyOuraCallback, wearablesFunctionUrl } = await import("../cloudflare/mcp-proxy.ts");
  assert.equal(wearablesFunctionUrl({ NEXT_PUBLIC_SUPABASE_URL: "https://abc.supabase.co/" }), "https://abc.supabase.co/functions/v1/myoquant-wearables");
  let seen = "";
  const fetchImpl = (async (u: string | URL | Request) => { seen = String(u); return new Response(null, { status: 302, headers: { location: "https://myoquant.com/settings?oura=connected", "set-cookie": "x=1" } }); }) as typeof fetch;
  const env = { NEXT_PUBLIC_SUPABASE_URL: "https://abc.supabase.co" };
  const res = await proxyOuraCallback({ request: new Request("https://myoquant.com/api/wearables/oura/callback?code=c&state=s"), env }, fetchImpl);
  assert.equal(seen, "https://abc.supabase.co/functions/v1/myoquant-wearables/oura/callback?code=c&state=s");
  assert.equal(res.status, 302);
  assert.equal(res.headers.get("location"), "https://myoquant.com/settings?oura=connected");
  assert.equal(res.headers.get("set-cookie"), null, "only the redirect is passed through");
  assert.equal((await proxyOuraCallback({ request: new Request("https://myoquant.com/api/wearables/oura/callback", { method: "POST", body: "{}" }), env }, fetchImpl)).status, 405);
  assert.equal((await proxyOuraCallback({ request: new Request("https://myoquant.com/api/wearables/oura/callback"), env: {} }, fetchImpl)).status, 404);
});
