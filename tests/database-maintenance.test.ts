import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import type { PGlite } from "@electric-sql/pglite";
import { applyPreview, asActor, createKey, openDatabase, owner, previewOperation, readState, resetDatabase, rpc, service, USER_A, USER_B } from "./db-helper.ts";

let db: PGlite;
before(async () => { db = await openDatabase(); });
beforeEach(async () => { await resetDatabase(db); });
after(async () => { await db?.close(); });

const revisionOf = async () => Number((await db.query<{ revision: string }>("select revision from public.agent_state where user_id = $1", [USER_A])).rows[0].revision);

test("saving only active_workout leaves agent_state.revision unchanged", async () => {
  const key = await createKey(db), before = await revisionOf();
  const preview = await previewOperation(db, key.hash, { action: "update_settings", settings: { name: "Pending" } });
  await asActor(db, owner(USER_A, "1"), tx => tx.query("update public.user_preferences set active_workout = $1, updated_at = now() where user_id = $2", [JSON.stringify({ set: 1 }), USER_A]).catch(() => undefined));
  await asActor(db, owner(USER_A, String((await readState(db, key.hash)).epoch)), tx => tx.query("update public.user_preferences set active_workout = $1, updated_at = now() where user_id = $2", [JSON.stringify({ set: 2 }), USER_A]));
  assert.equal(await revisionOf(), before);
  assert.equal((await db.query<{ w: { set: number } }>("select active_workout as w from public.user_preferences where user_id = $1", [USER_A])).rows[0].w.set, 2);
  await applyPreview(db, key.hash, preview);
});

test("a stale epoch is still rejected for active_workout saves", async () => {
  const key = await createKey(db);
  await applyPreview(db, key.hash, await previewOperation(db, key.hash, { action: "update_settings", settings: { name: "Bumped" } }));
  await assert.rejects(asActor(db, owner(USER_A, "0"), tx => tx.query("update public.user_preferences set active_workout = '{}' where user_id = $1", [USER_A])), /agent_sync_conflict/);
});

test("a plan change still increments the revision", async () => {
  const key = await createKey(db), before = await revisionOf(), epoch = String((await readState(db, key.hash)).epoch);
  await asActor(db, owner(USER_A, epoch), tx => tx.query("update public.mesocycles set name = 'Changed' where user_id = $1", [USER_A]));
  assert.equal(await revisionOf(), before + 1);
  await asActor(db, owner(USER_A, epoch), tx => tx.query("update public.user_preferences set onboarding_complete = false where user_id = $1", [USER_A]));
  assert.equal(await revisionOf(), before + 2);
});

test("training_state defaults to {} and is owner-only through RLS", async () => {
  const col = (await db.query<{ column_default: string; is_nullable: string }>("select column_default, is_nullable from information_schema.columns where table_schema = 'public' and table_name = 'mesocycles' and column_name = 'training_state'")).rows[0];
  assert.ok(col, "the column exists");
  assert.equal(col.is_nullable, "NO");
  assert.deepEqual((await db.query<{ t: unknown }>("select training_state as t from public.mesocycles where id = 'meso-a'")).rows[0].t, {});
  const key = await createKey(db), epoch = String((await readState(db, key.hash)).epoch);
  const state = { adaptiveSets: { Chest: [10, 12] }, decidedWeeks: [2] };
  await asActor(db, owner(USER_A, epoch), tx => tx.query("update public.mesocycles set training_state = $1 where id = 'meso-a'", [JSON.stringify(state)]));
  const read = async (actor: ReturnType<typeof owner>) => asActor(db, actor, tx => tx.query<{ t: unknown }>("select training_state as t from public.mesocycles where id = 'meso-a'"));
  assert.deepEqual((await read(owner(USER_A, epoch))).rows[0].t, state);
  assert.equal((await read(owner(USER_B))).rows.length, 0, "another owner cannot read it");
  const hijack = await asActor(db, owner(USER_B, "0"), tx => tx.query("update public.mesocycles set training_state = '{}' where id = 'meso-a'"));
  assert.equal(hijack.affectedRows, 0, "another owner cannot change it");
  assert.deepEqual((await db.query<{ t: unknown }>("select training_state as t from public.mesocycles where id = 'meso-a'")).rows[0].t, state);
});

test("an agent routine edit leaves training_state alone, and it flows through app_read_state", async () => {
  const key = await createKey(db);
  const state = { decidedWeeks: [2, 3], dismissedProposals: ["early_deload-3"] };
  await db.query("update public.mesocycles set training_state = $1 where id = 'meso-a'", [JSON.stringify(state)]);
  await applyPreview(db, key.hash, await previewOperation(db, key.hash, { action: "rename_routine", mesocycleId: "meso-a", name: "Renamed by agent" }));
  const row = (await rpc<{ mesocycles: Array<{ name: string; training_state: unknown }> }>(db, owner(), "app_read_state")).mesocycles.find(m => (m as { id?: string }).id === "meso-a")!;
  assert.equal(row.name, "Renamed by agent");
  assert.deepEqual(row.training_state, state);
});

