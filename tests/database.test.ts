import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { after, before, beforeEach, test } from "node:test";
import type { PGlite } from "@electric-sql/pglite";
import type { Preview } from "../src/lib/agents/types.ts";
import { applyMigration, applyPreview, asActor, createKey, hashToken, oauthClient, openDatabase, owner, previewOperation, previewPatch, readState, resetDatabase, rpc, service, USER_A, USER_B } from "./db-helper.ts";
import { completeSlot, fixtureCustomExercise, fixtureMesocycle, fixtureSnapshot, fixtureWorkout, NOW } from "./fixtures.ts";

let db: PGlite;
before(async () => { db = await openDatabase(); });
beforeEach(async () => { await resetDatabase(db); });
after(async () => { await db?.close(); });

interface AppSnapshot {
  version: number;
  user_id: string;
  epoch: number;
  profile: Record<string, unknown> | null;
  mesocycles: Array<Record<string, unknown>>;
  preferences: Record<string, unknown> | null;
  rest_checkins: Array<Record<string, unknown>>;
}

test("app snapshot is stable, security invoker, argument-free and authenticated-only", async () => {
  const functions = await db.query<{ proname: string; provolatile: string; prosecdef: boolean; pronargs: number }>(
    "select proname, provolatile, prosecdef, pronargs from pg_proc where oid in ('public.app_read_state()'::regprocedure, 'public.agent_epoch()'::regprocedure)");
  const app = functions.rows.find(row => row.proname === "app_read_state")!;
  assert.equal(app.provolatile, "s"); assert.equal(app.prosecdef, false); assert.equal(app.pronargs, 0);
  assert.ok(functions.rows.every(row => row.provolatile === "s"), "Both reads must use the caller's statement snapshot");
  for (const role of ["anon", "authenticated", "service_role"]) {
    const privilege = await db.query<{ allowed: boolean }>("select has_function_privilege($1, 'public.app_read_state()', 'EXECUTE') as allowed", [role]);
    assert.equal(privilege.rows[0].allowed, role === "authenticated");
  }
  await assert.rejects(rpc(db, { role: "anon" }, "app_read_state"), /permission denied/);
  await assert.rejects(rpc(db, { role: "anon", userId: USER_A }, "app_read_state"), /permission denied/);
  await assert.rejects(rpc(db, { role: "authenticated" }, "app_read_state"), /authentication_required/);
  await assert.rejects(rpc(db, owner(), "app_read_state", [USER_B]), /does not exist/);
});

test("app snapshots isolate authenticated owners and expose no credential hashes or private agent state", async () => {
  const a = await createKey(db), b = await createKey(db, USER_B);
  const agentStateBefore = (await db.query("select * from public.agent_state order by user_id")).rows;
  for (const [userId, mesoId, name] of [[USER_A, "meso-a", "Alex"], [USER_B, "meso-b", "Blair"]]) {
    const state = await rpc<AppSnapshot>(db, owner(userId), "app_read_state");
    assert.deepEqual(Object.keys(state).sort(), ["epoch", "mesocycles", "preferences", "profile", "rest_checkins", "user_id", "version"]);
    assert.equal(state.version, 1); assert.equal(state.user_id, userId); assert.equal(state.epoch, 0);
    assert.equal(state.profile!.id, userId); assert.equal(state.profile!.name, name);
    assert.equal(state.preferences!.user_id, userId);
    assert.deepEqual(state.mesocycles.map(m => m.id), [mesoId]);
    assert.ok(state.mesocycles.every(m => m.user_id === userId));
    const serialized = JSON.stringify(state);
    for (const excluded of [a.hash, b.hash, a.id, b.id, userId === USER_A ? USER_B : USER_A]) assert.ok(!serialized.includes(excluded));
  }
  assert.deepEqual((await db.query("select * from public.agent_state order by user_id")).rows, agentStateBefore, "Snapshot reads must not advance revisions or epochs");
});

test("app snapshot preserves raw week overrides, custom exercise metadata, and completed history with its epoch", async () => {
  const fixture = fixtureSnapshot(); completeSlot(fixture, 1);
  const completed = fixture.mesocycles[0].completedWorkouts;
  const overrides = { "2": [fixtureWorkout("workout-a", "custom-curl", 1)] };
  const custom = fixtureCustomExercise();
  await db.query("update public.mesocycles set week_workouts = $1, completed_workouts = $2 where id = 'meso-a'", [JSON.stringify(overrides), JSON.stringify(completed)]);
  await db.query("update public.user_preferences set custom_exercises = $1, favorite_exercises = $2 where user_id = $3", [JSON.stringify([custom]), JSON.stringify([custom.id]), USER_A]);
  const key = await createKey(db), preview = await previewOperation(db, key.hash, { action: "update_settings", settings: { name: "Snapshot epoch" } });
  await applyPreview(db, key.hash, preview);
  const state = await rpc<AppSnapshot>(db, owner(), "app_read_state");
  assert.equal(state.epoch, 1); assert.equal(state.profile!.name, "Snapshot epoch");
  assert.deepEqual(state.mesocycles[0].week_workouts, overrides);
  assert.deepEqual(state.mesocycles[0].completed_workouts, completed);
  assert.deepEqual(state.preferences!.custom_exercises, [custom]);
  assert.deepEqual(state.preferences!.favorite_exercises, [custom.id]);
});

test("app snapshot represents an authenticated account without training data using nulls and an empty list", async () => {
  const userId = "33333333-3333-4333-8333-333333333333";
  await db.query("insert into auth.users(id) values ($1)", [userId]);
  assert.deepEqual(await rpc<AppSnapshot>(db, owner(userId), "app_read_state"), {
    version: 1, user_id: userId, epoch: 0, profile: null, mesocycles: [], preferences: null, rest_checkins: [],
  });
});

