import test from "node:test";
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { createMcpHandler } from "../src/lib/agents/http.ts";
import { AgentError, type AgentRepository, type Identity, type Preview, type Snapshot } from "../src/lib/agents/types.ts";
import { answeredChange, prepareChange } from "../src/lib/agents/domain.ts";
import { scopes, type Scope } from "../src/lib/agents/schema.ts";
import { analytics, trainingHistory } from "../src/lib/agents/analytics.ts";
import { progressFor } from "../src/lib/progress/engine.ts";
import { effectiveLandmarks } from "../src/lib/training/landmarks.ts";
import { getExerciseById } from "../src/lib/exercises.ts";
import { planMarkdown, planSnapshot } from "../src/lib/plan-export.ts";
import { applyPatch, completeSlot, completeThroughWeek, fixtureSnapshot, NOW } from "./fixtures.ts";

const token = "header.payload.signature";
const verifyToken = async (t: string) => { if (t !== token) throw new Error("bad"); return { userId: "user-1", clientId: "client-1" }; };
const GRANT_HASH = "grant-hash-from-resolver";
const resolveGrant = async (userId: string, clientId: string) => (userId === "user-1" && clientId === "client-1" ? GRANT_HASH : null);
const oauthOptions = { verifyToken, resolveGrant, resource: "https://myoquant.com/mcp", issuer: "https://example.supabase.co/auth/v1",
  resourceMetadataUrl: "https://myoquant.com/.well-known/oauth-protected-resource" };
/** readOnly: true grants data:read only; a list grants exactly those scopes. */
function backend(readOnly: boolean | Scope[] = false, initial: Snapshot = fixtureSnapshot()) {
  let state = structuredClone(initial), revoked = false, calls = 0;
  const identity: Identity = { userId: "user-1", credentialId: "credential-1", scopes: Array.isArray(readOnly) ? readOnly : readOnly ? ["data:read"] : [...scopes] };
  const drafts = new Map<string, Preview>();
  const receipts = new Map<string, { previewId: string; revision: number }>();
  const check = () => { if (revoked) throw new AgentError("invalid_token", "Revoked."); };
  const repo: AgentRepository = {
    authenticate: async () => { calls++; check(); return identity; },
    snapshot: async () => { check(); return structuredClone(state); },
    preview: async (revision, change) => { check(); const draft = { ...change, id: crypto.randomUUID(), revision, expiresAt: new Date(Date.now() + 900000).toISOString() }; drafts.set(draft.id, draft); return draft; },
    apply: async (previewId, key, recoveringWell) => {
      check(); const prior = receipts.get(key); if (prior) { if (prior.previewId !== previewId) throw new AgentError("idempotency_conflict", "Key reused."); return prior; }
      const draft = answeredChange(drafts.get(previewId)!, recoveringWell);
      if (draft.revision !== state.revision) throw new AgentError("revision_conflict", "Create a fresh preview.");
      if (!identity.scopes.includes(draft.scope)) throw new AgentError("insufficient_scope", "Scope missing.");
      state = applyPatch(state, draft.patch); state.revision++; state.epoch++;
      const receipt = { previewId, revision: state.revision }; receipts.set(key, receipt); return receipt;
    },
    audit: async () => [],
    undoPreview: async () => { throw new AgentError("undo_conflict", "Changed."); },
  };
  return { repo, read: () => state, revoke: () => { revoked = true; }, drift: () => { state.revision++; }, calls: () => calls };
}
async function connected(readOnly: boolean | Scope[] = false, initial?: Snapshot) {
  const db = backend(readOnly, initial);
  const handler = createMcpHandler({ ...oauthOptions, now: () => NOW, repository: hash => {
    assert.equal(hash, GRANT_HASH); return db.repo;
  }, allowedOrigins: ["https://myoquant.example"] });
  const client = new Client({ name: "myoquant-test-agent", version: "1.0.0" });
  const transport = new StreamableHTTPClientTransport(new URL("http://localhost/mcp"), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
    fetch: async (input, init) => handler(new Request(input, init)),
  });
  await client.connect(transport);
  return { client, handler, db };
}
function dataOf(result: Awaited<ReturnType<Client["callTool"]>>): Record<string, unknown> {
  assert.ok(Array.isArray(result.content));
  const first = result.content[0]; assert.equal(first.type, "text");
  return JSON.parse(String(first.text)).data;
}

