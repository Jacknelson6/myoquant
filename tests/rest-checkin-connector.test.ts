// Rest day check-ins through the AI connector (spec #81, ticket #88), over the real MCP SDK: get_recovery reads the
// lifter's own check-ins (Oura readings stay out, ADR 0004), and log_rest_checkin (workouts:write) saves one with the
// app card's rules (src/lib/training/rest-checkin.ts), previewed, applied and undoable.
import test from "node:test";
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { createMcpHandler } from "../src/lib/agents/http.ts";
import { ResultCache } from "../src/lib/agents/cache.ts";
import { readFromSnapshot, type ReadRequest } from "../src/lib/agents/reads.ts";
import { AgentError, type AgentRepository, type Identity, type PreparedChange, type Preview, type Snapshot } from "../src/lib/agents/types.ts";
import { scopes, type Scope } from "../src/lib/agents/schema.ts";
import { dayBefore, localDay } from "../src/lib/training/recovery.ts";
import type { RestCheckin } from "../src/lib/training/types.ts";
import { applyPatch, completeSlot, fixtureSnapshot, NOW } from "./fixtures.ts";

const TODAY = localDay(NOW), YESTERDAY = dayBefore(TODAY, 1);
const options = { verifyToken: async () => ({ userId: "user-1", clientId: "client-1" }), resource: "https://myoquant.com/mcp",
  issuer: "https://example.supabase.co/auth/v1", resourceMetadataUrl: "https://myoquant.com/.well-known/oauth-protected-resource", allowedOrigins: [], now: () => NOW };

/** An in-memory backend with the database's apply, revision and undo rules (agent_apply, agent_undo_preview). */
function backend(initial: Snapshot, granted: Scope[]) {
  let state = structuredClone(initial);
  const identity: Identity = { userId: "user-1", credentialId: "credential-1", scopes: granted };
  const previews = new Map<string, Preview>(), audit = new Map<string, { change: PreparedChange; revision: number }>();
  const requests: ReadRequest[] = [];
  const repo: AgentRepository = {
    authenticate: async () => identity,
    snapshot: async () => structuredClone(state),
    read: async request => { requests.push(request); return structuredClone(readFromSnapshot(state, request)); },
    preview: async (revision, change) => {
      const p = { ...change, id: crypto.randomUUID(), revision, expiresAt: new Date(NOW + 900_000).toISOString() };
      previews.set(p.id, p); return p;
    },
    apply: async previewId => {
      const p = previews.get(previewId); assert.ok(p);
      if (p.revision !== state.revision) throw new AgentError("revision_conflict", "Create a fresh preview.");
      if (!identity.scopes.includes(p.scope)) throw new AgentError("insufficient_scope", "Scope missing.");
      state = applyPatch(state, p.patch); state.revision++;
      const auditId = crypto.randomUUID(); audit.set(auditId, { change: p, revision: state.revision });
      return { auditId, revision: state.revision };
    },
    audit: async () => [],
    undoPreview: async auditId => {
      const entry = audit.get(auditId); assert.ok(entry);
      if (!entry.change.undoable) throw new AgentError("history_is_immutable", "Locked.");
      if (entry.revision !== state.revision) throw new AgentError("undo_conflict", "Changed.");
      return repo.preview(state.revision, { ...entry.change, action: "undo", patch: entry.change.inverse, inverse: entry.change.patch });
    },
  };
  return { repo, requests, state: () => state };
}

async function connect(initial: Snapshot, granted: Scope[] = [...scopes]) {
  const db = backend(initial, granted);
  const handler = createMcpHandler({ ...options, cache: new ResultCache(), repository: () => db.repo,
    authorize: async () => ({ tokenHash: "hash", identity: { userId: "user-1", credentialId: "credential-1", scopes: granted } }) });
  const client = new Client({ name: "rest-checkin-test", version: "1.0.0" });
  await client.connect(new StreamableHTTPClientTransport(new URL("http://localhost/mcp"), {
    requestInit: { headers: { Authorization: "Bearer token" } }, fetch: async (input, init) => handler(new Request(input, init)) }));
  return { client, db };
}
async function raw(client: Client, name: string, args: Record<string, unknown> = {}) {
  const result = await client.callTool({ name, arguments: args });
  const text = String((result.content as { text: string }[])[0].text);
  return { isError: !!result.isError, text, body: text.startsWith("{") ? JSON.parse(text) : null };
}
async function call(client: Client, name: string, args: Record<string, unknown> = {}) {
  const { isError, body } = await raw(client, name, args);
  assert.ok(!isError, `${name}: ${JSON.stringify(body)}`);
  return body.data;
}
const log = (fields: Record<string, unknown>) => ({ change: { action: "log_rest_checkin", ...fields } });
async function logAndApply(client: Client, fields: Record<string, unknown>, key = `key-${crypto.randomUUID()}`) {
  const preview = await call(client, "preview_change", log(fields));
  return { preview, receipt: await call(client, "apply_change", { previewId: preview.id, idempotencyKey: key, confirmed: true }) };
}