test("actual migrations load and preserve owner-only browser reads", async () => {
  for (const userId of [USER_A, USER_B]) {
    const rows = await asActor(db, owner(userId), tx => tx.query<{ id: string }>("select id from public.profiles"));
    assert.deepEqual(rows.rows.map(r => r.id), [userId]);
  }
  await assert.rejects(asActor(db, { role: "anon" }, tx => tx.query("select * from public.profiles")), /permission denied/);
});

test("anon and authenticated cannot execute service RPCs or read credential hashes and private tables", async () => {
  const key = await createKey(db);
  for (const actor of [{ role: "anon" } as const, owner()]) {
    await assert.rejects(rpc(db, actor, "agent_authenticate", [key.hash, false]), /permission denied/);
    for (const table of ["agent_credentials", "agent_state", "agent_previews", "agent_audit"]) {
      await assert.rejects(asActor(db, actor, tx => tx.query(`select * from public.${table}`)), /permission denied/);
    }
    const grants = await db.query<{ allowed: boolean }>("select has_function_privilege($1, p.oid, 'EXECUTE') as allowed from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = any($2::text[])", [actor.role, ["agent_track_write", "agent_authenticate", "agent_read_state", "agent_prepare", "agent_apply", "agent_read_audit", "agent_undo_preview"]]);
    assert.equal(grants.rows.length, 7);
    assert.ok(grants.rows.every(g => !g.allowed));
  }
});

test("key creation, listing, and revocation are owner scoped and never return hashes", async () => {
  const a = await createKey(db), b = await createKey(db, USER_B);
  const list = await rpc<Array<Record<string, unknown>>>(db, owner(), "agent_list_keys");
  assert.deepEqual(list.map(k => k.id), [a.id]);
  assert.ok(!JSON.stringify(list).includes(a.hash));
  assert.ok(!Object.keys(list[0]).some(k => /hash|token/i.test(k)));
  assert.equal(await rpc(db, owner(USER_B), "agent_revoke_key", [a.id]), false);
  assert.equal(await rpc(db, owner(), "agent_revoke_key", [a.id]), true);
  assert.equal(await rpc(db, owner(), "agent_revoke_key", [a.id]), true);
  assert.deepEqual((await rpc<Array<{ id: string }>>(db, owner(USER_B), "agent_list_keys")).map(k => k.id), [b.id]);
  await assert.rejects(rpc(db, service, "agent_authenticate", [a.hash]), /invalid_token/);
  assert.equal((await rpc<{ userId: string }>(db, service, "agent_authenticate", [b.hash])).userId, USER_B);
});

test("OAuth grants reject anonymous callers, invalid clients, and invalid or incomplete scopes", async () => {
  const args = ["client-x", "Agent", ["data:read"]];
  await assert.rejects(rpc(db, { role: "anon" }, "agent_grant_oauth", args), /permission denied/);
  await assert.rejects(rpc(db, { role: "authenticated" }, "agent_grant_oauth", args), /authentication_required/);
  for (const client of [null, "", "x".repeat(201)]) await assert.rejects(rpc(db, owner(), "agent_grant_oauth", [client, "Agent", ["data:read"]]), /invalid_client/);
  for (const requested of [null, [], ["settings:write"], ["data:read", "admin"], ["root"]]) await assert.rejects(rpc(db, owner(), "agent_grant_oauth", ["client-x", "Agent", requested]), /invalid_scope/);
  assert.equal((await db.query("select 1 from public.agent_credentials")).rows.length, 0, "Rejected grants must not leave credentials behind");
});

test("re-granting the same client is idempotent, updates scopes, and clears revocation", async () => {
  const first = await createKey(db, USER_A, "client-1", ["data:read", "workouts:write"]);
  await rpc(db, owner(), "agent_revoke_key", [first.id]);
  await assert.rejects(readState(db, first.hash), /invalid_token/);
  const again = await rpc<string>(db, owner(), "agent_grant_oauth", ["client-1", "Renamed", ["data:read"]]);
  assert.equal(again, first.id);
  const row = (await db.query<{ scopes: string[]; revoked_at: unknown; name: string }>("select scopes, revoked_at, name from public.agent_credentials where id = $1", [first.id])).rows[0];
  assert.deepEqual(row.scopes, ["data:read"]); assert.equal(row.revoked_at, null); assert.equal(row.name, "Renamed");
  assert.equal((await db.query("select 1 from public.agent_credentials where user_id = $1", [USER_A])).rows.length, 1);
  assert.ok(await readState(db, first.hash));
});

test("authentication rejects unknown, expired, and revoked credentials", async () => {
  await assert.rejects(rpc(db, service, "agent_authenticate", [hashToken("unknown")]), /invalid_token/);
  const expired = await createKey(db, USER_A, "expired"), revoked = await createKey(db, USER_A, "revoked");
  await db.query("update public.agent_credentials set expires_at = now() - interval '1 second' where id = $1", [expired.id]);
  await rpc(db, owner(), "agent_revoke_key", [revoked.id]);
  for (const key of [expired, revoked]) await assert.rejects(readState(db, key.hash), /invalid_token/);
});

test("snapshots include only the credential owner's full training state", async () => {
  const a = await createKey(db), b = await createKey(db, USER_B);
  const state = await readState(db, a.hash), other = await readState(db, b.hash);
  assert.equal(state.profile!.name, "Alex"); assert.equal(other.profile!.name, "Blair");
  assert.deepEqual(state.mesocycles.map(m => m.id), ["meso-a"]);
  assert.deepEqual(other.mesocycles.map(m => m.id), ["meso-b"]);
  assert.equal(state.epoch, 0); assert.ok(state.revision > 0);
  assert.deepEqual(state.preferences.customExercises, []);
});