test("real MCP SDK initializes, discovers tools/resources/prompts and reads profile", async () => {
  const { client, db } = await connected();
  try {
    const tools = await client.listTools();
    assert.ok(tools.tools.some(t => t.name === "preview_change"));
    assert.ok(tools.tools.some(t => t.name === "get_analytics"));
    assert.equal(tools.tools.find(t => t.name === "apply_change")?.annotations?.destructiveHint, true);
    const profile = dataOf(await client.callTool({ name: "get_profile", arguments: {} }));
    assert.equal((profile.profile as { name: string }).name, "Lifter");
    assert.equal((await client.listResources()).resources[0].uri, "myoquant://guide");
    assert.ok((await client.readResource({ uri: "myoquant://guide" })).contents.length);
    assert.equal((await client.listPrompts()).prompts.length, 2);
    assert.ok(db.calls() >= 6, "Every HTTP request reauthenticates");
  } finally { await client.close(); }
});

test("MCP preview leaves data untouched, applies once and reads the new state", async () => {
  const { client, db } = await connected();
  try {
    const result = await client.callTool({ name: "preview_change", arguments: { change: { action: "update_settings", settings: { name: "New name" } } } });
    assert.ok(!result.isError);
    const preview = dataOf(result);
    assert.equal(db.read().profile?.name, "Lifter");
    assert.ok(preview.diff); assert.ok(!("inverse" in preview));
    const args = { previewId: preview.id, idempotencyKey: "change-00001", confirmed: true };
    const receipt = await client.callTool({ name: "apply_change", arguments: args });
    assert.ok(!receipt.isError);
    const retry = await client.callTool({ name: "apply_change", arguments: args });
    assert.deepEqual(dataOf(retry), dataOf(receipt));
    assert.equal(db.read().profile?.name, "New name");
    assert.equal(db.read().revision, 8);
  } finally { await client.close(); }
});

test("an over-limit edit previews Recovering well? and apply_change takes the lifter's answer", async () => {
  const tight = fixtureSnapshot();
  tight.profile!.volumeLandmarks.Chest = { mv: 1, mev: 2, mav: 4, mrv: 6 };
  const edit = { action: "edit_week", mesocycleId: "meso-a", week: 1, workouts: tight.mesocycles[0].workouts.map(w => ({ id: w.id, name: w.name, dayOfWeek: w.dayOfWeek,
    exercises: w.exercises.map(e => ({ exerciseId: e.exerciseId, targetSets: e.exerciseId === "bb-flat-bench" ? 7 : e.targetSets, targetReps: e.targetReps })) })) };
  const bench = (s: Snapshot) => (s.mesocycles[0].weekWorkouts?.["1"] ?? s.mesocycles[0].workouts)[0].exercises[0].targetSets;
  const answered = async (recoveringWell?: boolean) => {
    const { client, db } = await connected(false, tight);
    try {
      const result = await client.callTool({ name: "preview_change", arguments: { change: edit } });
      assert.ok(!result.isError, "an over-limit edit is never refused");
      const preview = dataOf(result) as { id: string; recoveringWell: { question: string; over: { muscle: string; sets: number; limit: number }[]; note: string; trimmed: { summary: string; diff: unknown[] } } };
      assert.equal(preview.recoveringWell.question, "Recovering well?");
      assert.deepEqual(preview.recoveringWell.over.map(o => [o.muscle, o.sets, o.limit]), [["Chest", 7, 6]]);
      assert.match(preview.recoveringWell.note, /Chest 7 to 6 sets/);
      assert.ok(preview.recoveringWell.trimmed.diff.length, "the trimmed alternative is shown");
      assert.ok(!("patch" in preview.recoveringWell.trimmed));
      const receipt = await client.callTool({ name: "apply_change", arguments: { previewId: preview.id, idempotencyKey: "answer-0001", confirmed: true,
        ...(recoveringWell === undefined ? {} : { recoveringWell }) } });
      return { receipt, state: db.read() };
    } finally { await client.close(); }
  };
  const missing = await answered();
  assert.equal(missing.receipt.isError, true);
  assert.match(JSON.stringify(missing.receipt.content), /recovering_well_required/);
  assert.equal(bench(missing.state), 4, "nothing changes without an answer");
  const yes = await answered(true);
  assert.ok(!yes.receipt.isError);
  assert.equal(bench(yes.state), 7);
  assert.deepEqual(yes.state.mesocycles[0].goodRecoveryWeeks, [{ muscle: "Chest", week: 1 }]);
  const no = await answered(false);
  assert.ok(!no.receipt.isError);
  assert.equal(bench(no.state), 6);
  assert.equal(no.state.mesocycles[0].goodRecoveryWeeks, undefined);
});

