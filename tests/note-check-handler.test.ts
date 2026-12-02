import assert from "node:assert/strict";
import { test } from "node:test";
import { handleRequest, MAX_BODY_BYTES, type HandlerDeps } from "../supabase/functions/myoquant-note-check/handler.ts";
import { postSystemOne, OpenRouterError, SYSTEMONE_URL } from "../supabase/functions/myoquant-weekly-review/openrouter.ts";

const good = { note: "left knee hurt on squats", muscles: ["Quads", "Glutes"] };
const flagged = { answers: { pain: { type: "noul", noul: 0.95 }, where: { type: "choice", choice: "Quads", confidence: 0.9, probabilities: {} } } };
const make = (over: Partial<HandlerDeps> = {}) => {
  const calls = { claim: 0, classify: 0, bodies: [] as unknown[] };
  const deps: HandlerDeps = {
    allowedOrigins: ["https://app.example"],
    model: "jev-latest",
    getUser: async () => ({ id: "u" }),
    getClaims: async () => ({ sub: "u" }),
    claim: async () => { calls.claim++; },
    classify: async body => { calls.classify++; calls.bodies.push(body); return flagged; },
    ...over,
  };
  return { deps, calls };
};
const post = (body: unknown, auth = "Bearer t") => new Request("https://x/", { method: "POST", headers: auth ? { authorization: auth } : {}, body: typeof body === "string" ? body : JSON.stringify(body) });
const quiet = async <T>(work: () => Promise<T>) => { const orig = console.error; console.error = () => {}; try { return await work(); } finally { console.error = orig; } };

test("401 when there is no token, user or readable claims, with no claim or model call", async () => {
  for (const [req, over] of [[post(good, ""), {}], [post(good), { getUser: async () => null }], [post(good), { getClaims: async () => null }]] as const) {
    const { deps, calls } = make(over);
    assert.equal((await handleRequest(req, deps)).status, 401);
    assert.equal(calls.claim + calls.classify, 0);
  }
});

test("403 for OAuth client tokens", async () => {
  const { deps, calls } = make({ getClaims: async () => ({ client_id: "c" }) });
  const res = await handleRequest(post(good), deps);
  assert.equal(res.status, 403);
  assert.deepEqual(await res.json(), { error: "forbidden" });
  assert.equal(calls.claim, 0);
});

test("400 invalid_input for bad JSON, shapes, lengths and muscles, with no claim", async () => {
  const bad: unknown[] = [
    "not json", null, [], { note: "x" }, { muscles: ["Quads"] },
    { note: "   ", muscles: ["Quads"] }, { note: "a".repeat(2001), muscles: ["Quads"] }, { note: 5, muscles: ["Quads"] },
    { note: "ok", muscles: [] }, { note: "ok", muscles: ["Quads", 1] }, { note: "ok", muscles: ["Wings"] },
    { note: "ok", muscles: ["Chest", "Back", "Shoulders", "Quads", "Hamstrings", "Glutes", "Biceps", "Triceps", "Calves", "Abs", "Chest"] },
  ];
  for (const body of bad) {
    const { deps, calls } = make();
    const res = await handleRequest(post(body), deps);
    assert.equal(res.status, 400, JSON.stringify(body));
    assert.deepEqual(await res.json(), { error: "invalid_input" });
    assert.equal(calls.claim, 0);
  }
  const { deps } = make();
  assert.equal((await handleRequest(post({ note: "é".repeat(1500), muscles: ["Quads"], pad: "x".repeat(MAX_BODY_BYTES) }), deps)).status, 400);
});

test("429 note_check_limit_reached and 403 forbidden from the claim, with no model call", async () => {
  for (const [msg, status] of [["note_check_limit_reached", 429], ["forbidden", 403]] as const) {
    const { deps, calls } = make({ claim: async () => { throw new Error(msg); } });
    const res = await handleRequest(post(good), deps);
    assert.equal(res.status, status);
    assert.deepEqual(await res.json(), { error: msg });
    assert.equal(calls.classify, 0);
  }
});