test("previews do not mutate training data and applying is atomic with exact replay", async () => {
  const key = await createKey(db), other = await createKey(db, USER_B), before = await readState(db, key.hash);
  const preview = await previewOperation(db, key.hash, { action: "update_settings", settings: { name: "Updated" } });
  assert.deepEqual(await readState(db, key.hash), before);
  const applied = await applyPreview(db, key.hash, preview), after = await readState(db, key.hash);
  assert.equal(after.profile!.name, "Updated"); assert.equal(after.epoch, before.epoch + 1);
  assert.ok(after.revision > before.revision); assert.equal(applied.revision, after.revision);
  assert.equal(applied.replayed, false); assert.equal((await readState(db, other.hash)).profile!.name, "Blair");
  const replay = await applyPreview(db, key.hash, preview);
  assert.equal(replay.auditId, applied.auditId); assert.equal(replay.revision, applied.revision); assert.equal(replay.replayed, true);
  assert.deepEqual(await readState(db, key.hash), after);
  assert.equal((await db.query("select * from public.agent_audit")).rows.length, 1);
});

test("apply rejects reused preview with another key and reused idempotency key for another preview", async () => {
  const key = await createKey(db);
  const first = await previewOperation(db, key.hash, { action: "update_settings", settings: { name: "First" } });
  await applyPreview(db, key.hash, first);
  await assert.rejects(applyPreview(db, key.hash, first, "request-0002"), /preview_already_applied/);
  const second = await previewOperation(db, key.hash, { action: "update_settings", settings: { name: "Second" } });
  await assert.rejects(applyPreview(db, key.hash, second), /idempotency_conflict/);
  for (const id of ["short", "x".repeat(129)]) await assert.rejects(applyPreview(db, key.hash, second, id), /invalid_idempotency_key/);
  assert.equal((await readState(db, key.hash)).profile!.name, "First");
});

test("revision changes reject stale preparation and stale apply without overwriting browser data", async () => {
  const key = await createKey(db), state = await readState(db, key.hash);
  const preview = await previewOperation(db, key.hash, { action: "update_settings", settings: { name: "Agent" } });
  await asActor(db, owner(), tx => tx.query("update public.profiles set name = 'Browser' where id = $1", [USER_A]));
  await assert.rejects(rpc(db, service, "agent_prepare", [key.hash, state.revision, JSON.stringify(preview)]), /revision_conflict/);
  await assert.rejects(applyPreview(db, key.hash, preview), /revision_conflict/);
  assert.equal((await readState(db, key.hash)).profile!.name, "Browser");
  assert.equal((await db.query("select * from public.agent_audit")).rows.length, 0);
});

test("scope, preview ownership, expiry, and revocation are enforced again before apply", async () => {
  const key = await createKey(db), sibling = await createKey(db, USER_A, "sibling"), other = await createKey(db, USER_B), readonly = await createKey(db, USER_A, "readonly", ["data:read"]);
  await assert.rejects(previewOperation(db, readonly.hash, { action: "update_settings", settings: { name: "No" } }), /insufficient_scope/);
  const preview = await previewOperation(db, key.hash, { action: "update_settings", settings: { name: "Agent" } });
  for (const wrong of [sibling, other]) await assert.rejects(applyPreview(db, wrong.hash, preview), /preview_not_found/);
  await db.query("update public.agent_previews set expires_at = now() - interval '1 second' where id = $1", [preview.id]);
  await assert.rejects(applyPreview(db, key.hash, preview), /preview_expired/);
  const downgraded = await previewOperation(db, sibling.hash, { action: "update_settings", settings: { name: "Agent" } });
  await db.query("update public.agent_credentials set scopes = array['data:read']::text[] where id = $1", [sibling.id]);
  await assert.rejects(applyPreview(db, sibling.hash, downgraded), /insufficient_scope/);
  const fresh = await previewOperation(db, key.hash, { action: "update_settings", settings: { name: "Agent" } });
  await rpc(db, owner(), "agent_revoke_key", [key.id]);
  await assert.rejects(applyPreview(db, key.hash, fresh), /invalid_token/);
});

test("multi-table failure rolls back earlier writes, revisions, epochs, applied state, and audit", async () => {
  const key = await createKey(db), before = await readState(db, key.hash);
  const preview = await previewPatch(db, key.hash, {
    profile: { ...before.profile!, name: "Must roll back" },
    preferences: { ...before.preferences, favoriteExercises: ["bb-flat-bench"] },
    history: [{ ...fixtureWorkout("bad-history"), completed: true, mesocycleId: "meso-b", startedAt: NOW, completedAt: NOW + 100 }],
  });
  await assert.rejects(applyPreview(db, key.hash, preview), /ownership_conflict/);
  assert.deepEqual(await readState(db, key.hash), before);
  assert.equal((await db.query<{ applied_at: string | null }>("select applied_at from public.agent_previews where id = $1", [preview.id])).rows[0].applied_at, null);
  assert.equal((await db.query("select * from public.agent_audit")).rows.length, 0);
});

test("cross-owner mesocycle collisions cannot replace another user's routine", async () => {
  const key = await createKey(db), other = await createKey(db, USER_B), before = await readState(db, key.hash), otherBefore = await readState(db, other.hash);
  const preview = await previewPatch(db, key.hash, { profile: { ...before.profile!, name: "Attempt" }, mesocycles: [{ ...fixtureMesocycle(), id: "meso-b", name: "Collision" }] });
  await assert.rejects(applyPreview(db, key.hash, preview), /ownership_conflict/);
  assert.deepEqual(await readState(db, key.hash), before);
  assert.deepEqual(await readState(db, other.hash), otherBefore);
});

test("history identifier collisions roll back instead of replacing the other owner's record", async () => {
  await db.query("insert into public.workout_history(id,user_id,mesocycle_id,name,completed_at) values ('shared-history',$1,'meso-b','Original',now())", [USER_B]);
  const key = await createKey(db), before = await readState(db, key.hash);
  const preview = await previewPatch(db, key.hash, { profile: { ...before.profile!, name: "Attempt" }, history: [{ ...fixtureWorkout("shared-history"), completed: true, mesocycleId: "meso-a", completedAt: NOW }] });
  await assert.rejects(applyPreview(db, key.hash, preview), /duplicate key/);
  assert.deepEqual(await readState(db, key.hash), before);
  assert.equal((await db.query<{ name: string }>("select name from public.workout_history where id = 'shared-history'")).rows[0].name, "Original");
});