test("read-only keys cannot discover or call write/export tools", async () => {
  const { client } = await connected(true);
  try {
    const names = (await client.listTools()).tools.map(t => t.name);
    assert.ok(!names.includes("apply_change")); assert.ok(!names.includes("preview_change")); assert.ok(!names.includes("export_data"));
    const attempt = await client.callTool({ name: "preview_change", arguments: { change: { action: "cancel_workout" } } });
    assert.equal(attempt.isError, true);
  } finally { await client.close(); }
});

test("schema rejects unconfirmed writes and arbitrary fields; conflict is an MCP tool error", async () => {
  const { client, db } = await connected();
  try {
    const preview = dataOf(await client.callTool({ name: "preview_change", arguments: { change: { action: "rename_routine", mesocycleId: "meso-a", name: "Rename" } } }));
    const unconfirmed = await client.callTool({ name: "apply_change", arguments: { previewId: preview.id, idempotencyKey: "change-00002", confirmed: false } });
    assert.equal(unconfirmed.isError, true);
    const injection = await client.callTool({ name: "preview_change", arguments: { change: { action: "update_settings", settings: { name: "N", user_id: "other-user" } } } });
    assert.equal(injection.isError, true);
    db.drift();
    const stale = await client.callTool({ name: "apply_change", arguments: { previewId: preview.id, idempotencyKey: "change-00003", confirmed: true } });
    assert.equal(stale.isError, true);
    assert.match(JSON.stringify(stale.content), /revision_conflict/);
  } finally { await client.close(); }
});

test("HTTP rejects absent credentials, hostile origins, malformed/oversized bodies and unsupported methods", async () => {
  const { client, handler } = await connected();
  try {
    assert.equal((await handler(new Request("http://localhost/mcp", { method: "POST" }))).status, 401);
    assert.equal((await handler(new Request("http://localhost/mcp", { method: "OPTIONS", headers: { Origin: "https://evil.example" } }))).status, 403);
    assert.equal((await handler(new Request("http://localhost/mcp", { method: "OPTIONS", headers: { Origin: "https://myoquant.example" } }))).status, 204);
    const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
    assert.equal((await handler(new Request("http://localhost/mcp", { headers }))).status, 405);
    assert.equal((await handler(new Request("http://localhost/mcp", { method: "POST", headers, body: "{" }))).status, 400);
    assert.equal((await handler(new Request("http://localhost/mcp", { method: "POST", headers, body: "x".repeat(1_000_001) }))).status, 413);
  } finally { await client.close(); }
});

test("revocation terminates access on the next request, including discovery", async () => {
  const { client, db } = await connected();
  db.revoke();
  try { await assert.rejects(() => client.listTools()); } finally { await client.close(); }
});

test("analytics deduplicates mirrored history and uses the app's logged-set and 1RM rules", () => {
  const state = fixtureSnapshot(); completeSlot(state, 1);
  const slot = state.mesocycles[0].completedWorkouts![0];
  // A bodyweight set (0 load, real reps) counts; a skipped set (0 reps) and an unfinished set do not.
  slot.exercises[0].sets.push({ weight: 0, reps: 10, completed: true }, { weight: 0, reps: 0, completed: true }, { weight: 100, reps: 10, completed: false });
  state.history.push({ id: "mirror", name: "Push", mesocycleId: "meso-a", dayOfWeek: 1, completed: true, completedAt: slot.completedAt, exercises: structuredClone(slot.exercises) });
  assert.equal(trainingHistory(state).length, 1);
  const result = analytics(state);
  assert.equal(result.loggedSets, 2); assert.equal(result.volumeLoad, 600);
  assert.equal(result.byMuscle.Chest.weightedSets, 2);
  assert.equal(result.byMuscle.Triceps.weightedSets, 1);
  assert.equal(result.byExercise[0].bestEstimated1RM, 80);
});

test("unauthenticated requests point clients at the resource metadata", async () => {
  const handler = createMcpHandler({ ...oauthOptions, repository: () => backend().repo, allowedOrigins: [] });
  const res = await handler(new Request("https://myoquant.com/mcp", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }));
  assert.equal(res.status, 401);
  assert.equal(res.headers.get("www-authenticate"), 'Bearer resource_metadata="https://myoquant.com/.well-known/oauth-protected-resource"');
});

