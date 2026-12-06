// Weekly review decisions from the connector (#66 follow-up, owner decision 2026-12-06): an AI applies or dismisses one
// of Ember's suggestions with decide_review_suggestion, through preview_change and apply_change, with the review
// card's rules (src/lib/review/decide.ts, shared by the card and the connector, ADR 0002).
import test from "node:test";
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { createMcpHandler } from "../src/lib/agents/http.ts";
import { ResultCache } from "../src/lib/agents/cache.ts";
import { readFromSnapshot, type ReadRequest } from "../src/lib/agents/reads.ts";
import { scopes, type Scope } from "../src/lib/agents/schema.ts";
import { AgentError, type AgentRepository, type Identity, type Preview, type Snapshot } from "../src/lib/agents/types.ts";
import { decideOnCard } from "../src/lib/review/card-logic.ts";
import { workoutsForWeek } from "../src/lib/training/weeks.ts";
import { applyPatch, completeThroughWeek, fixtureSnapshot, NOW } from "./fixtures.ts";

const DAY = 86_400_000;
const REVIEW_ID = "3f0c8d2e-5b7a-4c1e-9a6d-2b4f8e1c7a90";
const options = { verifyToken: async () => ({ userId: "user-1", clientId: "client-1" }), resource: "https://myoquant.com/mcp",
  issuer: "https://example.supabase.co/auth/v1", resourceMetadataUrl: "https://myoquant.com/.well-known/oauth-protected-resource", allowedOrigins: [], now: () => NOW };

/** Week 1 of meso-a trained and reviewed: one more bench set, a pulldown swap, and a deload that is too early to offer. */
function reviewed(): Snapshot {
  const state = fixtureSnapshot();
  completeThroughWeek(state, 1);
  state.weeklyReviews = [{ id: REVIEW_ID, mesocycleId: "meso-a", week: 1, createdAt: NOW - DAY, summary: "A solid first week.",
    proposals: [
      { type: "set_sets", workoutId: "workout-a", exerciseId: "bb-flat-bench", targetSets: 5, title: "One more bench set", rationale: "Chest recovered early." },
      { type: "swap_exercise", workoutId: "workout-b", exerciseId: "lat-pulldown", newExerciseId: "close-grip-pulldown", title: "Swap the pulldown", rationale: "Elbow felt it." },
      { type: "deload_now", title: "Deload now", rationale: "Tired." },
    ], decisions: {} }];
  return state;
}

/** An in-memory connector backend that answers scoped reads, keeps previews and applies their patches. */
async function connect(initial: Snapshot, granted: Scope[] = [...scopes]) {
  let state = structuredClone(initial);
  const identity: Identity = { userId: "user-1", credentialId: "credential-1", scopes: granted };
  const previews = new Map<string, Preview>();
  const repo: AgentRepository = {
    authenticate: async () => identity,
    snapshot: async () => structuredClone(state),
    read: async (request: ReadRequest) => structuredClone(readFromSnapshot(state, request)),
    preview: async (revision, change) => { const p = { ...change, id: crypto.randomUUID(), revision, expiresAt: new Date(NOW + 900_000).toISOString() }; previews.set(p.id, p); return p; },
    apply: async previewId => {
      const p = previews.get(previewId)!;
      if (p.revision !== state.revision) throw new AgentError("revision_conflict", "Changed.");
      state = applyPatch(state, p.patch); state.revision++;
      return { auditId: previewId, revision: state.revision };
    },
    audit: async () => [], undoPreview: async () => assert.fail("not used"),
  };
  const handler = createMcpHandler({ ...options, cache: new ResultCache(), repository: () => repo, authorize: async () => ({ tokenHash: "hash", identity }) });
  const client = new Client({ name: "review-decisions-test", version: "1.0.0" });
  await client.connect(new StreamableHTTPClientTransport(new URL("http://localhost/mcp"), {
    requestInit: { headers: { Authorization: "Bearer token" } }, fetch: async (input, init) => handler(new Request(input, init)) }));
  return { client, state: () => state };
}
async function call(client: Client, name: string, args: Record<string, unknown> = {}) {
  const result = await client.callTool({ name, arguments: args });
  const body = JSON.parse(String((result.content as { text: string }[])[0].text));
  return result.isError ? { error: body.error as { code: string; message: string } } : { data: body.data };
}
const decide = (suggestionId: number, decision: "apply" | "dismiss", reviewId = REVIEW_ID) =>
  ({ change: { action: "decide_review_suggestion", reviewId, suggestionId, decision } });
async function previewAndApply(client: Client, change: ReturnType<typeof decide>) {
  const preview = await call(client, "preview_change", change);
  assert.ok(preview.data, JSON.stringify(preview.error));
  const applied = await call(client, "apply_change", { previewId: preview.data.id, idempotencyKey: `key-${preview.data.id}`, confirmed: true });
  assert.ok(applied.data, JSON.stringify(applied.error));
  return preview.data;
}

