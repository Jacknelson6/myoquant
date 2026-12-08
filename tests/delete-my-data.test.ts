import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import type { PGlite } from "@electric-sql/pglite";
import { applyPreview, asActor, createKey, oauthClient, openDatabase, owner, previewOperation, readState, resetDatabase, service, USER_A, USER_B } from "./db-helper.ts";

let db: PGlite;
before(async () => { db = await openDatabase(); });
beforeEach(async () => { await resetDatabase(db); });
after(async () => { await db?.close(); });

const count = async (table: string, userId: string, column = "user_id") =>
  Number((await db.query<{ n: string }>(`select count(*) as n from public.${table} where ${column} = $1`, [userId])).rows[0].n);
const TABLES: [string, string][] = [["mesocycles", "user_id"], ["user_preferences", "user_id"], ["profiles", "id"], ["workout_history", "user_id"],
  ["weekly_reviews", "user_id"], ["weekly_review_attempts", "user_id"], ["agent_previews", "user_id"], ["agent_audit", "user_id"]];

async function seed(userId: string, mesoId: string) {
  await db.query("insert into public.workout_history(id,user_id,mesocycle_id,name) values ($1,$2,$3,'Push')", [`h-${userId}`, userId, mesoId]);
  await db.query("insert into public.weekly_reviews(user_id,mesocycle_id,week,summary) values ($1,$2,1,'ok')", [userId, mesoId]);
  await db.query("insert into public.weekly_review_attempts(user_id,mesocycle_id,week,status,created_at) values ($1,$2,1,'succeeded', now() - interval '3 days'), ($1,$2,2,'succeeded', now())", [userId, mesoId]);
}
const del = (actor: Parameters<typeof asActor>[1]) => asActor(db, actor, async tx => (await tx.query<{ r: Record<string, number> }>("select public.delete_my_data() as r")).rows[0].r);

test("delete_my_data removes only the caller's rows, including AI change history, and returns counts", async () => {
  await seed(USER_A, "meso-a"); await seed(USER_B, "meso-b");
  for (const id of [USER_A, USER_B]) {
    const key = await createKey(db, id);
    await applyPreview(db, key.hash, await previewOperation(db, key.hash, { action: "update_settings", settings: { name: `Renamed ${id.slice(0, 2)}` } }));
  }
  const before: Record<string, number> = Object.fromEntries(await Promise.all(TABLES.map(async ([t, c]) => [t, await count(t, USER_B, c)])));
  assert.ok(Object.values(before).every(n => n > 0), `user B has rows everywhere: ${JSON.stringify(before)}`);
  assert.ok(await count("agent_audit", USER_A) > 0);

  const result = await del(owner(USER_A, String((await readState(db, (await createKey(db, USER_A, "second")).hash)).epoch)));
  assert.equal(result.workoutHistory, 1); assert.equal(result.mesocycles, 1); assert.equal(result.weeklyReviews, 1);
  assert.equal(result.reviewAttempts, 1, "attempts from the last 24 hours stay, so the daily cap cannot be reset");
  assert.equal(result.preferences, 1); assert.equal(result.profile, 1); assert.ok(result.agentAudit >= 1); assert.ok(result.agentPreviews >= 1);

  for (const [t, c] of TABLES) {
    if (t === "weekly_review_attempts") assert.equal(await count(t, USER_A, c), 1, "only the recent attempt remains");
    else assert.equal(await count(t, USER_A, c), 0, `${t} emptied for the caller`);
    assert.equal(await count(t, USER_B, c), before[t], `${t} untouched for the other user`);
  }
  assert.ok(await count("agent_credentials", USER_A) > 0, "connected AI apps are not revoked");
  assert.ok(await count("agent_state", USER_B) > 0);
});

test("it succeeds against a stale epoch with the agent trigger, advances the epoch, then stale writes conflict", async () => {
  const key = await createKey(db);
  await applyPreview(db, key.hash, await previewOperation(db, key.hash, { action: "update_settings", settings: { name: "Bumped" } }));
  const epochBefore = (await readState(db, key.hash)).epoch;
  assert.ok(epochBefore > 0);
  await del(owner(USER_A, "0")); // stale epoch header would be rejected by a direct delete
  const epochAfter = Number((await db.query<{ epoch: string }>("select epoch from public.agent_state where user_id = $1", [USER_A])).rows[0].epoch);
  assert.equal(epochAfter, Number(epochBefore) + 1);
  assert.equal(await count("mesocycles", USER_A), 0);
  // The caller's own header is restored: a stale device write after the delete is rejected.
  await assert.rejects(asActor(db, owner(USER_A, String(epochBefore)), tx => tx.query("insert into public.user_preferences(user_id) values ($1)", [USER_A])), /agent_sync_conflict/);
  await asActor(db, owner(USER_A, String(epochAfter)), tx => tx.query("insert into public.user_preferences(user_id) values ($1)", [USER_A]));
});

test("it works for a user with no rows at all", async () => {
  await db.query("delete from public.agent_state where user_id = $1", [USER_A]);
  await del(owner(USER_A, "0"));
  assert.equal(await count("agent_state", USER_A), 1);
});