test("a bearer that fails verification gets the invalid_token challenge", async () => {
  const handler = createMcpHandler({ ...oauthOptions, repository: () => assert.fail("repository must not be built"), allowedOrigins: [] });
  const res = await handler(new Request("https://myoquant.com/mcp", { method: "POST", headers: { authorization: "Bearer bogus", "content-type": "application/json" }, body: "{}" }));
  assert.equal(res.status, 401);
  assert.match(res.headers.get("www-authenticate")!, /resource_metadata="https:\/\/myoquant\.com\/\.well-known\/oauth-protected-resource", error="invalid_token"/);
});

test("protected resource metadata is unauthenticated, CORS-open and names the Supabase issuer", async () => {
  const handler = createMcpHandler({ ...oauthOptions, repository: () => backend().repo, allowedOrigins: [] });
  for (const path of ["/functions/v1/myoquant-mcp/.well-known/oauth-protected-resource", "/.well-known/oauth-protected-resource/mcp"]) {
    const res = await handler(new Request(`https://x.supabase.co${path}`));
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("access-control-allow-origin"), "*");
    const body = await res.json();
    assert.deepEqual(body.authorization_servers, ["https://example.supabase.co/auth/v1"]);
    assert.equal(body.resource, "https://myoquant.com/mcp");
    assert.deepEqual(body.scopes_supported, ["openid", "offline_access"], "only scopes Supabase Auth accepts; app permissions come from the consent page");
  }
});

test("metadata preflight returns 204 with open CORS before the origin check", async () => {
  const handler = createMcpHandler({ ...oauthOptions, repository: () => backend().repo, allowedOrigins: [] });
  const res = await handler(new Request("https://x.supabase.co/.well-known/oauth-protected-resource", { method: "OPTIONS", headers: { origin: "https://evil.example" } }));
  assert.equal(res.status, 204);
  assert.equal(res.headers.get("access-control-allow-origin"), "*");
  assert.equal(res.headers.get("access-control-allow-methods"), "GET, OPTIONS");
  assert.equal(res.headers.get("access-control-allow-headers"), "mcp-protocol-version, content-type");
});

test("the repository receives exactly the hash resolveGrant returns for the verified subject", async () => {
  let seen = "", resolved: [string, string] | undefined;
  const handler = createMcpHandler({ ...oauthOptions,
    resolveGrant: async (u, c) => { resolved = [u, c]; return "opaque-secret-hash"; },
    repository: h => { seen = h; return backend().repo; }, allowedOrigins: [] });
  const res = await handler(new Request("https://myoquant.com/mcp", { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }) }));
  assert.equal(res.status, 200);
  assert.equal(seen, "opaque-secret-hash");
  assert.deepEqual(resolved, ["user-1", "client-1"]);
});

test("a missing or revoked grant is a 401 invalid_token and never reaches the repository", async () => {
  const handler = createMcpHandler({ ...oauthOptions, resolveGrant: async () => null,
    repository: () => assert.fail("repository must not be built"), allowedOrigins: [] });
  const res = await handler(new Request("https://myoquant.com/mcp", { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: "{}" }));
  assert.equal(res.status, 401);
  assert.match(res.headers.get("www-authenticate")!, /error="invalid_token"/);
  assert.match(JSON.stringify(await res.json()), /not connected|revoked/);
});

test("the MCP route stays POST-only for authenticated GETs", async () => {
  const handler = createMcpHandler({ ...oauthOptions, repository: () => backend().repo, allowedOrigins: [] });
  const res = await handler(new Request("https://myoquant.com/mcp", { headers: { authorization: `Bearer ${token}` } }));
  assert.equal(res.status, 405);
});

// ---- A1: engine state over MCP ------------------------------------------------------------

type Json = Record<string, unknown>;
/** Week 1 done with a stimulus check on bench, week 2 started (and so decided) through the MCP domain. */
function weekTwoStarted(): Snapshot {
  let state = fixtureSnapshot(); completeThroughWeek(state, 1);
  state.mesocycles[0].completedWorkouts![0].exercises[0].stimulus = { challenge: 0, pump: 0 };
  state.mesocycles[0].completedWorkouts![0].exercises[0].repsInReserve = 2;
  state = applyPatch(state, prepareChange(state, { action: "start_workout", mesocycleId: "meso-a", workoutId: "workout-a", week: 2 }, NOW).patch);
  return state;
}

