// Fast connector reads and the today tool (#69), over the real MCP SDK. A repository that answers scoped reads
// (agent_read) must give every read tool the same data as one that only has the full snapshot (agent_read_state),
// without loading the full snapshot. Expensive results are cached on the lifter's state key, and authorization is one
// call per request.
import test from "node:test";
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { createMcpHandler } from "../src/lib/agents/http.ts";
import { ResultCache } from "../src/lib/agents/cache.ts";
import { readFromSnapshot, type ReadRequest } from "../src/lib/agents/reads.ts";
import { prepareChange } from "../src/lib/agents/domain.ts";
import { scopes } from "../src/lib/agents/schema.ts";
import type { AgentRepository, Identity, Snapshot } from "../src/lib/agents/types.ts";
import { applyPatch, completeSlot, completeThroughWeek, connectorFixture, fixtureSnapshot, NOW } from "./fixtures.ts";

const DAY = 86_400_000;
const iso = (t: number) => new Date(t).toISOString();
const identity: Identity = { userId: "user-1", credentialId: "credential-1", scopes: [...scopes] };
const options = { verifyToken: async () => ({ userId: "user-1", clientId: "client-1" }), resource: "https://myoquant.com/mcp",
  issuer: "https://example.supabase.co/auth/v1", resourceMetadataUrl: "https://myoquant.com/.well-known/oauth-protected-resource", allowedOrigins: [], now: () => NOW };

/** scoped: the repository answers agent_read; otherwise it only has the full snapshot. */
function backend(initial: Snapshot, scoped: boolean) {
  const box = { state: structuredClone(initial), stateKey: "7:2:a" };
  const counts = { snapshot: 0, read: 0, authenticate: 0, authorize: 0 };
  const requests: ReadRequest[] = [];
  const repo: AgentRepository = {
    authenticate: async () => { counts.authenticate++; return identity; },
    snapshot: async () => { counts.snapshot++; return structuredClone(box.state); },
    ...(scoped ? { read: async (request: ReadRequest) => { counts.read++; requests.push(request); return structuredClone(readFromSnapshot(box.state, request)); } } : {}),
    preview: async () => assert.fail("no writes here"), apply: async () => assert.fail("no writes here"),
    audit: async () => [], undoPreview: async () => assert.fail("no writes here"),
  };
  return { box, counts, requests, repo };
}

async function connect(db: ReturnType<typeof backend>, cache = new ResultCache()) {
  const handler = createMcpHandler({ ...options, cache, repository: () => db.repo,
    authorize: async () => { db.counts.authorize++; return { tokenHash: "hash", identity: { ...identity, stateKey: db.box.stateKey } }; } });
  const client = new Client({ name: "fast-reads-test", version: "1.0.0" });
  await client.connect(new StreamableHTTPClientTransport(new URL("http://localhost/mcp"), {
    requestInit: { headers: { Authorization: "Bearer token" } }, fetch: async (input, init) => handler(new Request(input, init)) }));
  return client;
}
async function call(client: Client, name: string, args: Record<string, unknown> = {}) {
  const result = await client.callTool({ name, arguments: args });
  const body = JSON.parse(String((result.content as { text: string }[])[0].text));
  assert.ok(!result.isError, `${name}: ${JSON.stringify(body)}`);
  if (body.data?.exportedAt) delete body.data.exportedAt;
  return body.data;
}

const started = (s: Snapshot) => applyPatch(s, prepareChange(s, { action: "start_workout", mesocycleId: "meso-a", workoutId: "workout-a", week: 2 }, NOW).patch);
const READS: [string, Record<string, unknown>][] = [
  ["get_profile", {}], ["list_mesocycles", {}], ["list_mesocycles", { activeOnly: true, limit: 1 }],
  ["get_mesocycle", { mesocycleId: "meso-a" }], ["get_mesocycle", { mesocycleId: "meso-a", week: 1 }], ["get_mesocycle", { mesocycleId: "meso-old" }],
  ["get_workout_history", {}], ["get_workout_history", { offset: 5, limit: 10 }], ["get_workout_history", { offset: 25, limit: 10 }],
  ["get_workout_history", { mesocycleId: "meso-old" }], ["get_workout_history", { mesocycleId: "meso-a", limit: 3 }],
  ["get_workout_history", { from: iso(NOW - 12 * DAY), to: iso(NOW - 2 * DAY), limit: 4, offset: 2 }],
  ["get_analytics", {}], ["get_analytics", { from: iso(NOW - 10 * DAY) }], ["get_analytics", { mesocycleId: "meso-old" }], ["get_analytics", { exerciseId: "lat-pulldown" }],
  ["get_progress", {}], ["search_exercises", { query: "press", limit: 5 }], ["list_splits", {}], ["get_preferences", {}],
  ["get_active_workout", {}], ["export_plan", { mesocycleId: "meso-a" }], ["list_share_links", {}], ["list_share_links", { mesocycleId: "meso-old" }],
  ["export_data", { section: "profile" }], ["export_data", { section: "preferences" }], ["export_data", { section: "mesocycles" }],
  ["export_data", { section: "history", limit: 7 }], ["export_data", { section: "history", offset: 28, limit: 7 }], ["export_data", { section: "restCheckins" }],
  ["get_today", {}],
];