test("200 with a flag, sending only the trimmed note and the muscle list", async () => {
  const { deps, calls } = make({ allowedOrigins: ["https://app.example"] });
  const req = new Request("https://x/", { method: "POST", headers: { authorization: "Bearer t", origin: "https://app.example" }, body: JSON.stringify({ note: "  left knee hurt on squats  ", muscles: ["Quads", "Glutes"] }) });
  const res = await handleRequest(req, deps);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("access-control-allow-origin"), "https://app.example");
  assert.deepEqual(await res.json(), { flags: [{ muscle: "Quads", kind: "pain", probability: 0.95 }] });
  assert.equal(calls.claim, 1);
  const body = calls.bodies[0] as { model: string; state: string; questions: { where: { criteria: Record<string, string> } } };
  assert.equal(body.model, "jev-latest");
  assert.equal(body.state, "left knee hurt on squats");
  assert.deepEqual(Object.keys(body.questions.where.criteria), ["Quads", "Glutes", "unclear"]);
});

test("upstream failure or a garbage response gives 200 with no flags", async () => {
  for (const classify of [async () => { throw new OpenRouterError("review_unavailable", 502); }, async () => ({ nope: true }), async () => "text", async () => null]) {
    const res = await quiet(() => handleRequest(post(good), make({ classify }).deps));
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { flags: [] });
  }
});

test("a pain flag for a muscle that was not sent is dropped", async () => {
  const res = await handleRequest(post({ note: "elbow", muscles: ["Glutes"] }), make().deps);
  assert.deepEqual(await res.json(), { flags: [] });
});

test("method handling and CORS preflight", async () => {
  const { deps } = make();
  assert.equal((await handleRequest(new Request("https://x/", { method: "OPTIONS" }), deps)).status, 204);
  assert.equal((await handleRequest(new Request("https://x/", { method: "GET" }), deps)).status, 405);
});

test("postSystemOne posts jev with the bearer key, no retries, and returns the JSON", async () => {
  let seen: { url: string; init: RequestInit } | undefined;
  const calls: number[] = [];
  const out = await postSystemOne({ model: "jev-latest" }, { apiKey: "k", fetch: async (url, init) => { calls.push(1); seen = { url: String(url), init: init! }; return new Response(JSON.stringify(flagged)); } });
  assert.deepEqual(out, flagged);
  assert.equal(seen!.url, SYSTEMONE_URL);
  assert.equal(SYSTEMONE_URL, "https://openrouter.ai/api/v1/systemone");
  assert.equal(new Headers(seen!.init.headers).get("authorization"), "Bearer k");
  assert.ok(seen!.init.signal);
  assert.equal(calls.length, 1);
});

test("postSystemOne hides upstream detail and never echoes the key", async () => {
  const logged: unknown[][] = [];
  const log = (...a: unknown[]) => { logged.push(a); };
  for (const f of [async () => new Response(JSON.stringify({ error: { code: 429, message: "NOTE-TEXT my knee hurts", metadata: { raw: "RAW-NOTE-TEXT" } }, echo: "RAW-NOTE-TEXT" }), { status: 500 }), async () => new Response("secret detail", { status: 500 }), async () => new Response("not json", { status: 200 }), async () => { throw new Error("boom k"); }]) {
    await assert.rejects(postSystemOne({}, { apiKey: "k", fetch: f, log }), (e: unknown) => e instanceof OpenRouterError && e.message === "note_check_unavailable");
  }
  assert.ok(logged.length >= 4);
  const text = JSON.stringify(logged);
  assert.ok(!text.includes("RAW-NOTE-TEXT") && !text.includes("secret detail") && !text.includes("not json"), "raw upstream bodies are never logged");
  assert.ok(logged[0].includes(500) && logged[0].includes(429) && !JSON.stringify(logged).includes("NOTE-TEXT"));
});
