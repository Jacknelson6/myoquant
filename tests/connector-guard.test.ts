// Plain refusals, call logs and rate limits at the connector's edge (#74): JSON-RPC calls through the real MCP SDK
// client into the HTTP handler, with an in-memory repository that refuses exactly as the database does (refusalFrom).
import test from "node:test";
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { createMcpHandler, type CallLog } from "../src/lib/agents/http.ts";
import { refusalFrom, REFUSALS } from "../src/lib/agents/errors.ts";
import { answeredChange } from "../src/lib/agents/domain.ts";
import { scopes, type Scope } from "../src/lib/agents/schema.ts";
import { AgentError, type AgentRepository, type Identity, type Preview } from "../src/lib/agents/types.ts";
import { applyPatch, fixtureSnapshot, NOW, weekEdit } from "./fixtures.ts";

const token = "header.payload.signature";
const ONE_SENTENCE = /^[^\n]+[.!?]$/;
const isOneSentence = (text: string) => ONE_SENTENCE.test(text) && !/[.!?]\s+\S/.test(text);

/** The database's refusal for the next apply, if any (raised as the SQL function would, then mapped by refusalFrom). */
interface Backend { refuseApply?: string; rateLimited?: number }
function connect(granted: Scope[] = [...scopes], logs: CallLog[] = [], initial = fixtureSnapshot()) {
  let state = initial;
  state.profile!.name = "Secret Lifter Name";
  state.profile!.notes = "SECRET-NOTE left knee";
  const backend: Backend = {};
  const identity: Identity = { userId: "user-secret-id", credentialId: "credential-1", scopes: granted };
  const previews = new Map<string, Preview>();
  const repo: AgentRepository = {
    authenticate: async () => identity,
    snapshot: async () => structuredClone(state),
    preview: async (revision, change) => { const p = { ...change, id: crypto.randomUUID(), revision, expiresAt: new Date(NOW + 900_000).toISOString() }; previews.set(p.id, p); return p; },
    apply: async (previewId, _key, recoveringWell) => {
      if (backend.refuseApply) throw refusalFrom({ message: backend.refuseApply });
      state = applyPatch(state, answeredChange(previews.get(previewId)!, recoveringWell).patch); state.revision++;
      return { auditId: crypto.randomUUID(), revision: state.revision };
    },
    audit: async () => [],
    undoPreview: async () => { throw refusalFrom({ message: "undo_conflict" }); },
  };
  const handler = createMcpHandler({
    verifyToken: async t => { if (t !== token) throw new Error("bad"); return { userId: "user-secret-id", clientId: "client-1" }; },
    authorize: async () => {
      if (backend.rateLimited) throw refusalFrom({ message: "rate_limit_exceeded", details: String(backend.rateLimited) });
      return { tokenHash: "grant-hash", identity };
    },
    repository: () => repo, now: () => NOW, allowedOrigins: [], log: line => logs.push(line),
    resource: "https://myoquant.com/mcp", issuer: "https://example.supabase.co/auth/v1", resourceMetadataUrl: "https://myoquant.com/.well-known/oauth-protected-resource",
  });
  const client = new Client({ name: "guard-test", version: "1.0.0" });
  const transport = new StreamableHTTPClientTransport(new URL("http://localhost/mcp"), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } }, fetch: async (input, init) => handler(new Request(input, init)),
  });
  return { client, handler, backend, logs, connected: client.connect(transport) };
}
/** The tool's refusal as an agent reads it: { code, message }. */
function refusalOf(result: Awaited<ReturnType<Client["callTool"]>>) {
  assert.equal(result.isError, true, JSON.stringify(result.content));
  return JSON.parse(String((result.content as { text: string }[])[0].text)).error as { code: string; message: string };
}
const previewId = async (client: Client, change: unknown) => {
  const result = await client.callTool({ name: "preview_change", arguments: { change } });
  return JSON.parse(String((result.content as { text: string }[])[0].text)).data.id as string;
};

test("every database refusal reaches the agent as its stable code and one plain sentence", async () => {
  const { client, backend, connected } = connect();
  await connected;
  try {
    for (const code of Object.keys(REFUSALS)) {
      assert.ok(isOneSentence(REFUSALS[code]), `${code}: "${REFUSALS[code]}"`);
      backend.refuseApply = code;
      const id = await previewId(client, { action: "rename_plan", mesocycleId: "meso-a", name: "Renamed" });
      const refusal = refusalOf(await client.callTool({ name: "apply_change", arguments: { previewId: id, idempotencyKey: `apply-${code}`, confirmed: true } }));
      assert.deepEqual(refusal, { code, message: REFUSALS[code] });
    }
  } finally { await client.close(); }
});

