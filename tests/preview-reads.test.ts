// Validating a change reads only the rows that change touches (#66: "Snapshot reads stay for export and for
// validating a change, scoped to the rows that change touches"). changeReads names the scoped read for each action;
// a preview from that read must equal the preview from the full snapshot, refusals included.
import test from "node:test";
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { createMcpHandler } from "../src/lib/agents/http.ts";
import { ResultCache } from "../src/lib/agents/cache.ts";
import { changeReads, planTarget, prepareChange } from "../src/lib/agents/domain.ts";
import { asSnapshot, readFromSnapshot, type ReadRequest } from "../src/lib/agents/reads.ts";
import { operationSchema, scopes } from "../src/lib/agents/schema.ts";
import { workoutsForWeek } from "../src/lib/training/weeks.ts";
import { AgentError, type AgentRepository, type Identity, type PreparedChange, type Snapshot } from "../src/lib/agents/types.ts";
import { applyPatch, connectorFixture, FIXTURE_REVIEW_ID, fixtureCustomExercise, NOW, OLD_REVIEW_ID } from "./fixtures.ts";

const DAY = 86_400_000;
const started = (s: Snapshot) => applyPatch(s, prepareChange(s, { action: "start_workout", mesocycleId: "meso-a", workoutId: "workout-a", week: 2 }, NOW).patch);
const weekTwo = (s: Snapshot, rename = "Renamed") => workoutsForWeek(s.mesocycles[0], 2).map((w, i) => ({ id: w.id, name: i === 0 ? rename : w.name, dayOfWeek: w.dayOfWeek, exercises: w.exercises.map(planTarget) }));

function operations(state: Snapshot): unknown[] {
  const record = state.mesocycles[0].completedWorkouts![0];
  return [
    { action: "rename_plan", mesocycleId: "meso-a", name: "Spring" }, { action: "rename_routine", mesocycleId: "meso-old", name: "Old" },
    { action: "edit_week", mesocycleId: "meso-a", week: 2, workouts: weekTwo(state) },
    { action: "create_share_link", mesocycleId: "meso-a" }, { action: "create_share_link", mesocycleId: "meso-old" },
    { action: "revoke_share_link", slug: "ShareLinkNew1" }, { action: "revoke_share_link", slug: "ShareLinkOld1" }, { action: "revoke_share_link", slug: "NotMyLink001" },
    { action: "duplicate_plan", mesocycleId: "meso-a", name: "Copy" }, { action: "end_plan", mesocycleId: "meso-a" }, { action: "end_plan", mesocycleId: "meso-old" },
    { action: "delete_plan", mesocycleId: "meso-old" }, { action: "delete_plan", mesocycleId: "meso-a" }, { action: "delete_unused_routine", mesocycleId: "meso-old" },
    { action: "skip_week", mesocycleId: "meso-a" }, { action: "set_routine_active", mesocycleId: "meso-old", active: true }, { action: "set_routine_active", mesocycleId: "meso-a", active: false },
    { action: "update_settings", settings: { name: "Sam" } }, { action: "update_settings", settings: { weightUnit: "lbs" } },
    { action: "update_settings", settings: { volumeLandmarks: { Chest: "automatic" }, goals: ["strength", "hypertrophy"] } },
    { action: "set_favorite", exerciseId: "bb-flat-bench", favorite: true }, { action: "save_custom_exercise", exercise: fixtureCustomExercise() },
    { action: "remove_custom_exercise", exerciseId: "bb-flat-bench" }, { action: "remove_custom_exercise", exerciseId: "nope" },
    { action: "save_custom_split", split: { id: "split-x", name: "Mine", daysPerWeek: 1, dayLabels: ["All"], muscleGroupsPerDay: [["Chest"]] } },
    { action: "remove_custom_split", splitId: "split-x" },
    { action: "create_routine", name: "Next", split: "Custom", durationWeeks: 4, workouts: [{ name: "A", dayOfWeek: 1, exercises: [{ exerciseId: "bb-flat-bench", targetSets: 3, targetReps: 10 }] }] },
    { action: "start_workout", mesocycleId: "meso-a", workoutId: "workout-a", week: 2 },
    { action: "set_workout_note", mesocycleId: "meso-a", completedAt: record.completedAt, notes: "Felt strong" },
    { action: "set_workout_note", mesocycleId: "meso-old", completedAt: NOW - 2 * DAY, notes: "Old note" },
    { action: "set_workout_note", mesocycleId: "meso-old", completedAt: NOW - 3 * DAY, notes: "No such workout" },
    { action: "log_set", exerciseIndex: 0, setIndex: 0, weight: 62.5, reps: 9, completed: true },
    { action: "edit_active_workout", exercises: [{ exerciseId: "bb-flat-bench", targetSets: 2, targetReps: 8 }] },
    { action: "set_workout_feedback", feedback: { jointIssues: "none", notes: "Good" } },
    { action: "set_exercise_feedback", exerciseIndex: 0, repsInReserve: 2 },
    { action: "finish_workout" }, { action: "cancel_workout" },
    ...[0, 1, 2, 7].flatMap(suggestionId => (["apply", "dismiss"] as const).map(decision => ({ action: "decide_review_suggestion", reviewId: FIXTURE_REVIEW_ID, suggestionId, decision }))),
    { action: "decide_review_suggestion", reviewId: OLD_REVIEW_ID, suggestionId: 0, decision: "dismiss" },
    { action: "decide_review_suggestion", reviewId: "00000000-0000-4000-8000-000000000000", suggestionId: 0, decision: "apply" },
  ];
}