test("epoch guard rejects missing, stale, or malformed browser writes and accepts a current epoch", async () => {
  const key = await createKey(db), preview = await previewOperation(db, key.hash, { action: "update_settings", settings: { name: "Agent" } });
  await applyPreview(db, key.hash, preview);
  const before = await readState(db, key.hash);
  assert.equal(await rpc(db, owner(), "agent_epoch"), before.epoch);
  assert.equal(await rpc(db, owner(USER_B), "agent_epoch"), 0);
  for (const epoch of [undefined, "0", "bogus", "1.0", "-1", "9".repeat(30)]) {
    await assert.rejects(asActor(db, owner(USER_A, epoch), tx => tx.query("update public.profiles set name = 'Stale' where id = $1", [USER_A])), /agent_sync_conflict/);
  }
  assert.deepEqual(await readState(db, key.hash), before);
  await asActor(db, owner(USER_A, String(before.epoch)), tx => tx.query("update public.profiles set name = 'Fresh browser' where id = $1", [USER_A]));
  const after = await readState(db, key.hash);
  assert.equal(after.profile!.name, "Fresh browser"); assert.equal(after.epoch, before.epoch); assert.ok(after.revision > before.revision);
});

test("epoch guard protects inserts and deletes, not only updates", async () => {
  const key = await createKey(db);
  await applyPreview(db, key.hash, await previewOperation(db, key.hash, { action: "update_settings", settings: { name: "Agent" } }));
  await assert.rejects(asActor(db, owner(), tx => tx.query("insert into public.mesocycles(id,user_id,name) values ('new-browser',$1,'New')", [USER_A])), /agent_sync_conflict/);
  await assert.rejects(asActor(db, owner(), tx => tx.query("delete from public.mesocycles where id = 'meso-a'")), /agent_sync_conflict/);
  assert.equal((await readState(db, key.hash)).mesocycles.length, 1);
});

test("latest undo restores the prior value, records an audit, and increments the epoch", async () => {
  const key = await createKey(db), before = await readState(db, key.hash);
  const applied = await applyPreview(db, key.hash, await previewOperation(db, key.hash, { action: "update_settings", settings: { name: "Changed" } }));
  const undo = await rpc<Preview>(db, service, "agent_undo_preview", [key.hash, applied.auditId]);
  assert.equal(undo.action, "undo"); assert.equal((await readState(db, key.hash)).profile!.name, "Changed");
  await applyPreview(db, key.hash, undo, "undo-request-1");
  const restored = await readState(db, key.hash);
  assert.deepEqual(restored.profile, before.profile); assert.equal(restored.epoch, before.epoch + 2);
  assert.equal((await rpc<unknown[]>(db, service, "agent_read_audit", [key.hash, 20])).length, 2);
});

test("undo rejects other owners and intervening browser revisions", async () => {
  const key = await createKey(db), other = await createKey(db, USER_B);
  const applied = await applyPreview(db, key.hash, await previewOperation(db, key.hash, { action: "update_settings", settings: { name: "Changed" } }));
  await assert.rejects(rpc(db, service, "agent_undo_preview", [other.hash, applied.auditId]), /audit_not_found/);
  const state = await readState(db, key.hash);
  await asActor(db, owner(USER_A, String(state.epoch)), tx => tx.query("update public.profiles set name = 'New browser change' where id = $1", [USER_A]));
  await assert.rejects(rpc(db, service, "agent_undo_preview", [key.hash, applied.auditId]), /undo_conflict/);
});

test("prepared undo becomes stale if another write happens before apply", async () => {
  const key = await createKey(db);
  const applied = await applyPreview(db, key.hash, await previewOperation(db, key.hash, { action: "update_settings", settings: { name: "Changed" } }));
  const undo = await rpc<Preview>(db, service, "agent_undo_preview", [key.hash, applied.auditId]);
  const state = await readState(db, key.hash);
  await asActor(db, owner(USER_A, String(state.epoch)), tx => tx.query("update public.user_preferences set onboarding_complete = false where user_id = $1", [USER_A]));
  await assert.rejects(applyPreview(db, key.hash, undo, "undo-request-1"), /revision_conflict/);
});

test("completion commits real session history and blocks undo or deletion of the trained block", async () => {
  const key = await createKey(db);
  const operations = [
    { action: "start_workout", mesocycleId: "meso-a", workoutId: "workout-a", week: 1 },
    { action: "log_set", exerciseIndex: 0, setIndex: 0, weight: 65, reps: 10, completed: true },
    { action: "finish_workout" },
  ];
  let auditId = "";
  for (const [i, operation] of operations.entries()) auditId = (await applyPreview(db, key.hash, await previewOperation(db, key.hash, operation), `workout-request-${i}`)).auditId;
  const state = await readState(db, key.hash);
  assert.equal(state.history.length, 1); assert.equal(state.history[0].exercises[0].sets[0].weight, 65);
  assert.equal(state.preferences.activeWorkout, null); assert.equal(state.mesocycles[0].completedWorkouts!.length, 1);
  await assert.rejects(rpc(db, service, "agent_undo_preview", [key.hash, auditId]), /history_is_immutable/);
  const deletion = await previewPatch(db, key.hash, { deleteMesocycleIds: ["meso-a"] });
  await assert.rejects(applyPreview(db, key.hash, deletion, "delete-request-1"), /history_is_immutable/);
  assert.deepEqual(await readState(db, key.hash), state);
});

