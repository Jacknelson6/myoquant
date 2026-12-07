// Rest day check-ins for the AI connector in the database (20261218200000_agent_rest_checkins.sql, ticket #88): both
// agent reads carry the lifter's own check-ins (never Oura readings), log_rest_checkin writes one through agent_apply,
// undo takes it back, and the new helper stays internal.
import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import type { PGlite } from "@electric-sql/pglite";
import type { ReadResult } from "../src/lib/agents/reads.ts";
import type { Preview } from "../src/lib/agents/types.ts";
import { localDay } from "../src/lib/training/recovery.ts";
import { NOW } from "./fixtures.ts";
import { applyPreview, asActor, createKey, openDatabase, owner, previewOperation, previewPatch, readState, resetDatabase, rpc, service, USER_A, USER_B } from "./db-helper.ts";

let db: PGlite;
before(async () => { db = await openDatabase(); });
beforeEach(async () => { await resetDatabase(db); });
after(async () => { await db?.close(); });

const TODAY = localDay(NOW);
const appSave = (user: string, day: string, soreness: object, sleep: string | null, energy: string | null, updatedAt: number) =>
  asActor(db, owner(user, "0"), tx => tx.query(`insert into public.rest_checkins(user_id, day, soreness, sleep, energy, updated_at) values ($1, $2, $3, $4, $5, $6)`,
    [user, day, JSON.stringify(soreness), sleep, energy, updatedAt]));
const rowsOf = async (user = USER_A) => (await db.query<{ day: string; soreness: unknown; sleep: string | null; energy: string | null; updated_at: string }>(
  "select day::text, soreness, sleep, energy, updated_at::text from public.rest_checkins where user_id = $1 order by day", [user])).rows;

test("both agent reads carry the lifter's own check-ins, newest day first, and no wearable readings", async () => {
  await appSave(USER_A, "2027-01-12", { Chest: 2 }, "poor", null, 10);
  await appSave(USER_A, "2027-01-13", {}, null, "fresh", 20);
  await appSave(USER_B, "2027-01-13", {}, "good", null, 30);
  await db.query("insert into public.recovery_days(user_id, provider, day, readiness_score, sleep_minutes) values ($1, 'oura', '2027-01-13', 58, 310)", [USER_A]);
  const key = await createKey(db);
  const expected = [{ day: "2027-01-13", soreness: {}, energy: "fresh", updatedAt: 20 }, { day: "2027-01-12", soreness: { Chest: 2 }, sleep: "poor", updatedAt: 10 }];
  assert.deepEqual((await readState(db, key.hash)).restCheckins, expected);
  const scoped = await rpc<ReadResult>(db, service, "agent_read", [key.hash, JSON.stringify({ restCheckins: true })]);
  assert.deepEqual(scoped.restCheckins, expected);
  assert.doesNotMatch(JSON.stringify(scoped), /readiness|sleep_minutes|310/, "the Oura reading for that day stays out (ADR 0004)");
  const none = await rpc<ReadResult>(db, service, "agent_read", [key.hash, JSON.stringify({ profile: true })]);
  assert.equal(none.restCheckins, undefined, "only asked-for parts are read");
});

test("log_rest_checkin writes the day's check-in in one apply, moves the revision, and undo removes it", async () => {
  const key = await createKey(db), start = await readState(db, key.hash);
  const applied = await applyPreview(db, key.hash, await previewOperation(db, key.hash, { action: "log_rest_checkin", day: TODAY, sleep: "poor", energy: "run_down" }));
  assert.deepEqual(await rowsOf(), [{ day: TODAY, soreness: {}, sleep: "poor", energy: "run_down", updated_at: String(NOW) }]);
  assert.ok((await readState(db, key.hash)).revision > start.revision);
  const undo = await rpc<Preview>(db, service, "agent_undo_preview", [key.hash, applied.auditId]);
  await applyPreview(db, key.hash, undo, "undo-request-1");
  assert.deepEqual(await rowsOf(), []);
});

test("undo of an update puts the app's earlier answers back", async () => {
  await appSave(USER_A, TODAY, {}, "good", null, 5);
  const key = await createKey(db);
  const applied = await applyPreview(db, key.hash, await previewOperation(db, key.hash, { action: "log_rest_checkin", day: TODAY, energy: "okay" }));
  assert.deepEqual(await rowsOf(), [{ day: TODAY, soreness: {}, sleep: "good", energy: "okay", updated_at: String(NOW) }]);
  await applyPreview(db, key.hash, await rpc<Preview>(db, service, "agent_undo_preview", [key.hash, applied.auditId]), "undo-request-2");
  assert.deepEqual(await rowsOf(), [{ day: TODAY, soreness: {}, sleep: "good", energy: null, updated_at: "5" }]);
});

test("a malformed check-in in a patch stops the whole apply", async () => {
  const key = await createKey(db);
  const preview = await previewPatch(db, key.hash, { profile: null, restCheckins: [{ day: TODAY, soreness: {}, sleep: "great" as "good", updatedAt: 1 }] });
  await assert.rejects(applyPreview(db, key.hash, preview), /check constraint/);
  assert.deepEqual(await rowsOf(), []);
  assert.ok((await readState(db, key.hash)).profile, "nothing else was written");
});

test("the new helper is internal: no API role can execute it", async () => {
  for (const role of ["anon", "authenticated", "service_role"]) {
    for (const fn of ["agent_apply_rest_checkins(uuid,jsonb)", "agent_apply_review_decisions(uuid,jsonb)", "agent_rest_checkin_json(public.rest_checkins)"]) {
      assert.equal((await db.query<{ ok: boolean }>("select has_function_privilege($1, $2, 'EXECUTE') ok", [role, `public.${fn}`])).rows[0].ok, false, `${role} must not execute ${fn}`);
    }
  }
});
