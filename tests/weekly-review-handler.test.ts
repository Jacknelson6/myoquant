import assert from "node:assert/strict";
import { test } from "node:test";
import { handleRequest, type HandlerDeps, type StoredReview } from "../supabase/functions/myoquant-weekly-review/handler.ts";

const input = { mesocycleId: "meso-a", week: 1, durationWeeks: 4, weekRIR: 2, muscles: [], exercises: [], nextWeekWorkouts: [] };
const stored: StoredReview = { id: "r1", summary: "Good week.", proposals: [] };
const make = (over: Partial<HandlerDeps> = {}) => {
  const calls = { generate: 0, insert: 0, finish: [] as boolean[] };
  const deps: HandlerDeps = {
    allowedOrigins: [],
    getUser: async () => ({ id: "u" }),
    getClaims: async () => ({ sub: "u" }),
    findReview: async () => null,
    mesocycleExists: async () => true,
    claim: async () => "a1",
    finish: async (_id, ok) => { calls.finish.push(ok); },
    insertReview: async () => { calls.insert++; return { data: stored }; },
    generate: async () => { calls.generate++; return { summary: "Good week.", proposals: [] }; },
    isRateLimit: () => false,
    ...over,
  };
  return { deps, calls };
};
const post = (body: unknown, auth = "Bearer t") => new Request("https://x/", { method: "POST", headers: auth ? { authorization: auth } : {}, body: typeof body === "string" ? body : JSON.stringify(body) });

test("401 when there is no user, or claims cannot be read", async () => {
  assert.equal((await handleRequest(post(input), make({ getUser: async () => null }).deps)).status, 401);
  assert.equal((await handleRequest(post(input, ""), make().deps)).status, 401);
  assert.equal((await handleRequest(post(input), make({ getClaims: async () => null }).deps)).status, 401);
});

test("403 when a client_id claim is present", async () => {
  const res = await handleRequest(post(input), make({ getClaims: async () => ({ client_id: "c" }) }).deps);
  assert.equal(res.status, 403);
  assert.deepEqual(await res.json(), { error: "forbidden" });
});

test("404 for an unknown mesocycle, with no model call", async () => {
  const { deps, calls } = make({ mesocycleExists: async () => false });
  const res = await handleRequest(post(input), deps);
  assert.equal(res.status, 404);
  assert.equal(calls.generate, 0);
});

test("claim errors map to 429, 409 and 403 with no model call", async () => {
  for (const [msg, status] of [["review_limit_reached", 429], ["review_in_progress", 409], ["forbidden", 403]] as const) {
    const { deps, calls } = make({ claim: async () => { throw new Error(msg); } });
    const res = await handleRequest(post(input), deps);
    assert.equal(res.status, status);
    assert.deepEqual(await res.json(), { error: msg });
    assert.equal(calls.generate, 0);
  }
});

test("failed generation finishes the attempt as failed", async () => {
  const { deps, calls } = make({ generate: async () => { throw new Error("review_refused"); } });
  const res = await handleRequest(post(input), deps);
  assert.equal(res.status, 502);
  assert.deepEqual(calls.finish, [false]);
});

test("a thrown getClaims is 401", async () => {
  assert.equal((await handleRequest(post(input), make({ getClaims: async () => { throw new Error("x"); } }).deps)).status, 401);
});

test("413 for an oversized body, 400 for bad JSON or shape", async () => {
  const { deps, calls } = make();
  assert.equal((await handleRequest(post("x".repeat(60_001)), deps)).status, 413);
  assert.equal((await handleRequest(post("{not json"), deps)).status, 400);
  assert.equal((await handleRequest(post({ ...input, muscles: "no" }), deps)).status, 400);
  assert.equal((await handleRequest(post({ ...input, nextWeekWorkouts: new Array(8).fill({}) }), deps)).status, 400);
  assert.equal(calls.generate, 0);
});

test("returns an existing review without generating", async () => {
  const { deps, calls } = make({ findReview: async () => stored });
  const res = await handleRequest(post(input), deps);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), stored);
  assert.equal(calls.generate, 0);
});

test("generates and stores a new review", async () => {
  const { deps, calls } = make();
  const res = await handleRequest(post(input), deps);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), stored);
  assert.deepEqual([calls.generate, calls.insert, calls.finish], [1, 1, [true]]);
});

test("a 23505 insert race returns the stored row", async () => {
  let finds = 0;
  const { deps } = make({
    findReview: async () => (finds++ === 0 ? null : stored),
    insertReview: async () => ({ data: null, code: "23505" }),
  });
  const res = await handleRequest(post(input), deps);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), stored);
});

test("generation failures return only fixed codes", async () => {
  const res = await handleRequest(post(input), make({ generate: async () => { throw new Error("secret detail"); } }).deps);
  assert.equal(res.status, 502);
  assert.deepEqual(await res.json(), { error: "review_unavailable" });
});

test("rest day check-ins pass through to the model, and a malformed or oversized list is refused", async () => {
  const restCheckins = [{ day: "2026-12-06", weekday: "Sunday", sleep: "poor", energy: "run_down", soreness: { Chest: 2 } }];
  let seen: unknown;
  const ok = make({ generate: async (i) => { seen = i; return { summary: "Good week.", proposals: [] }; } });
  assert.equal((await handleRequest(post({ ...input, restCheckins }), ok.deps)).status, 200);
  assert.deepEqual((seen as { restCheckins: unknown }).restCheckins, restCheckins);
  for (const bad of ["x", new Array(15).fill(restCheckins[0])]) {
    const { deps, calls } = make();
    assert.equal((await handleRequest(post({ ...input, restCheckins: bad }), deps)).status, 400);
    assert.equal(calls.generate, 0);
  }
});