test("named refusals: stale preview, revision conflict, locked history, an unanswered Recovering well?, missing permission", async () => {
  const { client, backend, connected } = connect(["data:read", "workouts:write"]);
  await connected;
  try {
    const apply = async (code: string) => {
      backend.refuseApply = code;
      const id = await previewId(client, { action: "start_workout", mesocycleId: "meso-a", workoutId: "workout-a", week: 1 });
      return refusalOf(await client.callTool({ name: "apply_change", arguments: { previewId: id, idempotencyKey: `named-${code}`, confirmed: true } }));
    };
    assert.equal((await apply("preview_expired")).code, "preview_expired");
    assert.equal((await apply("revision_conflict")).code, "revision_conflict");
    assert.match((await apply("history_is_immutable")).message, /locked/);
    const permission = refusalOf(await client.callTool({ name: "preview_change", arguments: { change: { action: "skip_week", mesocycleId: "meso-a" } } }));
    assert.equal(permission.code, "insufficient_scope");
    assert.ok(isOneSentence(permission.message), permission.message);
  } finally { await client.close(); }

  const tight = fixtureSnapshot();
  tight.profile!.volumeLandmarks.Chest = { mv: 1, mev: 2, mav: 4, mrv: 6 };
  const planner = connect(["data:read", "plans:write"], [], tight);
  await planner.connected;
  try {
    // Over a Limit is a question, never a refusal (#82): the preview asks, and an apply without the answer is refused.
    const edit = weekEdit(tight, 3); edit.workouts[0].exercises[0].targetSets = 7;
    const preview = await planner.client.callTool({ name: "preview_change", arguments: { change: edit } });
    assert.ok(!preview.isError);
    const { id } = JSON.parse(String((preview.content as { text: string }[])[0].text)).data;
    const over = refusalOf(await planner.client.callTool({ name: "apply_change", arguments: { previewId: id, idempotencyKey: "apply-over-limit", confirmed: true } }));
    assert.equal(over.code, "recovering_well_required");
    assert.ok(isOneSentence(over.message), over.message);
    assert.match(over.message, /Recovering well\?/);
  } finally { await planner.client.close(); }
});

test("a rate-limited call is HTTP 429 with Retry-After and the retry hint in the body", async () => {
  const { client, handler, backend, connected } = connect();
  await connected;
  try {
    backend.rateLimited = 7;
    const response = await handler(new Request("http://localhost/mcp", { method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 9, method: "tools/call", params: { name: "get_profile", arguments: {} } }) }));
    assert.equal(response.status, 429);
    assert.equal(response.headers.get("Retry-After"), "7");
    const body = await response.json();
    assert.equal(body.error, "rate_limit_exceeded");
    assert.equal(body.retryAfter, 7);
    assert.ok(isOneSentence(body.message), body.message);
  } finally { await client.close(); }
});

test("each call logs one line with tool, duration and outcome, and never training data", async () => {
  const logs: CallLog[] = [];
  const { client, backend, connected } = connect([...scopes], logs);
  await connected;
  try {
    const before = logs.length;
    await client.callTool({ name: "get_profile", arguments: {} });
    await client.callTool({ name: "get_workout_history", arguments: {} });
    const id = await previewId(client, { action: "update_settings", settings: { notes: "SECRET-NOTE-2 shoulder", name: "Another Secret" } });
    await client.callTool({ name: "apply_change", arguments: { previewId: id, idempotencyKey: "log-apply-0001", confirmed: true } });
    await client.callTool({ name: "preview_change", arguments: { change: { action: "delete_plan", mesocycleId: "meso-missing" } } });
    backend.refuseApply = "revision_conflict";
    await client.callTool({ name: "apply_change", arguments: { previewId: id, idempotencyKey: "log-apply-0002", confirmed: true } });
    await client.callTool({ name: "get_nothing", arguments: { note: "SECRET-NOTE-3" } }).catch(() => undefined);
    // The SDK client also opens (and is refused) a GET event stream; that is logged as its own line.
    const calls = logs.slice(before).filter(c => c.method === "tools/call");
    assert.equal(calls.length, 7, `one line per call: ${JSON.stringify(calls)}`);
    assert.deepEqual(calls.map(c => [c.tool, c.action ?? null, c.outcome]), [
      ["get_profile", null, "ok"], ["get_workout_history", null, "ok"], ["preview_change", "update_settings", "ok"],
      ["apply_change", null, "ok"], ["preview_change", "delete_plan", "invalid_change"], ["apply_change", null, "revision_conflict"],
      ["unknown", null, "tool_error"],
    ]);
    for (const line of calls) {
      assert.deepEqual(Object.keys(line).sort(), [...(line.action ? ["action"] : []), "method", "ms", "outcome", "status", "tool"].sort());
      assert.equal(line.method, "tools/call");
      assert.ok(Number.isInteger(line.ms) && line.ms >= 0);
    }
    const text = JSON.stringify(logs);
    for (const secret of ["SECRET", "Secret", "knee", "shoulder", "user-secret-id", "credential-1", "meso-", "workout-", "bb-", "log-apply", token]) {
      assert.ok(!text.includes(secret), `logs leak ${secret}`);
    }
  } finally { await client.close(); }
});

test("refusals before a call (rate limit) are logged too, with their outcome", async () => {
  const logs: CallLog[] = [];
  const { client, handler, backend, connected } = connect([...scopes], logs);
  await connected;
  try {
    backend.rateLimited = 3;
    await handler(new Request("http://localhost/mcp", { method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "get_profile", arguments: {} } }) }));
    assert.deepEqual({ ...logs.at(-1), ms: 0 }, { method: null, tool: null, status: 429, outcome: "rate_limit_exceeded", ms: 0 });
  } finally { await client.close(); }
});

test("AgentError stays the refusal type the server reports", () => {
  assert.ok(refusalFrom({ message: "something_new" }) instanceof AgentError);
  assert.equal(refusalFrom({ message: "something_new" }).code, "backend_error");
});