test("audit is owner scoped and excludes credential hashes and inverse patches", async () => {
  const key = await createKey(db), other = await createKey(db, USER_B);
  await applyPreview(db, key.hash, await previewOperation(db, key.hash, { action: "update_settings", settings: { name: "Changed" } }));
  const audit = await rpc<Array<Record<string, unknown>>>(db, service, "agent_read_audit", [key.hash, 20]);
  assert.equal(audit.length, 1); assert.ok(!("inverse" in audit[0])); assert.ok(!JSON.stringify(audit).includes(key.hash));
  assert.deepEqual(await rpc(db, service, "agent_read_audit", [other.hash, 20]), []);
});

test("a counted request spends one call of the grant's allowance and records its use; an uncounted one does not", async () => {
  const key = await createKey(db);
  await rpc(db, service, "agent_authenticate", [key.hash, false]);
  const unused = (await db.query<{ rate_tokens: number; last_used_at: unknown }>("select rate_tokens,last_used_at from public.agent_credentials where id = $1", [key.id])).rows[0];
  assert.equal(unused.rate_tokens, 60); assert.equal(unused.last_used_at, null);
  await rpc(db, service, "agent_authenticate", [key.hash, true]);
  const used = (await db.query<{ rate_tokens: number; last_used_at: unknown }>("select rate_tokens,last_used_at from public.agent_credentials where id = $1", [key.id])).rows[0];
  assert.ok(used.rate_tokens >= 59 && used.rate_tokens < 60); assert.ok(used.last_used_at);
});

test("pending preview quota rejects overflow without affecting another owner", async () => {
  const key = await createKey(db), other = await createKey(db, USER_B), keyHash = key.hash;
  const template = await previewOperation(db, keyHash, { action: "update_settings", settings: { name: "Changed" } });
  await db.query("insert into public.agent_previews(user_id,credential_id,revision,change) select user_id,credential_id,revision,change from public.agent_previews cross join generate_series(1,99) where id = $1", [template.id]);
  await assert.rejects(previewOperation(db, keyHash, { action: "update_settings", settings: { name: "Changed" } }), /preview_limit_reached/);
  assert.ok((await previewOperation(db, other.hash, { action: "update_settings", settings: { name: "Other" } })).id);
});

test("account deletion cascades training and agent records without affecting another owner", async () => {
  const key = await createKey(db), other = await createKey(db, USER_B);
  for (const [credential, mesocycleId] of [[key, "meso-a"], [other, "meso-b"]] as const) {
    const operations = [
      { action: "start_workout", mesocycleId, workoutId: "workout-a", week: 1 },
      { action: "log_set", exerciseIndex: 0, setIndex: 0, weight: 65, reps: 10, completed: true },
      { action: "finish_workout" },
    ];
    for (const [i, operation] of operations.entries()) {
      const preview = await previewOperation(db, credential.hash, operation);
      // Keep deterministic fixtures' global history IDs distinct across owners.
      if (mesocycleId === "meso-b" && operation.action === "finish_workout") {
        await db.query("update public.agent_previews set change = jsonb_set(change, '{patch,history,0,id}', to_jsonb('other-owner-history'::text)) where id = $1", [preview.id]);
      }
      await applyPreview(db, credential.hash, preview, `account-delete-setup-${i}`);
    }
    await previewOperation(db, credential.hash, { action: "update_settings", settings: { name: "Pending edit" } });
  }
  const otherBefore = await readState(db, other.hash);
  const ownerTables = ["profiles", "mesocycles", "user_preferences", "workout_history", "agent_state", "agent_credentials", "agent_previews", "agent_audit"];
  const remainingBefore = new Map<string, number>();
  for (const table of ownerTables) {
    const column = table === "profiles" ? "id" : "user_id";
    const { rows } = await db.query<{ count: number }>(`select count(*)::int as count from public.${table} where ${column} = $1`, [USER_B]);
    assert.ok(rows[0].count > 0, `${table} must contain data before the cascade test`);
    remainingBefore.set(table, rows[0].count);
  }
  await db.query("delete from auth.users where id = $1", [USER_A]);
  assert.deepEqual((await db.query<{ id: string }>("select id from auth.users")).rows.map(r => r.id), [USER_B]);
  for (const table of ownerTables) {
    const column = table === "profiles" ? "id" : "user_id";
    const deleted = await db.query<{ count: number }>(`select count(*)::int as count from public.${table} where ${column} = $1`, [USER_A]);
    const remaining = await db.query<{ count: number }>(`select count(*)::int as count from public.${table} where ${column} = $1`, [USER_B]);
    assert.equal(deleted.rows[0].count, 0, `${table} must cascade the deleted owner`);
    assert.equal(remaining.rows[0].count, remainingBefore.get(table), `${table} must preserve the other owner`);
  }
  await assert.rejects(readState(db, key.hash), /invalid_token/);
  await assert.rejects(db.query("update public.mesocycles set user_id = $1 where id = 'meso-b'", [USER_A]), /foreign key constraint/);
  assert.deepEqual(await readState(db, other.hash), otherBefore);
});

const OAUTH_MIGRATION = "20261116200000_agent_oauth.sql";
const oauthHash = (userId: string, clientId: string) => createHash("sha256").update("oauth:" + userId + ":" + clientId).digest("hex");