/** Bench (Chest) trained yesterday, so Chest can be rated; the lifter checked in two days ago. */
function lifter(): Snapshot {
  const state = fixtureSnapshot();
  completeSlot(state, 1);
  state.mesocycles[0].completedWorkouts![0].completedAt = NOW - 86_400_000;
  state.restCheckins = [{ day: dayBefore(TODAY, 2), soreness: {}, sleep: "poor", energy: "run_down", updatedAt: NOW - 2 * 86_400_000 }];
  return state;
}

test("get_recovery lists the lifter's rest day check-ins newest first, and only the wearable link, never its readings", async () => {
  const state = lifter();
  state.restCheckins!.push({ day: YESTERDAY, soreness: { Chest: 2 }, sleep: "good", updatedAt: NOW - 1000 });
  state.wearable = { provider: "oura", status: "connected" };
  const { client, db } = await connect(state, ["data:read"]);
  try {
    const recovery = await call(client, "get_recovery");
    assert.deepEqual(recovery.restCheckins.items, [
      { day: YESTERDAY, soreness: { Chest: 2 }, sleep: "good", energy: null, updatedAt: new Date(NOW - 1000).toISOString() },
      { day: dayBefore(TODAY, 2), soreness: {}, sleep: "poor", energy: "run_down", updatedAt: new Date(NOW - 2 * 86_400_000).toISOString() }]);
    assert.equal(recovery.restCheckins.total, 2);
    assert.deepEqual(recovery.wearable, { provider: "oura", status: "connected", readingsShared: false });
    assert.doesNotMatch(JSON.stringify(recovery), /readiness|sleepMinutes|hrvMs/);
    const ranged = await call(client, "get_recovery", { from: new Date(`${YESTERDAY}T00:00:00Z`).toISOString() });
    assert.deepEqual(ranged.restCheckins.items.map((c: { day: string }) => c.day), [YESTERDAY], "from and to bound the days too");
    assert.ok(db.requests.some(r => r.restCheckins), "the check-ins come from the scoped read");
  } finally { await client.close(); }
});

test("log_rest_checkin saves today's answers with the app card's rules, and undo takes them back", async () => {
  const { client, db } = await connect(lifter());
  try {
    const { preview, receipt } = await logAndApply(client, { day: TODAY, soreness: { Chest: 1 }, sleep: "ok" });
    assert.equal(preview.undoable, true);
    assert.match(preview.summary, /rest day check-in/i);
    const saved = db.state().restCheckins!.find(c => c.day === TODAY);
    assert.deepEqual(saved, { day: TODAY, soreness: { Chest: 1 }, sleep: "ok", updatedAt: NOW } satisfies RestCheckin);
    const recovery = await call(client, "get_recovery");
    assert.equal(recovery.restCheckins.items[0].day, TODAY);

    const undo = await call(client, "preview_undo", { auditId: receipt.auditId });
    await call(client, "apply_change", { previewId: undo.id, idempotencyKey: "undo-key-1", confirmed: true });
    assert.equal(db.state().restCheckins!.some(c => c.day === TODAY), false, "undo removes a check-in the AI created");
    assert.equal(db.state().restCheckins!.length, 1, "the earlier check-in stays");
  } finally { await client.close(); }
});

test("answers given to the AI add to the day's check-in, and undo restores the earlier answers", async () => {
  const state = lifter(), earlier: RestCheckin = { day: TODAY, soreness: { Chest: 2 }, sleep: "good", updatedAt: NOW - 5000 };
  state.restCheckins!.push(earlier);
  const { client, db } = await connect(state);
  try {
    const { receipt } = await logAndApply(client, { day: TODAY, energy: "run_down" });
    assert.deepEqual(db.state().restCheckins!.find(c => c.day === TODAY), { ...earlier, energy: "run_down", updatedAt: NOW }, "untouched answers stay");
    const same = await raw(client, "preview_change", log({ day: TODAY, energy: "run_down" }));
    assert.ok(same.isError); assert.equal(same.body.error.code, "invalid_change", "the same answers again change nothing");
    const undo = await call(client, "preview_undo", { auditId: receipt.auditId });
    await call(client, "apply_change", { previewId: undo.id, idempotencyKey: "undo-key-2", confirmed: true });
    assert.deepEqual(db.state().restCheckins!.find(c => c.day === TODAY), earlier);
  } finally { await client.close(); }
});

