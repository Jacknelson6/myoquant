// Wearable tables (spec #52): owners read only their own connection and recovery days, nobody but the service role
// reads tokens or OAuth states, AI connector tokens read nothing, and delete my data removes all of it.
import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import type { PGlite } from "@electric-sql/pglite";
import { asActor, oauthClient, openDatabase, owner, resetDatabase, service, USER_A, USER_B } from "./db-helper.ts";

let db: PGlite;
before(async () => { db = await openDatabase(); });
beforeEach(async () => { await resetDatabase(db); for (const u of [USER_A, USER_B]) await seed(u); });
after(async () => { await db?.close(); });

async function seed(userId: string) {
  const conn = (await db.query<{ id: string }>("insert into public.wearable_connections(user_id, provider, scopes) values ($1, 'oura', '{daily,heartrate}') returning id", [userId])).rows[0].id;
  await db.query("insert into public.wearable_tokens(connection_id, user_id, access_token_enc, refresh_token_enc, expires_at) values ($1, $2, 'v1.a.b', 'v1.c.d', now() + interval '1 day')", [conn, userId]);
  await db.query("insert into public.wearable_oauth_states(state, user_id, provider, code_verifier, expires_at) values ($1, $2, 'oura', 'v', now() + interval '10 minutes')", [`state-${userId}`, userId]);
  await db.query("insert into public.recovery_days(user_id, provider, day, readiness_score, sleep_minutes) values ($1, 'oura', '2026-12-05', 70, 400), ($1, 'oura', '2026-12-06', 58, 300)", [userId]);
}
const read = (actor: Parameters<typeof asActor>[1], sql: string) => asActor(db, actor, async tx => (await tx.query<Record<string, unknown>>(sql)).rows);
const count = async (table: string, userId: string) => Number((await db.query<{ n: string }>(`select count(*) as n from public.${table} where user_id = $1`, [userId])).rows[0].n);

test("owners read only their own connection and recovery days", async () => {
  const conns = await read(owner(USER_A), "select user_id, status from public.wearable_connections");
  assert.deepEqual(conns, [{ user_id: USER_A, status: "connected" }]);
  const days = await read(owner(USER_A), "select user_id, day from public.recovery_days");
  assert.equal(days.length, 2);
  assert.ok(days.every(d => d.user_id === USER_A));
});

test("nobody but the service role reads tokens or OAuth states", async () => {
  for (const table of ["wearable_tokens", "wearable_oauth_states"]) {
    await assert.rejects(read(owner(USER_A), `select * from public.${table}`), /permission denied/, `${table} is closed to owners`);
    await assert.rejects(read({ role: "anon" }, `select * from public.${table}`), /permission denied/);
    assert.equal((await read(service, `select * from public.${table}`)).length, 2);
  }
});

test("the lifter's app cannot write wearable data (the server is the only writer)", async () => {
  await assert.rejects(asActor(db, owner(USER_A), tx => tx.query("insert into public.recovery_days(user_id, provider, day, readiness_score) values ($1, 'oura', '2026-12-04', 99)", [USER_A])), /permission denied/);
  await assert.rejects(asActor(db, owner(USER_A), tx => tx.query("update public.wearable_connections set status = 'connected'")), /permission denied/);
  await assert.rejects(asActor(db, owner(USER_A), tx => tx.query("delete from public.recovery_days")), /permission denied/);
});

test("AI connector tokens read no wearable data", async () => {
  assert.deepEqual(await read(oauthClient(), "select * from public.recovery_days"), []);
  assert.deepEqual(await read(oauthClient(), "select * from public.wearable_connections"), []);
});

test("delete my data removes the caller's connection, tokens, states and recovery days, and nobody else's", async () => {
  const result = await asActor(db, owner(USER_A), async tx => (await tx.query<{ r: Record<string, number> }>("select public.delete_my_data() as r")).rows[0].r);
  assert.equal(result.wearableConnections, 1);
  assert.equal(result.recoveryDays, 2);
  for (const table of ["wearable_connections", "wearable_tokens", "wearable_oauth_states", "recovery_days"]) {
    assert.equal(await count(table, USER_A), 0, `${table} emptied`);
    assert.ok(await count(table, USER_B) > 0, `${table} untouched for the other user`);
  }
});

test("the profile switch defaults on and round-trips", async () => {
  assert.equal((await db.query<{ v: boolean }>("select recovery_adjusts as v from public.profiles where id = $1", [USER_A])).rows[0].v, true);
  await asActor(db, owner(USER_A), tx => tx.query("update public.profiles set recovery_adjusts = false where id = $1", [USER_A]));
  assert.equal((await db.query<{ v: boolean }>("select recovery_adjusts as v from public.profiles where id = $1", [USER_A])).rows[0].v, false);
});