test("OAuth grants map a user and client to a scoped credential with a random hash", async () => {
  const id = await rpc<string>(db, owner(USER_A), "agent_grant_oauth", ["client-1", "Claude", ["data:read", "workouts:write"]]);
  const row = (await db.query<{ token_hash: string; name: string; oauth_client_id: string }>("select token_hash, name, oauth_client_id from public.agent_credentials where id = $1", [id])).rows[0];
  assert.match(row.token_hash, /^[0-9a-f]{64}$/);
  assert.notEqual(row.token_hash, oauthHash(USER_A, "client-1"), "Hash must not be derivable from the user and client ids");
  assert.equal(row.name, "Claude"); assert.equal(row.oauth_client_id, "client-1");
  const hash = await rpc<string>(db, service, "agent_grant_hash", [USER_A, "client-1"]);
  assert.equal(hash, row.token_hash);
  const identity = await rpc<{ userId: string; scopes: string[] }>(db, service, "agent_authenticate", [hash]);
  assert.equal(identity.userId, USER_A); assert.deepEqual(identity.scopes, ["data:read", "workouts:write"]);
  await assert.rejects(rpc(db, service, "agent_authenticate", [oauthHash(USER_A, "client-1")]), /invalid_token/);
  // A re-grant updates in place and keeps the same hash.
  assert.equal(await rpc<string>(db, owner(USER_A), "agent_grant_oauth", ["client-1", "Claude", ["data:read"]]), id);
  assert.equal(await rpc<string>(db, service, "agent_grant_hash", [USER_A, "client-1"]), hash);
  // Another user's grant for the same client has a different credential and hash.
  const other = await rpc<string>(db, owner(USER_B), "agent_grant_oauth", ["client-1", "Claude", ["data:read"]]);
  assert.notEqual(other, id);
  assert.notEqual(await rpc<string>(db, service, "agent_grant_hash", [USER_B, "client-1"]), hash);
  const listed = await rpc<Array<{ oauthClientId: string; oauthClientName: string }>>(db, owner(USER_A), "agent_list_keys");
  assert.equal(listed[0].oauthClientId, "client-1"); assert.equal(listed[0].oauthClientName, "Claude");
  await assert.rejects(rpc(db, owner(USER_A), "agent_create_key", ["k", oauthHash(USER_A, "k"), ["data:read"], new Date(Date.now() + 86400_000).toISOString()]), /does not exist/);
});

test("agent_grant_hash is service-only and returns null for unknown clients", async () => {
  await createKey(db, USER_A, "client-1");
  assert.equal(await rpc<string | null>(db, service, "agent_grant_hash", [USER_A, "unknown"]), null);
  assert.equal(await rpc<string | null>(db, service, "agent_grant_hash", [USER_B, "client-1"]), null);
  for (const role of ["anon", "authenticated"]) assert.equal((await db.query<{ ok: boolean }>("select has_function_privilege($1, 'public.agent_grant_hash(uuid,text)', 'EXECUTE') as ok", [role])).rows[0].ok, false);
  for (const actor of [owner(), oauthClient("client-1"), { role: "anon" } as const]) await assert.rejects(rpc(db, actor, "agent_grant_hash", [USER_A, "client-1"]), /permission denied/);
  assert.equal((await db.query<{ ok: boolean }>("select has_function_privilege('service_role', 'public.agent_grant_hash(uuid,text)', 'EXECUTE') as ok")).rows[0].ok, true);
});

test("migration revokes legacy keys", async () => {
  const legacy = await openDatabase(OAUTH_MIGRATION);
  try {
    await resetDatabase(legacy);
    const hash = hashToken("legacy-key");
    const id = (await legacy.query<{ id: string }>("insert into public.agent_credentials(user_id,name,token_hash,scopes,expires_at) values ($1,'Old key',$2,array['data:read'],now() + interval '1 day') returning id", [USER_A, hash])).rows[0].id;
    await applyMigration(legacy, OAUTH_MIGRATION);
    const row = (await legacy.query<{ revoked_at: unknown; oauth_client_id: string | null }>("select revoked_at, oauth_client_id from public.agent_credentials where id = $1", [id])).rows[0];
    assert.equal(row.oauth_client_id, null); assert.ok(row.revoked_at, "Legacy API key must be revoked");
    await assert.rejects(rpc(legacy, service, "agent_authenticate", [hash]), /invalid_token/);
  } finally { await legacy.close(); }
});

test("OAuth client tokens cannot manage grants or read app state", async () => {
  const key = await createKey(db, USER_A, "client-1");
  const client = oauthClient("client-1");
  await assert.rejects(rpc(db, client, "agent_grant_oauth", ["client-1", "Claude", ["data:read", "data:export"]]), /forbidden/);
  await assert.rejects(rpc(db, client, "agent_revoke_key", [key.id]), /forbidden/);
  await assert.rejects(rpc(db, client, "agent_list_keys"), /forbidden/);
  await assert.rejects(rpc(db, client, "agent_epoch"), /forbidden/);
  await assert.rejects(rpc(db, client, "app_read_state"), /forbidden/);
  // Nothing changed, and the first-party session still works.
  assert.equal((await db.query<{ revoked_at: unknown }>("select revoked_at from public.agent_credentials where id = $1", [key.id])).rows[0].revoked_at, null);
  assert.equal((await rpc<unknown[]>(db, owner(), "agent_list_keys")).length, 1);
  assert.equal((await rpc<{ user_id: string }>(db, owner(), "app_read_state")).user_id, USER_A);
  assert.equal(await rpc<boolean>(db, owner(), "agent_revoke_key", [key.id]), true);
});

test("OAuth client tokens cannot read or write app tables directly", async () => {
  const client = oauthClient("client-1");
  assert.equal((await asActor(db, owner(), tx => tx.query("select id from public.mesocycles"))).rows.length, 1, "first-party session sees its mesocycle");
  assert.equal((await asActor(db, client, tx => tx.query("select id from public.mesocycles"))).rows.length, 0);
  assert.equal((await asActor(db, client, tx => tx.query("select id from public.profiles"))).rows.length, 0);
  assert.equal((await asActor(db, client, tx => tx.query("select user_id from public.user_preferences"))).rows.length, 0);
  assert.equal((await asActor(db, client, tx => tx.query("update public.profiles set name = 'Hacked' returning id"))).rows.length, 0);
  assert.equal((await asActor(db, client, tx => tx.query("delete from public.mesocycles returning id"))).rows.length, 0);
  await assert.rejects(asActor(db, client, tx => tx.query("insert into public.user_preferences(user_id,onboarding_complete) values ($1,true)", [USER_B])), /row-level security/);
  assert.equal((await db.query<{ name: string }>("select name from public.profiles where id = $1", [USER_A])).rows[0].name, "Alex");
  assert.equal((await asActor(db, owner(), tx => tx.query("update public.profiles set name = 'Alexander' returning id"))).rows.length, 1, "app sessions keep working");
});

