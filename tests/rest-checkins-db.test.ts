// Rest day check-ins in the cloud (spec #81, ticket #83): public.rest_checkins, written only by the app's outbox
// (kind restCheckin.upsert, an upsert on (user_id, day)), owner-only, with the usual revision and epoch tracking.
import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import type { PGlite } from "@electric-sql/pglite";
import { asActor, oauthClient, openDatabase, owner, resetDatabase, rpc, USER_A, USER_B } from "./db-helper.ts";

let db: PGlite;
before(async () => { db = await openDatabase(); });
beforeEach(async () => { await resetDatabase(db); });
after(async () => { await db?.close(); });

const state = async (userId = USER_A) =>
  (await db.query<{ revision: string; epoch: string }>("select revision::text, epoch::text from public.agent_state where user_id = $1", [userId])).rows[0];

/** The exact statement the outbox sends: an upsert on (user_id, day). */
const UPSERT = `insert into public.rest_checkins(user_id, day, soreness, sleep, energy, updated_at) values ($1, $2, $3, $4, $5, $6)
  on conflict (user_id, day) do update set soreness = excluded.soreness, sleep = excluded.sleep, energy = excluded.energy, updated_at = excluded.updated_at`;
const upsert = (actorUser: string, epoch: string, rowUser: string, day: string, soreness: object, sleep: string | null, energy: string | null, updatedAt = 1000) =>
  asActor(db, owner(actorUser, epoch), tx => tx.query(UPSERT, [rowUser, day, JSON.stringify(soreness), sleep, energy, updatedAt]));

test("the owner saves and edits one record per day; each save moves the revision", async () => {
  await upsert(USER_A, "0", USER_A, "2027-01-12", { Chest: 2 }, "poor", null);
  const first = await state();
  await upsert(USER_A, first.epoch, USER_A, "2027-01-12", { Chest: 1 }, "ok", "fresh", 2000);
  const rows = (await db.query<{ day: string; soreness: unknown; sleep: string; energy: string; updated_at: string }>(
    "select day::text, soreness, sleep, energy, updated_at::text from public.rest_checkins where user_id = $1", [USER_A])).rows;
  assert.deepEqual(rows, [{ day: "2027-01-12", soreness: { Chest: 1 }, sleep: "ok", energy: "fresh", updated_at: "2000" }]);
  assert.ok(Number((await state()).revision) > Number(first.revision), "an edit is an app write the AI must re-read");
});

test("a device on a stale epoch is refused, like every other app table", async () => {
  await db.query("update public.agent_state set epoch = 3 where user_id = $1", [USER_A]);
  await assert.rejects(upsert(USER_A, "2", USER_A, "2027-01-12", {}, "good", null), /agent_sync_conflict/);
  await upsert(USER_A, "3", USER_A, "2027-01-12", {}, "good", null);
});

test("only the owner reads or writes; OAuth client tokens and other users see nothing", async () => {
  await upsert(USER_A, "0", USER_A, "2027-01-12", {}, "good", null);
  await upsert(USER_B, "0", USER_B, "2027-01-12", {}, "poor", null);
  const seen = await asActor(db, owner(USER_A), async tx => (await tx.query<{ sleep: string }>("select sleep from public.rest_checkins")).rows);
  assert.deepEqual(seen, [{ sleep: "good" }]);
  await assert.rejects(upsert(USER_A, "0", USER_B, "2027-01-13", {}, "ok", null), /row-level security/);
  assert.equal((await asActor(db, oauthClient("client-1", USER_A), tx => tx.query("select 1 from public.rest_checkins"))).rows.length, 0);
  await assert.rejects(asActor(db, { role: "anon" }, tx => tx.query("select 1 from public.rest_checkins")), /permission denied/);
});

test("the table refuses answers outside the ratings and malformed soreness", async () => {
  await assert.rejects(upsert(USER_A, "0", USER_A, "2027-01-12", {}, "great", null), /check constraint/);
  await assert.rejects(upsert(USER_A, "0", USER_A, "2027-01-12", {}, null, "tired"), /check constraint/);
  await assert.rejects(asActor(db, owner(USER_A, "0"), tx => tx.query(UPSERT, [USER_A, "2027-01-12", "[1]", null, null, 1])), /check constraint/);
  await upsert(USER_A, "0", USER_A, "2027-01-12", {}, null, null);
});

test("the app's cloud snapshot carries the owner's check-ins, oldest day first", async () => {
  await upsert(USER_A, "0", USER_A, "2027-01-13", { Quads: 2 }, null, "run_down", 20);
  await upsert(USER_A, "0", USER_A, "2027-01-12", {}, "good", null, 10);
  await upsert(USER_B, "0", USER_B, "2027-01-12", {}, "poor", null);
  const snapshot = await rpc<{ rest_checkins: unknown[] }>(db, owner(), "app_read_state");
  assert.deepEqual(snapshot.rest_checkins, [
    { day: "2027-01-12", soreness: {}, sleep: "good", energy: null, updated_at: 10 },
    { day: "2027-01-13", soreness: { Quads: 2 }, sleep: null, energy: "run_down", updated_at: 20 },
  ]);
  const blair = await rpc<{ rest_checkins: unknown[] }>(db, owner(USER_B), "app_read_state");
  assert.equal(blair.rest_checkins.length, 1, "each lifter reads only their own");
});