test("anon, service_role without a user, and OAuth client tokens cannot call it", async () => {
  await assert.rejects(del({ role: "anon" }), /permission denied/);
  await assert.rejects(del(service), /permission denied/);
  await assert.rejects(del({ role: "authenticated" }), /authentication_required/);
  await assert.rejects(del(oauthClient("client-1", USER_A)), /forbidden/);
  assert.equal(await count("mesocycles", USER_A), 1);
  assert.equal(await count("mesocycles", USER_B), 1);
});

// Rows kept on purpose (see the delete_my_data migration): the account's sync state, connected AI apps, and the last
// 24 hours of the model-call ledger behind the daily cap. Every other public table must be empty for the user.
const KEPT: Record<string, string> = {
  agent_state: "epoch row, advanced so stale devices refresh",
  agent_credentials: "connected AI apps stay until revoked in Settings",
  weekly_review_attempts: "last 24 hours only, so the daily model-call cap cannot be reset",
};

async function ownedTables(): Promise<[string, string][]> {
  const rows = (await db.query<{ t: string; c: string }>(
    `select c.table_name as t, c.column_name as c from information_schema.columns c
     join information_schema.tables t on t.table_schema = c.table_schema and t.table_name = c.table_name and t.table_type = 'BASE TABLE'
     where c.table_schema = 'public' and (c.column_name = 'user_id' or (c.table_name = 'profiles' and c.column_name = 'id'))
     order by 1`)).rows;
  return rows.map(r => [r.t, r.c]);
}

async function seedEverything(userId: string, mesoId: string, slug: string) {
  await seed(userId, mesoId);
  await db.query("insert into public.plan_shares(slug,user_id,mesocycle_id,snapshot) values ($1,$2,$3,'{\"v\":1}')", [slug, userId, mesoId]);
  const conn = (await db.query<{ id: string }>("insert into public.wearable_connections(user_id,provider) values ($1,'oura') returning id", [userId])).rows[0].id;
  await db.query("insert into public.wearable_tokens(connection_id,user_id,access_token_enc,refresh_token_enc,expires_at) values ($1,$2,'a','r',now() + interval '1 day')", [conn, userId]);
  await db.query("insert into public.wearable_oauth_states(state,user_id,provider,code_verifier,expires_at) values ($1,$2,'oura','v',now() + interval '10 minutes')", [`state-${slug}`, userId]);
  await db.query("insert into public.recovery_days(user_id,provider,day,readiness_score) values ($1,'oura',current_date,80)", [userId]);
  await db.query("insert into public.rest_checkins(user_id,day,sleep) values ($1,current_date,'good')", [userId]);
  await db.query("insert into public.wake_settings(user_id,timezone,schedule,recipient_name,pay_url,targets) values ($1,'UTC','[null,\"06:30\",null,null,null,null,null]'::jsonb,'Claire','https://venmo.com/u/c',array['coffee'])", [userId]);
  await db.query("insert into public.wake_days(user_id,local_date,target,status,stake_cents) values ($1,current_date,'coffee','missed',500)", [userId]);
  await db.query("insert into public.wake_payments(user_id,amount_cents) values ($1,500)", [userId]);
  const key = await createKey(db, userId);
  await applyPreview(db, key.hash, await previewOperation(db, key.hash, { action: "update_settings", settings: { name: `Renamed ${slug}` } }));
}

test("after delete_my_data no public table holds the user's rows, apart from the documented account rows", async () => {
  await seedEverything(USER_A, "meso-a", "shareAAAAAAAA"); await seedEverything(USER_B, "meso-b", "shareBBBBBBBB");
  const tables = await ownedTables();
  for (const [t, c] of tables) assert.ok(await count(t, USER_A, c) > 0, `the seed covers ${t}, so a new table cannot slip past this test`);
  const before: Record<string, number> = Object.fromEntries(await Promise.all(tables.map(async ([t, c]) => [t, await count(t, USER_B, c)])));

  const result = await del(owner(USER_A, String((await db.query<{ e: string }>("select epoch e from public.agent_state where user_id = $1", [USER_A])).rows[0].e)));
  assert.equal(result.planShares, 1);
  assert.equal(result.restCheckins, 1);
  assert.equal(result.wakeSettings, 1); assert.equal(result.wakeDays, 1); assert.equal(result.wakePayments, 1);

  for (const [t, c] of tables) {
    if (t === "weekly_review_attempts") assert.equal(await count(t, USER_A, c), 1, "only the attempt from the last 24 hours remains");
    else if (t in KEPT) assert.ok(await count(t, USER_A, c) > 0, `${t} is kept: ${KEPT[t]}`);
    else assert.equal(await count(t, USER_A, c), 0, `${t} still has rows for the user`);
    assert.equal(await count(t, USER_B, c), before[t], `${t} untouched for the other user`);
  }
  // The share page no longer serves the deleted user's link; the other user's still works.
  const share = (slug: string) => asActor(db, { role: "anon" }, async tx => (await tx.query<{ r: unknown }>("select public.get_plan_share($1) r", [slug])).rows[0].r);
  assert.equal(await share("shareAAAAAAAA"), null);
  assert.ok(await share("shareBBBBBBBB"));
});