test("authenticated users cannot execute agent_authenticate or agent_read_state even with the derived hash", async () => {
  const key = await createKey(db, USER_A, "client-1");
  for (const actor of [owner(), oauthClient("client-1"), { role: "anon" } as const]) {
    await assert.rejects(rpc(db, actor, "agent_authenticate", [key.hash]), /permission denied/);
    await assert.rejects(rpc(db, actor, "agent_read_state", [key.hash]), /permission denied/);
  }
  for (const fn of ["agent_authenticate(text,boolean)", "agent_read_state(text)", "agent_apply(text,uuid,text,boolean)"]) {
    for (const role of ["anon", "authenticated"]) assert.equal((await db.query<{ ok: boolean }>("select has_function_privilege($1, $2, 'EXECUTE') as ok", [role, `public.${fn}`])).rows[0].ok, false, `${role} must not execute ${fn}`);
  }
});

test("grant names are trimmed and capped, and active grants are limited to 20 per user", async () => {
  const id = await rpc<string>(db, owner(), "agent_grant_oauth", ["client-long", `  ${"n".repeat(150)}  `, ["data:read"]]);
  assert.equal((await db.query<{ n: string }>("select oauth_client_name n from public.agent_credentials where id = $1", [id])).rows[0].n, "n".repeat(100));
  for (let i = 1; i < 20; i++) await createKey(db, USER_A, `client-${i}`);
  await assert.rejects(createKey(db, USER_A, "client-overflow"), /grant_limit_reached/);
  await createKey(db, USER_A, "client-3", ["data:read"]); // re-grant of an existing client is allowed
  await createKey(db, USER_B, "client-overflow"); // another owner is unaffected
  await rpc(db, owner(), "agent_revoke_key", [id]);
  await createKey(db, USER_A, "client-overflow"); // a revoked grant frees a slot
});

test("openDatabase rejects an unknown stop-before migration", async () => {
  await assert.rejects(openDatabase("no-such-migration.sql"), /Unknown migration/);
});

test("weekly_reviews are owner-only, unique per mesocycle week, and closed to anon and OAuth client tokens", async () => {
  const insert = (actor: ReturnType<typeof owner>, week = 1) => asActor(db, actor, tx => tx.query(
    "insert into public.weekly_reviews(mesocycle_id, week, summary, proposals) values ('meso-a', $1, 'Good week.', '[]'::jsonb) returning id", [week]));
  const count = (actor: Parameters<typeof asActor>[1]) => asActor(db, actor, async tx => (await tx.query<{ id: string }>("select id from public.weekly_reviews")).rows.length);
  await db.query("insert into auth.users(id) values ($1), ($2) on conflict do nothing", [USER_A, USER_B]);

  const inserted = await insert(owner(USER_A));
  assert.equal(inserted.rows.length, 1);
  assert.equal(await count(owner(USER_A)), 1);
  assert.equal(await count(owner(USER_B)), 0);
  await assert.rejects(insert(owner(USER_A)), /unique|duplicate/i);
  await insert(owner(USER_A), 2); // another week is allowed
  await insert(owner(USER_B)); // another owner may review the same week
  assert.equal(await count(owner(USER_A)), 2);

  await assert.rejects(count({ role: "anon" }), /permission denied/i);
  assert.equal(await count(oauthClient("client-1", USER_A)), 0);
  await assert.rejects(insert(oauthClient("client-1", USER_A), 3), /row-level security/i);
  assert.equal((await db.query("select 1 from public.weekly_reviews")).rows.length, 3);

  const update = (actor: Parameters<typeof asActor>[1]) => asActor(db, actor, async tx => (await tx.query("update public.weekly_reviews set decisions = '{\"0\":\"applied\"}'::jsonb where mesocycle_id = 'meso-a' and week = 1")).affectedRows);
  const updateCol = (actor: Parameters<typeof asActor>[1], col: string, val: string) => asActor(db, actor, tx => tx.query(`update public.weekly_reviews set ${col} = ${val}`));
  await assert.rejects(updateCol(owner(USER_A), "created_at", "now()"), /permission denied/i);
  await updateCol(owner(USER_A), "decisions", "'{}'::jsonb");
  assert.equal(await update(owner(USER_B)), 1); // B's own week-1 row only
  assert.equal(await update(oauthClient("client-1", USER_A)), 0);
  assert.equal((await db.query<{ n: string }>("select count(*) n from public.weekly_reviews where decisions <> '{}'::jsonb")).rows[0].n.toString(), "1");
  assert.equal((await db.query<{ u: string }>("select user_id u from public.weekly_reviews where decisions <> '{}'::jsonb")).rows[0].u, USER_B);
});