test("get_routine exposes per-set targets, reasons, the week's decided sets, recovery weeks and proposals", async () => {
  const { client } = await connected(false, weekTwoStarted());
  try {
    const routine = dataOf(await client.callTool({ name: "get_routine", arguments: { mesocycleId: "meso-a" } }));
    assert.equal(routine.week, 2);
    const workouts = routine.workouts as Json[];
    const session = workouts[0].session as Json[];
    assert.ok(session.length > 0, "each open slot carries its session targets");
    for (const ex of session) {
      assert.equal(typeof ex.targetReason, "string");
      assert.equal(typeof ex.targetRIR, "number");
      assert.ok((ex.sets as Json[]).every(s => typeof (s.target as Json).weight === "number" && typeof (s.target as Json).reps === "number"));
    }
    const weekSets = routine.weekSets as { week: number; decided: boolean; muscles: Json[] };
    assert.equal(weekSets.week, 2); assert.equal(weekSets.decided, true);
    const chest = weekSets.muscles.find(m => m.muscle === "Chest")!;
    assert.equal(chest.plannedSets, 10);
    assert.equal(chest.sets, 4, "the stimulus check wanted more, but the one chest exercise holds 4 sets");
    assert.match(String(chest.reason), /chest exercises can hold 4 sets/i);
    assert.deepEqual(routine.recoveryWeeks, []);
    assert.ok(Array.isArray(routine.proposals));
    assert.ok((routine.adaptiveSets as Json).Chest);
  } finally { await client.close(); }
});

test("get_active_workout includes the per-set targets and the owning block's engine state", async () => {
  const { client } = await connected(false, weekTwoStarted());
  try {
    const data = dataOf(await client.callTool({ name: "get_active_workout", arguments: {} }));
    const workout = data.workout as { exercises: { targetReason?: string; targetRIR?: number; sets: { target?: unknown }[] }[] };
    assert.ok(workout.exercises.every(e => e.targetReason && typeof e.targetRIR === "number" && e.sets.every(s => s.target)));
    assert.equal((data.weekSets as { week: number }).week, 2);
    assert.deepEqual(data.recoveryWeeks, []);
    assert.ok(Array.isArray(data.proposals));
  } finally { await client.close(); }
});

test("mesocycle tool names alias the routine tools, which are marked deprecated", async () => {
  const { client } = await connected(false, weekTwoStarted());
  try {
    const tools = (await client.listTools()).tools;
    for (const name of ["list_mesocycles", "get_mesocycle"]) assert.ok(tools.some(t => t.name === name), name);
    assert.match(tools.find(t => t.name === "list_routines")!.description!, /deprecated/i);
    assert.match(tools.find(t => t.name === "get_routine")!.description!, /deprecated/i);
    assert.deepEqual(dataOf(await client.callTool({ name: "list_mesocycles", arguments: {} })), dataOf(await client.callTool({ name: "list_routines", arguments: {} })));
    assert.deepEqual(dataOf(await client.callTool({ name: "get_mesocycle", arguments: { mesocycleId: "meso-a" } })),
      dataOf(await client.callTool({ name: "get_routine", arguments: { mesocycleId: "meso-a" } })));
    const preview = await client.callTool({ name: "preview_change", arguments: { change: { action: "set_mesocycle_active", mesocycleId: "meso-a", active: false } } });
    assert.equal(preview.isError, true, "the alias reaches the same guard (an in-progress workout blocks it)");
    assert.match(JSON.stringify(preview.content), /Finish or cancel/);
  } finally { await client.close(); }
});

test("analytics reports engine week decisions, reps left and trends instead of legacy suggestions", () => {
  const result = analytics(weekTwoStarted()) as Json;
  assert.ok(!("suggestions" in result), "the legacy suggestions are gone");
  const engine = result.engine as { currentWeek: number; weekDecisions: { week: number; decided: boolean; muscles: Json[] }[]; recentRepsInReserve: Json[]; performance: Json[]; proposals: unknown[] };
  assert.equal(engine.currentWeek, 2);
  const week2 = engine.weekDecisions.find(w => w.week === 2)!;
  assert.equal(week2.decided, true);
  const chest = week2.muscles.find(m => m.muscle === "Chest")!;
  assert.equal(chest.sets, 4, "capped to what the one chest exercise can hold");
  assert.match(String(chest.reason), /chest exercises can hold 4 sets/i);
  assert.deepEqual(engine.recentRepsInReserve[0], { completedAt: NOW - 1000, week: 1, exerciseId: "bb-flat-bench", repsInReserve: 2, targetRIR: null });
  assert.ok(engine.performance.some(p => p.exerciseId === "bb-flat-bench" && p.trend === "same"));
  assert.ok(Array.isArray(engine.proposals));
});

