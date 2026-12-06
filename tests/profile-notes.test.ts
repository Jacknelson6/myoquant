// Profile notes ("About me") and workout notes reach every AI surface: the MCP connector and the in-app review.
import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import type { PGlite } from "@electric-sql/pglite";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { createMcpHandler } from "../src/lib/agents/http.ts";
import { prepareChange } from "../src/lib/agents/domain.ts";
import type { AgentRepository, Identity, Snapshot } from "../src/lib/agents/types.ts";
import { profileFields } from "../src/lib/cloud-rows.ts";
import { buildReviewInput } from "../src/lib/review/input.ts";
import { getExerciseById } from "../src/lib/exercises.ts";
import { workoutNotes } from "../src/lib/training/notes.ts";
import { applyPatch, completeSlot, fixtureSnapshot, NOW } from "./fixtures.ts";
import { applyPreview, createKey, openDatabase, previewOperation, readState, resetDatabase } from "./db-helper.ts";

const ABOUT = "Left shoulder impingement. Home gym, dumbbells to 30 kg. Mondays are short.";

function withNotes(): Snapshot {
  const state = fixtureSnapshot();
  state.profile = { ...state.profile!, notes: ABOUT };
  completeSlot(state, 1);
  state.mesocycles[0].completedWorkouts![0].feedback = { jointIssues: "mild", notes: "  Shoulder pinched on the last bench set.  " };
  return state;
}

async function mcp(state: Snapshot) {
  const token = "header.payload.signature";
  const identity: Identity = { userId: "user-1", credentialId: "credential-1", scopes: ["data:read"] };
  const repo: AgentRepository = {
    authenticate: async () => identity, snapshot: async () => structuredClone(state),
    preview: async () => { throw new Error("read only"); }, apply: async () => { throw new Error("read only"); },
    audit: async () => [], undoPreview: async () => { throw new Error("read only"); },
  };
  const handler = createMcpHandler({ verifyToken: async () => ({ userId: "user-1", clientId: "client-1" }), resolveGrant: async () => "grant",
    resource: "https://myoquant.com/mcp", issuer: "https://example.supabase.co/auth/v1", resourceMetadataUrl: "https://myoquant.com/.well-known/oauth-protected-resource",
    now: () => NOW, repository: () => repo, allowedOrigins: [] });
  const client = new Client({ name: "notes-test", version: "1.0.0" });
  await client.connect(new StreamableHTTPClientTransport(new URL("http://localhost/mcp"), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } }, fetch: async (input, init) => handler(new Request(input, init)),
  }));
  const call = async (name: string) => {
    const result = await client.callTool({ name, arguments: {} });
    const first = (result.content as { type: string; text: string }[])[0];
    return JSON.parse(first.text).data as Record<string, unknown>;
  };
  return { client, call };
}

test("MCP get_profile returns the lifter's notes and recent workout notes; history keeps workout notes", async () => {
  const { client, call } = await mcp(withNotes());
  try {
    const profile = await call("get_profile");
    assert.equal((profile.profile as { notes?: string }).notes, ABOUT);
    assert.deepEqual(profile.recentWorkoutNotes, [{ workout: "Push", mesocycleId: "meso-a", completedAt: new Date(NOW - 1000).toISOString(), notes: "Shoulder pinched on the last bench set." }]);
    const history = await call("get_workout_history");
    const items = history.items as { feedback?: { notes?: string } }[];
    assert.match(items[0].feedback?.notes ?? "", /Shoulder pinched/);
  } finally { await client.close(); }
});

test("MCP get_profile without notes returns an empty note list", async () => {
  const { client, call } = await mcp(fixtureSnapshot());
  try {
    const profile = await call("get_profile");
    assert.equal((profile.profile as { notes?: string }).notes, undefined);
    assert.deepEqual(profile.recentWorkoutNotes, []);
  } finally { await client.close(); }
});

test("an agent writes notes through update_settings: trimmed, and an empty string clears them", () => {
  let state = fixtureSnapshot();
  const set = prepareChange(state, { action: "update_settings", settings: { notes: `  ${ABOUT}  ` } }, NOW);
  assert.equal(set.patch.profile?.notes, ABOUT);
  state = applyPatch(state, set.patch);
  const cleared = prepareChange(state, { action: "update_settings", settings: { notes: "   " } }, NOW);
  assert.equal("notes" in cleared.patch.profile!, false);
});

test("the cloud profile row carries notes only when set", () => {
  const state = withNotes();
  assert.equal(profileFields(state.profile!).notes, ABOUT);
  assert.equal("notes" in profileFields(fixtureSnapshot().profile!), false);
});

test("workout notes list newest first with the workout name; the weekly review sees both kinds of notes", () => {
  const state = withNotes();
  const notes = workoutNotes(state.mesocycles);
  assert.deepEqual(notes.map(n => [n.dayName, n.notes]), [["Push", "Shoulder pinched on the last bench set."]]);
  const input = buildReviewInput(state.mesocycles[0], 1, getExerciseById, state.profile!.volumeLandmarks, state.profile);
  assert.equal(input.lifterNotes, ABOUT);
  assert.deepEqual(input.workoutNotes, [{ workout: "Push", notes: "Shoulder pinched on the last bench set." }]);
  const bare = buildReviewInput(fixtureSnapshot().mesocycles[0], 1, getExerciseById, null, fixtureSnapshot().profile);
  assert.equal("lifterNotes" in bare, false);
  assert.equal("workoutNotes" in bare, false);
});

let db: PGlite;
before(async () => { db = await openDatabase(); });
beforeEach(async () => { await resetDatabase(db); });
after(async () => { await db?.close(); });

test("database: the agent snapshot reads notes and apply writes and clears them", async () => {
  const key = await createKey(db);
  assert.equal("notes" in (await readState(db, key.hash)).profile!, false);
  await applyPreview(db, key.hash, await previewOperation(db, key.hash, { action: "update_settings", settings: { notes: ABOUT } }));
  assert.equal((await readState(db, key.hash)).profile!.notes, ABOUT);
  await applyPreview(db, key.hash, await previewOperation(db, key.hash, { action: "update_settings", settings: { name: "Renamed" } }), "request-0002");
  assert.equal((await readState(db, key.hash)).profile!.notes, ABOUT, "other setting changes keep the notes");
  await applyPreview(db, key.hash, await previewOperation(db, key.hash, { action: "update_settings", settings: { notes: "" } }), "request-0003");
  assert.equal("notes" in (await readState(db, key.hash)).profile!, false);
  await assert.rejects(db.query("update public.profiles set notes = repeat('x', 2001)"), /profiles_notes_length/);
});