test("weekly review attempts: cap counts every status, pending blocks the same week, RPCs are service-only and user scoped", async () => {
  await db.query("insert into auth.users(id) values ($1), ($2) on conflict do nothing", [USER_A, USER_B]);
  // The edge function verifies the session (and refuses OAuth client tokens), then calls these as the service role.
  const claim = (user: string, week = 1, actor: Parameters<typeof asActor>[1] = service) => asActor(db, actor, async tx => (await tx.query<{ id: string }>("select public.claim_weekly_review($1, 'meso-a', $2) id", [user, week])).rows[0].id);
  const finish = (user: string, id: string, ok: boolean) => asActor(db, service, tx => tx.query("select public.finish_weekly_review($1, $2, $3)", [user, id, ok]));
  const status = async (id: string) => (await db.query<{ status: string }>("select status from public.weekly_review_attempts where id = $1", [id])).rows[0].status;

  const first = await claim(USER_A);
  await assert.rejects(claim(USER_A), /review_in_progress/);
  await finish(USER_B, first, true); // no effect for another user
  assert.equal(await status(first), "pending");
  await finish(USER_A, first, false);
  assert.equal(await status(first), "failed");
  for (let w = 2; w <= 5; w++) await finish(USER_A, await claim(USER_A, w), false);
  await assert.rejects(claim(USER_A, 6), /review_limit_reached/); // 5 failed attempts still count
  await claim(USER_B); // another user is unaffected

  for (const actor of [owner(USER_A), oauthClient("client-1", USER_A), { role: "anon" } as const]) await assert.rejects(claim(USER_A, 7, actor), /permission denied/i);
  await assert.rejects(asActor(db, owner(USER_A), tx => tx.query("select * from public.weekly_review_attempts")), /permission denied/i);
  await assert.rejects(asActor(db, owner(USER_A), tx => tx.query("insert into public.weekly_review_attempts(user_id, mesocycle_id, week, status) values ($1, 'm', 1, 'pending')", [USER_A])), /permission denied/i);
});

test("note checks: capped at 30 per rolling day, separate from weekly reviews, service-only", async () => {
  await db.query("insert into auth.users(id) values ($1), ($2) on conflict do nothing", [USER_A, USER_B]);
  await db.query("truncate table public.weekly_review_attempts");
  const note = (user: string, actor: Parameters<typeof asActor>[1] = service) => asActor(db, actor, async tx => (await tx.query<{ id: string }>("select public.claim_note_check($1) id", [user])).rows[0].id);
  const review = (user: string, week: number) => asActor(db, service, async tx => (await tx.query<{ id: string }>("select public.claim_weekly_review($1, 'meso-a', $2) id", [user, week])).rows[0].id);

  for (let i = 0; i < 30; i++) await note(USER_A);
  await assert.rejects(note(USER_A), /note_check_limit_reached/);
  // The full note cap does not consume weekly review slots, and note rows carry no mesocycle or week.
  await review(USER_A, 1);
  assert.equal((await db.query<{ n: string }>("select count(*) n from public.weekly_review_attempts where user_id = $1 and kind = 'note_check' and mesocycle_id is null and week is null and status = 'succeeded'", [USER_A])).rows[0].n.toString(), "30");
  await note(USER_B); // another user is unaffected

  // Weekly reviews at their cap do not consume note slots.
  for (let w = 1; w <= 5; w++) await review(USER_B, w);
  await assert.rejects(review(USER_B, 6), /review_limit_reached/);
  await note(USER_B);

  // Rows older than 24 hours stop counting.
  await db.query("update public.weekly_review_attempts set created_at = now() - interval '25 hours' where user_id = $1 and kind = 'note_check'", [USER_A]);
  await note(USER_A);

  for (const actor of [owner(USER_A), oauthClient("client-1", USER_A), { role: "anon" } as const]) await assert.rejects(note(USER_A, actor), /permission denied/i);
  // A weekly review row must carry a mesocycle and week; a note row must not.
  await assert.rejects(db.query("insert into public.weekly_review_attempts(user_id, kind, status) values ($1, 'weekly_review', 'pending')", [USER_A]));
  await assert.rejects(db.query("insert into public.weekly_review_attempts(user_id, kind, mesocycle_id, week, status) values ($1, 'note_check', 'm', 1, 'succeeded')", [USER_A]));
});

test("the owner can save progress seen state, the app snapshot returns it, and delete my data wipes it", async () => {
  const seen = { claimed: ["level:2"], lessons: ["reps-left"], opened: [], tips: { on: false, at: 5 } };
  const epoch = String((await rpc<AppSnapshot>(db, owner(), "app_read_state")).epoch);
  await asActor(db, owner(USER_A, epoch), tx => tx.query("update public.user_preferences set progress_seen = $1 where user_id = $2", [JSON.stringify(seen), USER_A]));
  assert.deepEqual((await rpc<AppSnapshot>(db, owner(), "app_read_state")).preferences!.progress_seen, seen);
  const fresh = await db.query<{ progress_seen: unknown }>("insert into public.user_preferences(user_id) values ($1) on conflict (user_id) do update set user_id = excluded.user_id returning progress_seen", [USER_B]);
  assert.deepEqual(fresh.rows[0].progress_seen, {}, "a row without seen state defaults to an empty object");
  await asActor(db, owner(USER_A, epoch), tx => tx.query("select public.delete_my_data()"));
  assert.equal((await rpc<AppSnapshot>(db, owner(), "app_read_state")).preferences, null);
});

test("the owner can save training days and days off; the app and the connector both read them; delete my data wipes them", async () => {
  const schedule = { logs: [{ date: "2026-12-01", reason: "sick", at: 5 }], since: { "meso-a": 10 } };
  const epoch = String((await rpc<AppSnapshot>(db, owner(), "app_read_state")).epoch);
  await asActor(db, owner(USER_A, epoch), tx => tx.query("update public.user_preferences set day_schedule = $1 where user_id = $2", [JSON.stringify(schedule), USER_A]));
  assert.deepEqual((await rpc<AppSnapshot>(db, owner(), "app_read_state")).preferences!.day_schedule, schedule);
  const key = await createKey(db);
  assert.deepEqual((await readState(db, key.hash)).preferences.daySchedule, schedule, "the connector reads the same days");
  const fresh = await db.query<{ day_schedule: unknown }>("insert into public.user_preferences(user_id) values ($1) on conflict (user_id) do update set user_id = excluded.user_id returning day_schedule", [USER_B]);
  assert.deepEqual(fresh.rows[0].day_schedule, {}, "a row without days off defaults to an empty object");
  await asActor(db, owner(USER_A, epoch), tx => tx.query("select public.delete_my_data()"));
  assert.equal((await rpc<AppSnapshot>(db, owner(), "app_read_state")).preferences, null);
});