test("get_progress counts the lifter's Rest day check-ins like the app (daily streak and check-in XP)", async () => {
  const snap = fixtureSnapshot(); completeThroughWeek(snap, 1);
  const day = (t: number) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
  snap.restCheckins = [1, 2, 3].map(n => ({ day: day(NOW - n * 864e5), soreness: {}, updatedAt: NOW - n * 864e5 }));
  const app = progressFor(snap, NOW);
  assert.ok(app.xp.bySource.restCheckin > 0);
  const { client } = await connected(true, snap);
  try {
    const progress = dataOf(await client.callTool({ name: "get_progress", arguments: {} }));
    assert.deepEqual(progress.streak, JSON.parse(JSON.stringify(app.streak)));
    assert.deepEqual(progress.xp, JSON.parse(JSON.stringify(app.xp)));
  } finally { await client.close(); }
});

test("get_progress returns the progress engine's output for the snapshot and writes nothing", async () => {
  const snap = fixtureSnapshot(); completeThroughWeek(snap, 1);
  for (const readOnly of [true, false]) {
    const { client, db } = await connected(readOnly, snap);
    try {
      const tool = (await client.listTools()).tools.find(t => t.name === "get_progress");
      assert.ok(tool, "get_progress is offered to every grant");
      assert.equal(tool.annotations?.readOnlyHint, true);
      const before = JSON.stringify(db.read());
      const progress = dataOf(await client.callTool({ name: "get_progress", arguments: {} }));
      assert.deepEqual(progress.streak, JSON.parse(JSON.stringify(progressFor(snap, NOW).streak)));
      assert.deepEqual(progress.xp, JSON.parse(JSON.stringify(progressFor(snap, NOW).xp)));
      assert.ok((progress.xp as { total: number }).total > 0);
      assert.deepEqual(progress.badges, JSON.parse(JSON.stringify(progressFor(snap, NOW).badges)));
      assert.ok((progress.badges as { id: string; tier: number }[]).some(b => b.id === "first-session" && b.tier === 1));
      assert.match(tool.description ?? "", /level/);
      assert.match(tool.description ?? "", /badges/);
      assert.equal(JSON.stringify(db.read()), before, "no progress state is written");
    } finally { await client.close(); }
  }
});

test("plan menu actions: preview then apply under plans:write, refusals carry a stable code, other grants cannot use them", async () => {
  const { client, db } = await connected();
  try {
    const preview = dataOf(await client.callTool({ name: "preview_change", arguments: { change: { action: "skip_week", mesocycleId: "meso-a" } } }));
    assert.equal(preview.action, "skip_week");
    assert.ok(Array.isArray(preview.diff) && preview.diff.length > 0);
    assert.equal(preview.undoable, true);
    await client.callTool({ name: "apply_change", arguments: { previewId: preview.id, idempotencyKey: "skip-week-0001", confirmed: true } });
    assert.equal(db.read().mesocycles[0].skippedWorkouts?.length, 2);
    const refused = await client.callTool({ name: "preview_change", arguments: { change: { action: "delete_plan", mesocycleId: "meso-other" } } });
    assert.equal(refused.isError, true);
    const ended = dataOf(await client.callTool({ name: "preview_change", arguments: { change: { action: "end_plan", mesocycleId: "meso-a" } } }));
    await client.callTool({ name: "apply_change", arguments: { previewId: ended.id, idempotencyKey: "end-plan-0001", confirmed: true } });
    const again = await client.callTool({ name: "preview_change", arguments: { change: { action: "end_plan", mesocycleId: "meso-a" } } });
    assert.equal(again.isError, true);
    assert.deepEqual(JSON.parse(String((again.content as { text: string }[])[0].text)).error.code, "plan_not_active");
  } finally { await client.close(); }
  const reader = await connected(true);
  try {
    assert.ok(!(await reader.client.listTools()).tools.some(t => t.name === "preview_change"), "a read-only grant cannot see write tools");
  } finally { await reader.client.close(); }
  const lifter = await connected(["data:read", "workouts:write"]);
  try {
    for (const change of [{ action: "skip_week", mesocycleId: "meso-a" }, { action: "duplicate_plan", mesocycleId: "meso-a", name: "Copy" }, { action: "end_plan", mesocycleId: "meso-a" }, { action: "rename_plan", mesocycleId: "meso-a", name: "X" }, { action: "delete_plan", mesocycleId: "meso-a" }]) {
      const attempt = await lifter.client.callTool({ name: "preview_change", arguments: { change } });
      assert.equal(attempt.isError, true);
      assert.match(JSON.stringify(attempt.content), /insufficient_scope/);
    }
  } finally { await lifter.client.close(); }
});

