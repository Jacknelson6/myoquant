import assert from "node:assert/strict";
import { test } from "node:test";
import { createOpenRouterCaller, OpenRouterError } from "../supabase/functions/myoquant-weekly-review/openrouter.ts";

const ok = { model: "m", choices: [{ message: { content: "{}" }, finish_reason: "stop" }] };
const respond = (status: number, body: unknown = {}) => async () => new Response(JSON.stringify(body), { status });

test("posts to OpenRouter with auth and attribution headers and returns the JSON", async () => {
  let seen: { url: string; init: RequestInit } | undefined;
  const call = createOpenRouterCaller({ apiKey: "k", fetch: async (url, init) => { seen = { url: String(url), init: init! }; return new Response(JSON.stringify(ok)); } });
  assert.deepEqual(await call({ a: 1 }), ok);
  assert.equal(seen!.url, "https://openrouter.ai/api/v1/chat/completions");
  assert.equal(seen!.init.method, "POST");
  const h = new Headers(seen!.init.headers);
  assert.equal(h.get("authorization"), "Bearer k");
  assert.equal(h.get("content-type"), "application/json");
  assert.equal(h.get("http-referer"), "https://myoquant.com");
  assert.equal(h.get("x-openrouter-title"), "Myoquant");
  assert.equal(seen!.init.body, JSON.stringify({ a: 1 }));
  assert.ok(seen!.init.signal);
});

test("HTTP 429 becomes a rate limit and 402 and others become unavailable", async () => {
  const errors: unknown[][] = [];
  const log = (...a: unknown[]) => { errors.push(a); };
  for (const [status, message, rate] of [[429, "review_rate_limited", true], [402, "review_unavailable", false], [502, "review_unavailable", false], [404, "review_unavailable", false]] as const) {
    const call = createOpenRouterCaller({ apiKey: "k", fetch: respond(status, { error: { code: status, message: "boom" } }), log });
    await assert.rejects(call({}), (e: unknown) => e instanceof OpenRouterError && e.status === status && e.message === message && e.isRateLimit === rate);
  }
  assert.ok(errors.some(a => String(a[0]).includes("credits exhausted")));
  assert.ok(errors.every(a => !JSON.stringify(a).includes("Bearer")));
});

test("network failures and bad JSON become unavailable", async () => {
  const log = () => {};
  await assert.rejects(createOpenRouterCaller({ apiKey: "k", log, fetch: async () => { throw new Error("down"); } })({}), /review_unavailable/);
  await assert.rejects(createOpenRouterCaller({ apiKey: "k", log, fetch: async () => new Response("<html>") })({}), /review_unavailable/);
});

import { modelsFromEnv } from "../supabase/functions/myoquant-weekly-review/openrouter.ts";
import { REVIEW_MODEL } from "../src/lib/review/generate.ts";

test("model list defaults to the primary only and adds a fallback only when set", () => {
  assert.deepEqual(modelsFromEnv({}, REVIEW_MODEL), [REVIEW_MODEL]);
  assert.deepEqual(modelsFromEnv({ OPENROUTER_MODEL: "a/x" }, REVIEW_MODEL), ["a/x"]);
  assert.deepEqual(modelsFromEnv({ OPENROUTER_FALLBACK_MODEL: "b/y" }, REVIEW_MODEL), [REVIEW_MODEL, "b/y"]);
  assert.deepEqual(modelsFromEnv({ OPENROUTER_MODEL: " ", OPENROUTER_FALLBACK_MODEL: "" }, REVIEW_MODEL), [REVIEW_MODEL]);
});

test("upstream error messages and bodies are never logged, only status and a safe code", async () => {
  const logged: unknown[][] = [];
  const log = (...a: unknown[]) => { logged.push(a); };
  for (const code of [500, "rate_limited", "has spaces and NOTE-TEXT"]) {
    await assert.rejects(createOpenRouterCaller({ apiKey: "k", log, fetch: respond(500, { error: { code, message: "NOTE-TEXT my knee hurts" } }) })({}));
  }
  const text = JSON.stringify(logged);
  assert.ok(!text.includes("NOTE-TEXT") && !text.includes("knee"));
  assert.ok(text.includes("rate_limited"));
});