test("soreness is taken only for muscles trained in the last three days, and only for the lifter's today", async () => {
  const { client } = await connect(lifter());
  try {
    const untrained = await raw(client, "preview_change", log({ day: TODAY, soreness: { Quads: 2 } }));
    assert.ok(untrained.isError);
    assert.equal(untrained.body.error.code, "muscle_not_trained");
    assert.match(untrained.body.error.message, /Quads/); assert.match(untrained.body.error.message, /Chest/);
    const future = await raw(client, "preview_change", log({ day: dayBefore(TODAY, -2), sleep: "good" }));
    assert.equal(future.body.error.code, "invalid_day");
    const old = await raw(client, "preview_change", log({ day: dayBefore(TODAY, 2), sleep: "good" }));
    assert.equal(old.body.error.code, "invalid_day", "no backfill: two days back is refused");
    for (const day of [YESTERDAY, dayBefore(TODAY, -1)]) {
      assert.equal((await raw(client, "preview_change", log({ day, sleep: "good" }))).isError, false, `${day}: one day either side of today is allowed for time zones`);
    }
    const undated = await raw(client, "preview_change", log({ sleep: "good" }));
    assert.ok(undated.isError); assert.match(undated.text, /day/, "the lifter's local day is required");
    const empty = await raw(client, "preview_change", log({ day: TODAY }));
    assert.equal(empty.body.error.code, "invalid_change", "an empty check-in is refused");
    const bad = await raw(client, "preview_change", log({ day: TODAY, sleep: "great" }));
    assert.ok(bad.isError); assert.match(bad.text, /sleep/, "answers outside the app's choices are refused");
  } finally { await client.close(); }
});

test("logging a check-in needs workouts:write; reading them needs only data:read", async () => {
  const { client } = await connect(lifter(), ["data:read", "plans:write"]);
  try {
    const attempt = await raw(client, "preview_change", log({ day: TODAY, sleep: "poor" }));
    assert.ok(attempt.isError); assert.equal(attempt.body.error.code, "insufficient_scope");
    assert.equal((await call(client, "get_recovery")).restCheckins.total, 1);
  } finally { await client.close(); }
});

test("the lifter's day decides, not the server's time zone: the same calls get the same answers in any zone", async () => {
  // NOW is 08:00 UTC on 15 January 2027: the lifter's local day is the 14th, 15th or 16th depending on where they are.
  const zone = process.env.TZ;
  const outcomes: string[] = [];
  try {
    for (const tz of ["UTC", "Pacific/Kiritimati", "Pacific/Pago_Pago", "America/Chicago"]) {
      process.env.TZ = tz;
      const { client } = await connect(lifter());
      try {
        const results = [];
        for (const day of ["2027-01-13", "2027-01-14", "2027-01-15", "2027-01-16", "2027-01-17"]) {
          const r = await raw(client, "preview_change", log({ day, soreness: { Chest: 1 } }));
          results.push(`${day}:${r.isError ? r.body.error.code : "ok"}`);
        }
        outcomes.push(results.join(" "));
      } finally { await client.close(); }
    }
  } finally { process.env.TZ = zone; if (zone === undefined) delete process.env.TZ; }
  assert.equal(outcomes[0], "2027-01-13:invalid_day 2027-01-14:ok 2027-01-15:ok 2027-01-16:ok 2027-01-17:invalid_day");
  assert.deepEqual(new Set(outcomes).size, 1, outcomes.join("\n"));
});

test("get_progress counts the lifter's check-in today in any server time zone", async () => {
  const zone = process.env.TZ;
  const xp: number[] = [];
  try {
    for (const tz of ["UTC", "Pacific/Pago_Pago", "Pacific/Kiritimati"]) {
      process.env.TZ = tz;
      const state = lifter();
      state.restCheckins!.push({ day: "2027-01-15", soreness: {}, sleep: "good", updatedAt: NOW });
      const { client } = await connect(state, ["data:read"]);
      try { xp.push((await call(client, "get_progress")).xp.bySource.restCheckin); } finally { await client.close(); }
    }
  } finally { process.env.TZ = zone; if (zone === undefined) delete process.env.TZ; }
  assert.deepEqual(xp, [10, 10, 10], "two check-in days, the lifter's today included, wherever the server runs");
});

test("export_data includes rest day check-ins, paged, as the app backup does", async () => {
  const state = lifter();
  state.restCheckins!.push({ day: YESTERDAY, soreness: { Chest: 2 }, sleep: "good", updatedAt: NOW - 1000 });
  const { client, db } = await connect(state, ["data:export"]);
  try {
    const first = await call(client, "export_data", { section: "restCheckins", limit: 1 });
    assert.equal(first.section, "restCheckins");
    assert.equal(first.total, 2); assert.equal(first.nextOffset, 1);
    const second = await call(client, "export_data", { section: "restCheckins", offset: 1, limit: 1, revision: first.revision });
    assert.deepEqual([...first.items, ...second.items], [state.restCheckins![0], state.restCheckins![1]], "raw records, oldest day first");
    assert.ok(db.requests.some(r => r.restCheckins && !r.plans), "reads only the check-ins");
  } finally { await client.close(); }
});