test("agent_prune_history clears old inverses, deletes old audit, drops orphan expired previews, and is service-only", async () => {
  const key = await createKey(db);
  const ids: string[] = [];
  for (const [i, age] of [[1, 100], [2, 40], [3, 1]] as const) {
    const preview = await previewOperation(db, key.hash, { action: "update_settings", settings: { name: `N${i}` } });
    const applied = await applyPreview(db, key.hash, preview, `request-000${i}`);
    ids.push(applied.auditId);
    await db.query("update public.agent_audit set created_at = now() - make_interval(days => $1) where id = $2", [age, applied.auditId]);
  }
  // agent_prepare cleans expired previews, so create the live one first and expire the orphan last.
  const live = await previewOperation(db, key.hash, { action: "update_settings", settings: { name: "Live" } });
  const orphan = await previewOperation(db, key.hash, { action: "update_settings", settings: { name: "Orphan" } });
  await db.query("update public.agent_previews set expires_at = now() - interval '1 hour' where id = $1", [orphan.id]);

  const result = await rpc<{ inversesCleared: number; auditDeleted: number; previewsDeleted: number }>(db, service, "agent_prune_history", []);
  assert.deepEqual(result, { inversesCleared: 2, auditDeleted: 1, previewsDeleted: 1, oauthStatesDeleted: 0 });
  const rows = (await db.query<{ id: string; inv: boolean; u: string }>("select id, change ? 'inverse' as inv, change->>'undoable' as u from public.agent_audit")).rows;
  assert.equal(rows.length, 2); assert.ok(!rows.some(r => r.id === ids[0]));
  assert.equal(rows.find(r => r.id === ids[1])!.inv, false); assert.equal(rows.find(r => r.id === ids[1])!.u, "false");
  assert.equal(rows.find(r => r.id === ids[2])!.inv, true);
  assert.equal((await db.query("select 1 from public.agent_previews where id = $1", [orphan.id])).rows.length, 0);
  assert.equal((await db.query("select 1 from public.agent_previews where id = $1", [live.id])).rows.length, 1);
  for (const role of ["anon", "authenticated"]) {
    assert.equal((await db.query<{ a: boolean }>("select has_function_privilege($1, 'public.agent_prune_history(int)', 'EXECUTE') as a", [role])).rows[0].a, false);
  }
  await assert.rejects(rpc(db, owner(), "agent_prune_history", []), /permission denied/);
});

test("agent_prune_history deletes only expired wearable OAuth states, for every user", async () => {
  const add = (state: string, userId: string, expires: string) => db.query(
    `insert into public.wearable_oauth_states(state,user_id,provider,code_verifier,expires_at) values ($1,$2,'oura','v',now() + $3::interval)`, [state, userId, expires]);
  await add("expired-a", USER_A, "-1 minute"); await add("expired-b", USER_B, "-2 days"); await add("live-a", USER_A, "10 minutes");
  const result = await rpc<{ oauthStatesDeleted: number }>(db, service, "agent_prune_history", []);
  assert.equal(result.oauthStatesDeleted, 2);
  assert.deepEqual((await db.query<{ state: string }>("select state from public.wearable_oauth_states order by 1")).rows.map(r => r.state), ["live-a"]);
});

test("agent_prune_history keeps recent audit rows and live or still-referenced previews", async () => {
  const key = await createKey(db);
  const applied = await applyPreview(db, key.hash, await previewOperation(db, key.hash, { action: "update_settings", settings: { name: "Kept" } }));
  await db.query("update public.agent_audit set created_at = now() - interval '89 days' where id = $1", [applied.auditId]);
  // Its preview has expired, but the audit row inside the window still points at it.
  await db.query("update public.agent_previews set expires_at = now() - interval '1 day'");
  const result = await rpc<{ auditDeleted: number; previewsDeleted: number }>(db, service, "agent_prune_history", []);
  assert.equal(result.auditDeleted, 0); assert.equal(result.previewsDeleted, 0);
  assert.equal((await db.query("select 1 from public.agent_audit where id = $1", [applied.auditId])).rows.length, 1);
  await assert.rejects(rpc(db, service, "agent_prune_history", [7]), /invalid_retention/);
});

test("the history cleanup schedule warns when pg_cron is not available instead of doing nothing", async () => {
  const MIGRATION = "20261216000000_review_fixes.sql";
  const fresh = await openDatabase(MIGRATION);
  try {
    const { readFile } = await import("node:fs/promises");
    const sql = await readFile(new URL(`../supabase/migrations/${MIGRATION}`, import.meta.url), "utf8");
    const notices: { severity: string; message: string }[] = [];
    await fresh.exec(sql, { onNotice: n => notices.push({ severity: n.severity ?? "", message: n.message ?? "" }) });
    assert.ok(notices.some(n => n.severity === "WARNING" && /pg_cron/.test(n.message) && /agent_prune_history/.test(n.message)),
      "PGlite has no pg_cron, so the migration says the prune is not scheduled");
  } finally { await fresh.close(); }
});