test("settings parity (#72): set_workout_note needs workouts:write; update_settings makes a landmark automatic under settings:write", async () => {
  const finished = fixtureSnapshot(); completeSlot(finished, 1);
  const record = finished.mesocycles[0].completedWorkouts![0];
  finished.history.push({ id: `workout-a-${record.completedAt}`, name: "Push", dayOfWeek: 1, completed: true, exercises: record.exercises, mesocycleId: "meso-a", completedAt: record.completedAt });
  const note = { action: "set_workout_note", mesocycleId: "meso-a", completedAt: record.completedAt, notes: "Short on time." };
  const lifter = await connected(["data:read", "workouts:write"], finished);
  try {
    const preview = dataOf(await lifter.client.callTool({ name: "preview_change", arguments: { change: note } }));
    assert.equal(preview.action, "set_workout_note");
    await lifter.client.callTool({ name: "apply_change", arguments: { previewId: preview.id, idempotencyKey: "workout-note-0001", confirmed: true } });
    assert.equal(lifter.db.read().mesocycles[0].completedWorkouts![0].feedback?.notes, "Short on time.");
    assert.equal(lifter.db.read().history[0].feedback?.notes, "Short on time.");
    const open = await lifter.client.callTool({ name: "preview_change", arguments: { change: { ...note, completedAt: 1 } } });
    assert.equal(JSON.parse(String((open.content as { text: string }[])[0].text)).error.code, "workout_not_finished");
    const settings = await lifter.client.callTool({ name: "preview_change", arguments: { change: { action: "update_settings", settings: { volumeLandmarks: { Chest: "automatic" } } } } });
    assert.match(JSON.stringify(settings.content), /insufficient_scope/);
  } finally { await lifter.client.close(); }
  const tuner = await connected(["data:read", "settings:write"], finished);
  try {
    const attempt = await tuner.client.callTool({ name: "preview_change", arguments: { change: note } });
    assert.match(JSON.stringify(attempt.content), /insufficient_scope/);
    const set = dataOf(await tuner.client.callTool({ name: "preview_change", arguments: { change: { action: "update_settings", settings: { volumeLandmarks: { Chest: { mv: 4, mev: 9, mav: 15, mrv: 21 } } } } } }));
    await tuner.client.callTool({ name: "apply_change", arguments: { previewId: set.id, idempotencyKey: "landmark-0001", confirmed: true } });
    const reset = dataOf(await tuner.client.callTool({ name: "preview_change", arguments: { change: { action: "update_settings", settings: { volumeLandmarks: { Chest: "automatic" } } } } }));
    await tuner.client.callTool({ name: "apply_change", arguments: { previewId: reset.id, idempotencyKey: "landmark-0002", confirmed: true } });
    const profile = dataOf(await tuner.client.callTool({ name: "get_profile", arguments: {} }));
    assert.deepEqual(profile.effectiveVolumeLandmarks, effectiveLandmarks({ profile: fixtureSnapshot().profile!, mesocycles: finished.mesocycles }));
  } finally { await tuner.client.close(); }
});

