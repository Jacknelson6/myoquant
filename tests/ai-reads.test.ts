// New AI reads (#73), over the real MCP SDK: soreness check-ins and stimulus checks, the wearable connection (never
// its readings), weekly reviews as the app shows them, learning progress, and progress numbers equal to the app's.
import test from "node:test";
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { createMcpHandler } from "../src/lib/agents/http.ts";
import { ResultCache } from "../src/lib/agents/cache.ts";
import { readFromSnapshot, type ReadRequest } from "../src/lib/agents/reads.ts";
import type { AgentRepository, Identity, Snapshot } from "../src/lib/agents/types.ts";
import { storeProgress } from "../src/lib/progress/celebrations.ts";
import { completeSlot, completeThroughWeek, fixtureSnapshot, NOW } from "./fixtures.ts";

const DAY = 86_400_000;
const identity: Identity = { userId: "user-1", credentialId: "credential-1", scopes: ["data:read"], stateKey: "7:2:a" };
const options = { verifyToken: async () => ({ userId: "user-1", clientId: "client-1" }), resource: "https://myoquant.com/mcp",
  issuer: "https://example.supabase.co/auth/v1", resourceMetadataUrl: "https://myoquant.com/.well-known/oauth-protected-resource", allowedOrigins: [], now: () => NOW };

/** scoped: the repository answers agent_read; otherwise it only has the full snapshot. */
async function connect(state: Snapshot, scoped = true) {
  const requests: ReadRequest[] = [];
  const repo: AgentRepository = {
    authenticate: async () => identity,
    snapshot: async () => structuredClone(state),
    ...(scoped ? { read: async (request: ReadRequest) => { requests.push(request); return structuredClone(readFromSnapshot(state, request)); } } : {}),
    preview: async () => assert.fail("no writes here"), apply: async () => assert.fail("no writes here"),
    audit: async () => [], undoPreview: async () => assert.fail("no writes here"),
  };
  const handler = createMcpHandler({ ...options, cache: new ResultCache(), repository: () => repo,
    authorize: async () => ({ tokenHash: "hash", identity }) });
  const client = new Client({ name: "ai-reads-test", version: "1.0.0" });
  await client.connect(new StreamableHTTPClientTransport(new URL("http://localhost/mcp"), {
    requestInit: { headers: { Authorization: "Bearer token" } }, fetch: async (input, init) => handler(new Request(input, init)) }));
  return { client, requests };
}
async function call(client: Client, name: string, args: Record<string, unknown> = {}) {
  const result = await client.callTool({ name, arguments: args });
  const body = JSON.parse(String((result.content as { text: string }[])[0].text));
  assert.ok(!result.isError, `${name}: ${JSON.stringify(body)}`);
  return body.data;
}

/** Week 1 trained with check-ins and a stimulus check on the first session, a weekly review, and finished lessons. */
function lifter(): Snapshot {
  const state = fixtureSnapshot();
  completeThroughWeek(state, 1);
  const [first, second] = state.mesocycles[0].completedWorkouts!;
  first.completedAt = NOW - 3 * DAY; second.completedAt = NOW - DAY;
  first.checkIn = { Chest: 0, Back: 2 };
  first.exercises[0].stimulus = { challenge: 2, pump: 3 };
  second.checkIn = { Quads: 1 };
  state.weeklyReviews = [{ id: "5e2b9c1a-0d3f-4b6e-8a7c-1f2e3d4c5b6a", mesocycleId: "meso-a", week: 1, createdAt: NOW - DAY / 2,
    summary: "A strong first week.\n- Chest is on track\n- Back was still sore, so it held",
    proposals: [{ type: "set_sets", workoutId: "workout-a", exerciseId: "bb-flat-bench", targetSets: 4, title: "One more bench set", rationale: "Chest recovered early." }],
    decisions: { "0": "applied" } }];
  state.progressSeen = { learned: ["sets-per-week", "keep-grow"], lessons: ["limit"], tips: { on: true, at: 0 } };
  return state;
}

test("get_recovery lists each session's soreness check-in and stimulus check, newest first", async () => {
  const { client } = await connect(lifter());
  try {
    const recovery = await call(client, "get_recovery");
    assert.equal(recovery.total, 2);
    assert.deepEqual(recovery.items.map((i: { checkIn: unknown }) => i.checkIn), [{ Quads: 1 }, { Chest: 0, Back: 2 }]);
    const older = recovery.items[1];
    assert.equal(older.mesocycleId, "meso-a"); assert.equal(older.week, 1); assert.equal(older.workout, "Push");
    assert.equal(older.completedAt, new Date(NOW - 3 * DAY).toISOString());
    assert.deepEqual(older.stimulus, [{ exerciseId: "bb-flat-bench", muscle: "Chest", challenge: 2, pump: 3 }]);
    assert.deepEqual(recovery.items[0].stimulus, []);
    const page = await call(client, "get_recovery", { from: new Date(NOW - 2 * DAY).toISOString() });
    assert.equal(page.total, 1);
  } finally { await client.close(); }
});