test("applying a suggestion makes the review card's plan change and records the decision in one change", async () => {
  const initial = reviewed();
  const { client, state } = await connect(initial);
  try {
    const preview = await previewAndApply(client, decide(0, "apply"));
    assert.equal(preview.undoable, true);
    assert.match(preview.summary, /One more bench set/);
    const meso = state().mesocycles[0];
    const bench = workoutsForWeek(meso, 2).find(w => w.id === "workout-a")!.exercises.find(e => e.exerciseId === "bb-flat-bench")!;
    assert.equal(bench.targetSets, 5, "next week gets the extra set");
    assert.equal(workoutsForWeek(meso, 3).find(w => w.id === "workout-a")!.exercises[0].targetSets, 4, "only next week changes");
    assert.deepEqual(state().weeklyReviews![0].decisions, { "0": "applied" });
    // The app's Apply on the review card gives the same plan and the same decisions.
    const app = initial.preferences;
    const card = decideOnCard({ profile: initial.profile, mesocycles: initial.mesocycles, ...app }, initial.weeklyReviews![0], 0, "apply", NOW);
    assert.deepEqual(meso, { ...initial.mesocycles[0], ...card.fields });
    assert.deepEqual(card.decisions, { "0": "applied" });
    const reviews = (await call(client, "get_weekly_reviews")).data;
    assert.equal(reviews.items[0].id, REVIEW_ID);
    assert.deepEqual(reviews.items[0].proposals.map((p: { index: number; decision: string | null }) => [p.index, p.decision]), [[0, "applied"], [1, null]]);
    assert.deepEqual(reviews.items[0].proposals.map((p: { canDecide: boolean }) => p.canDecide), [false, true], "only the open suggestion can still be decided");
  } finally { await client.close(); }
});

test("a swap suggestion swaps next week's exercise, as on the card", async () => {
  const { client, state } = await connect(reviewed());
  try {
    await previewAndApply(client, decide(1, "apply"));
    const pull = workoutsForWeek(state().mesocycles[0], 2).find(w => w.id === "workout-b")!;
    assert.deepEqual(pull.exercises.map(e => e.exerciseId), ["close-grip-pulldown"]);
    assert.deepEqual(state().weeklyReviews![0].decisions, { "1": "applied" });
  } finally { await client.close(); }
});

test("dismissing records only the decision", async () => {
  const initial = reviewed();
  const { client, state } = await connect(initial);
  try {
    await previewAndApply(client, decide(1, "dismiss"));
    assert.deepEqual(state().mesocycles, initial.mesocycles, "the plan is untouched");
    assert.deepEqual(state().weeklyReviews![0].decisions, { "1": "dismissed" });
  } finally { await client.close(); }
});

test("refusals: unknown review or suggestion, already decided, and suggestions the card no longer shows", async () => {
  const decided = reviewed(); decided.weeklyReviews![0].decisions = { "0": "dismissed" };
  const { client } = await connect(decided);
  try {
    const refused = async (change: ReturnType<typeof decide>) => (await call(client, "preview_change", change)).error?.code;
    assert.equal(await refused(decide(0, "apply", "00000000-0000-4000-8000-000000000000")), "review_not_found");
    assert.equal(await refused(decide(7, "apply")), "suggestion_not_found");
    assert.equal(await refused(decide(0, "apply")), "suggestion_already_decided");
    assert.equal(await refused(decide(0, "dismiss")), "suggestion_already_decided");
    assert.equal(await refused(decide(2, "apply")), "suggestion_not_visible", "a deload at week 2 is too early, so the card hides it");
    assert.equal(await refused(decide(2, "dismiss")), "suggestion_not_visible");
  } finally { await client.close(); }
  const ended = reviewed(); ended.mesocycles[0].active = false;
  const other = await connect(ended);
  try {
    assert.equal((await call(other.client, "preview_change", decide(1, "dismiss"))).error?.code, "suggestion_not_visible", "an ended plan shows no review card");
  } finally { await other.client.close(); }
  const busy = reviewed();
  busy.preferences.activeWorkout = { ...structuredClone(busy.mesocycles[0].workouts[0]), mesocycleId: "meso-a", targetWeek: 2, startedAt: NOW };
  const live = await connect(busy);
  try {
    assert.equal((await call(live.client, "preview_change", decide(0, "apply"))).error?.code, "workout_in_progress", "the card never changes the plan under a workout");
    assert.ok((await call(live.client, "preview_change", decide(0, "dismiss"))).data, "dismissing is fine during a workout");
  } finally { await live.client.close(); }
});

test("deciding needs plans:write, like the plan change it makes", async () => {
  const { client } = await connect(reviewed(), ["data:read", "workouts:write"]);
  try {
    assert.equal((await call(client, "preview_change", decide(1, "dismiss"))).error?.code, "insufficient_scope");
    const guide = ((await client.readResource({ uri: "myoquant://guide" })).contents[0] as { text: string }).text;
    assert.match(guide, /- decide_review_suggestion \(plans:write, not granted to this connection\)/);
    assert.match(guide, /decide_review_suggestion, the same rules and plan change as the app's review card/);
  } finally { await client.close(); }
});