test("share links and export (#71): links via preview and apply under plans:write, listing and markdown under data:read", async () => {
  const state = fixtureSnapshot();
  state.shares = [{ slug: "OtherPlan001", mesocycleId: "meso-old", createdAt: NOW - 5000, revokedAt: null }];
  const lifter = await connected(["data:read", "plans:write"], state);
  try {
    const markdown = dataOf(await lifter.client.callTool({ name: "export_plan", arguments: { mesocycleId: "meso-a" } }));
    assert.equal(markdown.markdown, planMarkdown(planSnapshot(state.mesocycles[0], id => getExerciseById(id))), "the app's Copy as markdown");
    assert.equal(markdown.fileName, "four-week-block.md");
    const missing = await lifter.client.callTool({ name: "export_plan", arguments: { mesocycleId: "nope" } });
    assert.match(JSON.stringify(missing.content), /not_found/);

    const preview = dataOf(await lifter.client.callTool({ name: "preview_change", arguments: { change: { action: "create_share_link", mesocycleId: "meso-a" } } }));
    assert.equal(preview.action, "create_share_link");
    await lifter.client.callTool({ name: "apply_change", arguments: { previewId: preview.id, idempotencyKey: "share-link-0001", confirmed: true } });
    const listed = dataOf(await lifter.client.callTool({ name: "list_share_links", arguments: { mesocycleId: "meso-a" } }));
    const items = listed.items as { slug: string; url: string; live: boolean; planName: string | null }[];
    assert.equal(items.length, 1, "filtered to the plan");
    assert.equal(items[0].url, `https://myoquant.com/p?s=${items[0].slug}`, "the MCP resource's origin serves the share page");
    assert.deepEqual([items[0].live, items[0].planName], [true, "Four-week block"]);
    assert.equal((dataOf(await lifter.client.callTool({ name: "list_share_links", arguments: {} })).items as unknown[]).length, 2);

    const revoke = dataOf(await lifter.client.callTool({ name: "preview_change", arguments: { change: { action: "revoke_share_link", slug: items[0].slug } } }));
    assert.equal(revoke.undoable, true, "undo brings the link back");
    await lifter.client.callTool({ name: "apply_change", arguments: { previewId: revoke.id, idempotencyKey: "share-link-0002", confirmed: true } });
    const after = dataOf(await lifter.client.callTool({ name: "list_share_links", arguments: { mesocycleId: "meso-a" } }));
    assert.equal((after.items as { live: boolean }[])[0].live, false);
  } finally { await lifter.client.close(); }
  const reader = await connected(["data:read", "workouts:write"]);
  try {
    assert.ok(dataOf(await reader.client.callTool({ name: "export_plan", arguments: { mesocycleId: "meso-a" } })).markdown);
    const attempt = await reader.client.callTool({ name: "preview_change", arguments: { change: { action: "create_share_link", mesocycleId: "meso-a" } } });
    assert.match(JSON.stringify(attempt.content), /insufficient_scope/);
  } finally { await reader.client.close(); }
});

test("get_profile's learned limits include rest day check-ins (#85)", async () => {
  const state = fixtureSnapshot();
  const DAY = 86_400_000, start = new Date(2026, 0, 5, 18).getTime();
  const day = (t: number) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
  const meso = state.mesocycles[0];
  meso.active = false; meso.durationWeeks = 6; meso.createdAt = start - DAY;
  meso.completedWorkouts = [10, 11, 12, 13, 14, 10].map((reps, i) => ({ workoutId: meso.workouts[0].id, week: i + 1, completedAt: start + i * 7 * DAY,
    checkIn: i ? { Chest: 1 as const } : undefined,
    exercises: [{ exerciseId: "bb-flat-bench", targetSets: i === 5 ? 6 : 12, targetReps: reps,
      sets: Array.from({ length: i === 5 ? 6 : 12 }, () => ({ weight: 60, reps, completed: true, target: { weight: 60, reps } })) }] }));
  const without = effectiveLandmarks({ profile: state.profile!, mesocycles: state.mesocycles }).Chest.mrv;
  state.restCheckins = [0, 1, 2, 3].map(i => ({ day: day(start + i * 7 * DAY + 2 * DAY), soreness: { Chest: 2 as const }, updatedAt: start + i * 7 * DAY + 2 * DAY }));
  const { client } = await connected(true, state);
  try {
    const profile = dataOf(await client.callTool({ name: "get_profile", arguments: {} }));
    const chest = (profile.effectiveVolumeLandmarks as Record<string, { mrv: number }>).Chest;
    assert.ok(chest.mrv < without, `lingering soreness lowered the limit: ${chest.mrv} vs ${without}`);
    assert.deepEqual(profile.effectiveVolumeLandmarks, effectiveLandmarks({ profile: state.profile!, mesocycles: state.mesocycles, restCheckins: state.restCheckins }));
  } finally { await client.close(); }
});