/** The preview (or refusal) for a change, with random slugs and ids made stable so two runs compare. */
function outcome(state: Snapshot, operation: unknown) {
  let n = 0;
  try {
    const change = prepareChange(state, operation, NOW, () => `id-${n++}`);
    const slug = change.patch.shares?.[0]?.slug;
    const text = JSON.stringify(change);
    return JSON.parse(slug ? text.replaceAll(slug, "SLUG") : text);
  } catch (error) {
    return { refused: error instanceof AgentError ? error.code : String(error), message: (error as Error).message };
  }
}

test("a preview from the change's scoped read equals the preview from the full snapshot, refusals included", () => {
  for (const state of [connectorFixture(), connectorFixture(started)]) {
    for (const operation of operations(state)) {
      const request = changeReads(operationSchema.parse(operation));
      const scoped = asSnapshot(readFromSnapshot(state, request));
      assert.deepEqual(outcome(scoped, operation), outcome(state, operation), `${JSON.stringify(operation)} with ${JSON.stringify(request)}`);
    }
  }
});

test("common changes read only what they touch: no history, and one plan when one plan is named", () => {
  const read = (operation: unknown): ReadRequest => changeReads(operationSchema.parse(operation));
  assert.deepEqual(read({ action: "log_set", exerciseIndex: 0, setIndex: 0, weight: 60, reps: 10, completed: true }), { preferences: true });
  assert.deepEqual(read({ action: "rename_plan", mesocycleId: "meso-a", name: "Spring" }), { plans: { ids: ["meso-a"] } });
  assert.deepEqual(read({ action: "create_share_link", mesocycleId: "meso-a" }), { preferences: true, plans: { ids: ["meso-a"] }, shares: true });
  assert.equal(read({ action: "edit_week", mesocycleId: "meso-a", week: 2, workouts: weekTwo(connectorFixture()) }).history, undefined);
});

// Over the real MCP SDK: preview_change on a repository that answers scoped reads never loads the full snapshot.
const identity: Identity = { userId: "user-1", credentialId: "credential-1", scopes: [...scopes] };
function backend(initial: Snapshot, scoped: boolean) {
  const counts = { snapshot: 0, read: 0 };
  const previews: PreparedChange[] = [];
  const repo: AgentRepository = {
    authenticate: async () => identity,
    snapshot: async () => { counts.snapshot++; return structuredClone(initial); },
    ...(scoped ? { read: async (request: ReadRequest) => { counts.read++; return structuredClone(readFromSnapshot(initial, request)); } } : {}),
    preview: async (revision, change) => { previews.push(change); return { ...change, id: "00000000-0000-4000-8000-000000000001", revision, expiresAt: new Date(NOW + 900_000).toISOString() }; },
    apply: async () => assert.fail("no applies here"), audit: async () => [], undoPreview: async () => assert.fail("no undo here"),
  };
  return { counts, previews, repo };
}
async function connect(db: ReturnType<typeof backend>) {
  const handler = createMcpHandler({ verifyToken: async () => ({ userId: "user-1", clientId: "client-1" }), resource: "https://myoquant.com/mcp",
    issuer: "https://example.supabase.co/auth/v1", resourceMetadataUrl: "https://myoquant.com/.well-known/oauth-protected-resource", allowedOrigins: [],
    now: () => NOW, cache: new ResultCache(), repository: () => db.repo, authorize: async () => ({ tokenHash: "hash", identity: { ...identity, stateKey: "7:2:a" } }) });
  const client = new Client({ name: "preview-reads-test", version: "1.0.0" });
  await client.connect(new StreamableHTTPClientTransport(new URL("http://localhost/mcp"), {
    requestInit: { headers: { Authorization: "Bearer token" } }, fetch: async (input, init) => handler(new Request(input, init)) }));
  return client;
}

test("preview_change for logging a set, editing a week, renaming a plan and sharing a plan never loads the full snapshot", async () => {
  const cases: [Snapshot, unknown][] = [
    [connectorFixture(started), { action: "log_set", exerciseIndex: 0, setIndex: 0, weight: 62.5, reps: 9, completed: true }],
    [connectorFixture(), { action: "edit_week", mesocycleId: "meso-a", week: 2, workouts: weekTwo(connectorFixture()) }],
    [connectorFixture(), { action: "rename_plan", mesocycleId: "meso-a", name: "Spring" }],
    [connectorFixture(), { action: "create_share_link", mesocycleId: "meso-a" }],
  ];
  for (const [state, change] of cases) {
    const full = backend(state, false), scoped = backend(state, true);
    const a = await connect(full), b = await connect(scoped);
    try {
      for (const client of [a, b]) {
        const result = await client.callTool({ name: "preview_change", arguments: { change } });
        assert.ok(!result.isError, JSON.stringify(result.content));
      }
      assert.equal(scoped.counts.snapshot, 0, `${JSON.stringify(change)} loads no full snapshot`);
      assert.equal(scoped.counts.read, 1);
      const slug = (p: PreparedChange) => p.patch.shares?.[0]?.slug ?? "none";
      const stable = (p: PreparedChange) => JSON.parse(JSON.stringify(p).replaceAll(slug(p), "SLUG"));
      assert.deepEqual(stable(scoped.previews[0]), stable(full.previews[0]));
    } finally { await a.close(); await b.close(); }
  }
});