test("recovery shows nothing from a wearable when none is connected, and only the link (never readings) when one is", async () => {
  let { client } = await connect(lifter());
  try { assert.equal((await call(client, "get_recovery")).wearable, null); } finally { await client.close(); }
  const connected = lifter();
  connected.wearable = { provider: "oura", status: "connected" };
  ({ client } = await connect(connected));
  try {
    const wearable = (await call(client, "get_recovery")).wearable;
    assert.equal(wearable.provider, "oura"); assert.equal(wearable.status, "connected");
    assert.equal(wearable.readingsShared, false);
  } finally { await client.close(); }
});

test("a lifter with no sessions reads empty recovery, reviews and a fresh learning path, not errors", async () => {
  const { client } = await connect(fixtureSnapshot());
  try {
    const recovery = await call(client, "get_recovery");
    assert.deepEqual([recovery.items, recovery.total, recovery.wearable], [[], 0, null]);
    assert.deepEqual((await call(client, "get_weekly_reviews")).items, []);
    const learning = await call(client, "get_learning");
    assert.equal(learning.done, 0); assert.equal(learning.next.id, "sets-per-week");
  } finally { await client.close(); }
});

test("get_weekly_reviews returns the review text the app shows and each proposal's decision", async () => {
  const { client } = await connect(lifter());
  try {
    const reviews = await call(client, "get_weekly_reviews");
    assert.equal(reviews.total, 1);
    const [review] = reviews.items;
    assert.equal(review.mesocycleId, "meso-a"); assert.equal(review.plan, "Four-week block"); assert.equal(review.week, 1);
    assert.equal(review.summary, "A strong first week.\n- Chest is on track\n- Back was still sore, so it held");
    assert.equal(review.headline, "A strong first week.");
    assert.deepEqual(review.points, ["Chest is on track", "Back was still sore, so it held"]);
    assert.deepEqual(review.proposals.map((p: { title: string; decision: string }) => [p.title, p.decision]), [["One more bench set", "applied"]]);
    assert.equal((await call(client, "get_weekly_reviews", { mesocycleId: "meso-other" })).total, 0);
  } finally { await client.close(); }
});

test("get_learning shows lessons finished and the next lesson, as the Learn path does", async () => {
  const { client } = await connect(lifter());
  try {
    const learning = await call(client, "get_learning");
    assert.equal(learning.done, 2);
    assert.ok(learning.total > 4);
    assert.deepEqual(learning.finished.map((l: { id: string }) => l.id), ["sets-per-week", "keep-grow"]);
    assert.deepEqual(learning.next, { id: "sweet-limit", title: "Sweet spot and Limit", unit: "Volume landmarks", recommended: true });
    assert.deepEqual(learning.units[0], { title: "Volume landmarks", done: 2, total: 4 });
  } finally { await client.close(); }
});

test("get_progress badge, streak and XP numbers equal the app's, finished lessons included", async () => {
  const state = lifter();
  completeSlot(state, 2);
  const { client } = await connect(state);
  try {
    const progress = await call(client, "get_progress");
    const app = storeProgress({ profile: state.profile, mesocycles: state.mesocycles, ...state.preferences, progressSeen: { learned: ["sets-per-week", "keep-grow"] } }, NOW);
    assert.deepEqual(progress.xp, app.xp);
    assert.ok(progress.xp.bySource.lesson > 0, "lesson XP counts, as in the app");
    assert.deepEqual(progress.streak, app.streak);
    assert.deepEqual(progress.badges, app.badges);
  } finally { await client.close(); }
});

test("the new reads ask only for their own parts and give the same answers without scoped reads", async () => {
  const state = lifter();
  state.wearable = { provider: "oura", status: "needs_reconnect" };
  const scoped = await connect(state), full = await connect(state, false);
  try {
    for (const name of ["get_recovery", "get_weekly_reviews", "get_learning", "get_progress"]) {
      assert.deepEqual(await call(scoped.client, name), await call(full.client, name), name);
    }
    assert.ok(scoped.requests.every(r => !r.history), "none of them reads workout history");
    assert.ok(scoped.requests.filter(r => r.reviews).every(r => r.reviews!.limit !== undefined), "reviews are paged in the read");
  } finally { await scoped.client.close(); await full.client.close(); }
});