test("every read tool returns the same data from scoped reads as from the full snapshot, without loading it", async () => {
  for (const state of [connectorFixture(), connectorFixture(started)]) {
    const full = backend(state, false), scoped = backend(state, true);
    const a = await connect(full), b = await connect(scoped);
    try {
      for (const [name, args] of READS) assert.deepEqual(await call(b, name, args), await call(a, name, args), `${name} ${JSON.stringify(args)}`);
      assert.equal(scoped.counts.snapshot, 0, "no read tool loads the full snapshot");
    } finally { await a.close(); await b.close(); }
  }
});

test("history and long lists are paged, and history reads ask for one page", async () => {
  const db = backend(connectorFixture(), true);
  const client = await connect(db);
  try {
    const first = await call(client, "get_workout_history", { limit: 10 });
    assert.equal(first.items.length, 10);
    assert.equal(first.total, 33, "two plan slots, 30 standalone rows and one legacy session; the mirrored row counts once");
    assert.equal(first.nextOffset, 10);
    const last = await call(client, "get_workout_history", { offset: 30, limit: 10 });
    assert.equal(last.items.length, 3); assert.equal(last.nextOffset, null);
    const historyReads = db.requests.filter(r => r.history);
    assert.ok(historyReads.every(r => r.history!.limit !== undefined && r.history!.limit <= 40), "never the whole history for a page");
    const exported = await call(client, "export_data", { section: "history", offset: 30, limit: 7 });
    assert.equal(exported.total, 31); assert.equal(exported.items.length, 1); assert.equal(exported.nextOffset, null);
  } finally { await client.close(); }
});

test("get_today returns the next workout when none is active and the live session when one is", async () => {
  const fresh = backend(fixtureSnapshot(), true);
  let client = await connect(fresh);
  try {
    const today = await call(client, "get_today");
    assert.equal(today.status, "next");
    assert.equal(today.mesocycleId, "meso-a"); assert.equal(today.week, 1);
    assert.equal(today.workout.id, "workout-a"); assert.equal(today.workout.name, "Push");
    assert.ok(today.workout.session.every((e: { sets: { target: unknown }[] }) => e.sets.length && e.sets.every(s => s.target)), "the engine's per-set targets");
    assert.ok(today.workout.exercises.length);
    completeSlot(fresh.box.state, 1, 0); fresh.box.stateKey = "8:2:a";
    assert.equal((await call(client, "get_today")).workout.id, "workout-b", "the next open slot of the week");
    completeThroughWeek(fresh.box.state, 4); fresh.box.stateKey = "9:2:a";
    assert.equal((await call(client, "get_today")).status, "complete");
    fresh.box.state.mesocycles = []; fresh.box.stateKey = "10:2:a";
    assert.equal((await call(client, "get_today")).status, "no_plan");
  } finally { await client.close(); }
  const live = backend(connectorFixture(started), true);
  client = await connect(live);
  try {
    const today = await call(client, "get_today");
    assert.equal(today.status, "active");
    assert.equal(today.workout.id, "workout-a"); assert.equal(today.week, 2);
    assert.ok(today.workout.exercises.every((e: { targetReason?: string; sets: { target?: unknown }[] }) => e.targetReason && e.sets.every(s => s.target)));
    assert.equal(today.weekSets.week, 2);
  } finally { await client.close(); }
});

test("analytics and progress are cached on the state key, so a change made in the app shows on the next call", async () => {
  const db = backend(connectorFixture(), true);
  const client = await connect(db);
  try {
    const first = await call(client, "get_analytics");
    const progress = await call(client, "get_progress");
    const reads = db.counts.read;
    assert.deepEqual(await call(client, "get_analytics"), first);
    assert.deepEqual(await call(client, "get_progress"), progress);
    assert.equal(db.counts.read, reads, "repeat calls with no new data read nothing");
    assert.notDeepEqual(await call(client, "get_analytics", { exerciseId: "lat-pulldown" }), first, "different arguments are a different result");
    // The app logs a workout: the revision moves, so the state key does.
    db.box.state.history.unshift({ id: "from-app", mesocycleId: null, name: "Arms", dayOfWeek: 2, completed: true, startedAt: NOW - 500, completedAt: NOW - 100,
      exercises: [{ exerciseId: "bb-flat-bench", targetSets: 1, targetReps: 5, sets: [{ weight: 100, reps: 5, completed: true }] }] });
    db.box.stateKey = "8:2:a";
    assert.equal((await call(client, "get_analytics")).sessionCount, first.sessionCount + 1);
  } finally { await client.close(); }
});

test("one authorization call per request, and a missing grant is a 401 that never builds a repository", async () => {
  const db = backend(fixtureSnapshot(), true);
  const client = await connect(db);
  try {
    await call(client, "get_profile");
    assert.ok(db.counts.authorize >= 2);
    assert.equal(db.counts.authenticate, 0, "the grant, revocation, expiry and rate checks happen in authorize");
  } finally { await client.close(); }
  const handler = createMcpHandler({ ...options, authorize: async () => null, repository: () => assert.fail("repository must not be built") });
  const res = await handler(new Request("https://myoquant.com/mcp", { method: "POST", headers: { authorization: "Bearer token", "content-type": "application/json" }, body: "{}" }));
  assert.equal(res.status, 401);
  assert.match(res.headers.get("www-authenticate")!, /error="invalid_token"/);
});
