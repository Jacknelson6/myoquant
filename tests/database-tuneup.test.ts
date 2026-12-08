// Database tune-up (ticket #67): access rules check the user once per statement, one policy per action per table,
// every foreign key indexed, only intended functions callable by anon and authenticated, and owner-only tables.
import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import type { PGlite } from "@electric-sql/pglite";
import { asActor, oauthClient, openDatabase, owner, resetDatabase, rpc, service, USER_A, USER_B } from "./db-helper.ts";

let db: PGlite;
before(async () => { db = await openDatabase(); });
beforeEach(async () => { await resetDatabase(db); });
after(async () => { await db?.close(); });

const executable = async (role: string) => (await db.query<{ name: string }>(
  `select p.proname as name from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and has_function_privilege($1, p.oid, 'EXECUTE') order by 1`, [role])).rows.map(r => r.name);

test("only the share page read is executable by anon", async () => {
  assert.deepEqual(await executable("anon"), ["get_plan_share"]);
});

test("signed-in users can execute only what the app calls directly", async () => {
  assert.deepEqual(await executable("authenticated"), [
    "agent_epoch", "agent_grant_oauth", "agent_list_keys", "agent_revoke_key", "app_read_state", "delete_my_data", "get_plan_share", "profile_goals_valid",
  ]);
});

test("weekly review and note check claims are service-only and act for the user the edge function names", async () => {
  for (const fn of ["claim_weekly_review(uuid,text,integer)", "finish_weekly_review(uuid,uuid,boolean)", "claim_note_check(uuid)"]) {
    for (const role of ["anon", "authenticated"]) {
      assert.equal((await db.query<{ ok: boolean }>("select has_function_privilege($1, $2, 'EXECUTE') ok", [role, `public.${fn}`])).rows[0].ok, false, `${role} must not execute ${fn}`);
    }
  }
  const call = <T>(sql: string, args: unknown[]) => asActor(db, service, async tx => (await tx.query<{ r: T }>(sql, args)).rows[0].r);
  const id = await call<string>("select public.claim_weekly_review($1, 'meso-a', 1) r", [USER_A]);
  await assert.rejects(call("select public.claim_weekly_review($1, 'meso-a', 1) r", [USER_A]), /review_in_progress/);
  await call("select public.finish_weekly_review($1, $2, true) r", [USER_B, id]); // another user's id changes nothing
  assert.equal((await db.query<{ s: string }>("select status s from public.weekly_review_attempts where id = $1", [id])).rows[0].s, "pending");
  await call("select public.finish_weekly_review($1, $2, true) r", [USER_A, id]);
  assert.equal((await db.query<{ s: string }>("select status s from public.weekly_review_attempts where id = $1", [id])).rows[0].s, "succeeded");
  await call("select public.claim_note_check($1) r", [USER_A]);
  await assert.rejects(call("select public.claim_note_check($1) r", [null]), /authentication_required/);
  assert.equal((await db.query<{ n: number }>("select count(*)::int n from public.weekly_review_attempts where user_id = $1 and kind = 'note_check'", [USER_A])).rows[0].n, 1);
});

test("old API key functions are gone", async () => {
  const left = await db.query<{ name: string }>("select proname name from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and proname in ('agent_create_key')");
  assert.deepEqual(left.rows, []);
});

test("access rules read the current user once per statement, never per row", async () => {
  const policies = await db.query<{ name: string; expr: string }>(
    "select tablename || '.' || policyname as name, coalesce(qual, '') || ' ' || coalesce(with_check, '') as expr from pg_policies where schemaname = 'public'");
  assert.ok(policies.rows.length > 0);
  for (const { name, expr } of policies.rows) {
    const calls = expr.match(/auth\.(uid|jwt|role)\(\)/g)?.length ?? 0;
    const wrapped = expr.match(/SELECT auth\.(uid|jwt|role)\(\)/g)?.length ?? 0;
    assert.equal(wrapped, calls, `${name} re-evaluates auth per row: ${expr}`);
  }
});

test("each table has at most one policy per action, with the OAuth client rule folded in", async () => {
  const rows = await db.query<{ tablename: string; cmd: string; n: number; restrictive: number }>(
    `select tablename, a.cmd, count(*)::int n, count(*) filter (where permissive = 'RESTRICTIVE')::int restrictive
     from pg_policies p cross join unnest(array['SELECT','INSERT','UPDATE','DELETE']) a(cmd)
     where schemaname = 'public' and (p.cmd = a.cmd or p.cmd = 'ALL') group by 1, 2`);
  for (const r of rows.rows) {
    assert.equal(r.n, 1, `${r.tablename} has ${r.n} policies for ${r.cmd}`);
    assert.equal(r.restrictive, 0, `${r.tablename} still has a restrictive policy`);
  }
});

test("every foreign key has an index that leads with its columns", async () => {
  const missing = await db.query<{ fk: string }>(`
    select c.conrelid::regclass || ' ' || c.conname as fk from pg_constraint c
    join pg_namespace n on n.oid = c.connamespace
    where c.contype = 'f' and n.nspname = 'public' and not exists (
      select 1 from pg_index i where i.indrelid = c.conrelid
        and (i.indkey::int2[])[0:cardinality(c.conkey) - 1] = c.conkey)`);
  assert.deepEqual(missing.rows, []);
});

test("hot connector reads use their indexes", async () => {
  await db.query("analyze");
  const plan = async (sql: string) => db.transaction(async tx => {
    await tx.exec("set local enable_seqscan = off");
    return (await tx.query<{ "QUERY PLAN": string }>(`explain ${sql}`, [USER_A])).rows.map(r => r["QUERY PLAN"]).join("\n");
  });
  assert.match(await plan("select id from public.workout_history where user_id = $1 order by completed_at desc limit 20"), /workout_history_completed_at_idx/);
  assert.match(await plan("select id from public.mesocycles where user_id = $1"), /mesocycles_user_id_idx/);
  // #69: agent_read's history page by date range and agent_authorize's grant lookup.
  assert.match(await plan("select id from public.workout_history where user_id = $1 and completed_at >= now() - interval '30 days' and completed_at < now() order by completed_at desc, id limit 20"), /workout_history_completed_at_idx/);
  assert.match(await plan("select token_hash from public.agent_credentials where user_id = $1 and oauth_client_id = 'client-1'"), /agent_credentials_oauth_grant/);
  assert.match(await plan("select 1 from public.agent_credentials where token_hash = $1::text"), /agent_credentials_token_hash_key/);
});

test("agent_history_rows, the history query agent_read runs, uses the history indexes", async () => {
  await db.query("analyze");
  // The function has a SET clause, so Postgres never inlines it and EXPLAIN of a call shows only a function scan.
  // Plan its body as stored in the catalog (the latest migration's definition), with the owner and filter bound.
  const body = (await db.query<{ src: string }>("select prosrc as src from pg_proc where proname = 'agent_history_rows'")).rows[0].src
    .trim().replace(/;$/, "").replace(/\bp_owner\b/g, "$1::uuid").replace(/\bp_filter\b/g, "$2::jsonb");
  const plan = async (filter: object, outer = (sql: string) => sql) => db.transaction(async tx => {
    await tx.exec("set local enable_seqscan = off");
    return (await tx.query<{ "QUERY PLAN": string }>(`explain ${outer(body)}`, [USER_A, JSON.stringify(filter)])).rows.map(r => r["QUERY PLAN"]).join("\n");
  });
  const page = (sql: string) => `select r.id from (${sql}) r order by r.completed_at desc, r.id limit 20`;
  const DAY = 86_400_000, now = Date.now();
  assert.match(await plan({ limit: 20 }, page), /workout_history_completed_at_idx/, "a history page");
  assert.match(await plan({ from: now - 30 * DAY, to: now }, page), /workout_history_completed_at_idx/, "a date range");
  assert.match(await plan({ mesocycleId: "meso-a", raw: true }), /workout_history_(completed_at|user_id|mesocycle_id)\w*/, "one plan's rows");
  assert.doesNotMatch(await plan({ limit: 20 }, page), /Seq Scan on workout_history/);
  // The plan-slot check reads only the owner's plans through an index, never every plan.
  const slots = await plan({});
  assert.match(slots, /Index Scan using mesocycles_(pkey|user_id_idx) on mesocycles/);
  assert.doesNotMatch(slots, /Seq Scan/);
});

test("anon cannot read or write any table, so none is exposed in the public GraphQL schema", async () => {
  const exposed = await db.query<{ t: string }>(`
    select c.relname t from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'v', 'm')
      and (has_table_privilege('anon', c.oid, 'SELECT') or has_table_privilege('anon', c.oid, 'INSERT')
        or has_table_privilege('anon', c.oid, 'UPDATE') or has_table_privilege('anon', c.oid, 'DELETE'))`);
  assert.deepEqual(exposed.rows, []);
});

test("signed-in users reach only the tables the app uses", async () => {
  const reachable = await db.query<{ t: string }>(`
    select c.relname t from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r' and has_table_privilege('authenticated', c.oid, 'SELECT') order by 1`);
  assert.deepEqual(reachable.rows.map(r => r.t), ["mesocycles", "plan_shares", "profiles", "recovery_days", "rest_checkins", "user_preferences", "wake_days", "wake_payments", "wake_settings", "wearable_connections", "weekly_reviews", "workout_history"]);
});

// Seeds one row per user in every owned table, then checks what each caller can see and change.
async function seedOwnedRows() {
  for (const [uid, tag] of [[USER_A, "a"], [USER_B, "b"]] as const) {
    await db.query("insert into public.workout_history(id,user_id,name,completed_at,exercises) values ($1,$2,'Push',now(),'[]')", [`hist-${tag}`, uid]);
    await db.query("insert into public.weekly_reviews(user_id,mesocycle_id,week,summary) values ($1,'meso',1,'ok')", [uid]);
    await db.query("insert into public.plan_shares(slug,user_id,snapshot) values ($1,$2,'{}')", [`share${tag}12345678`, uid]);
    await db.query("insert into public.wearable_connections(user_id,provider) values ($1,'oura')", [uid]);
    await db.query("insert into public.recovery_days(user_id,provider,day,readiness_score) values ($1,'oura','2026-12-01',80)", [uid]);
    await db.query("insert into public.rest_checkins(user_id,day,sleep) values ($1,'2026-12-01','good')", [uid]);
    await db.query("insert into public.wake_settings(user_id,timezone,schedule,recipient_name,pay_url,targets) values ($1,'UTC','[null,null,null,null,null,null,null]'::jsonb,'Claire','https://venmo.com/u/c',array['coffee'])", [uid]);
    await db.query("insert into public.wake_days(user_id,local_date,target,status) values ($1,'2026-12-01','coffee','pending')", [uid]);
    await db.query("insert into public.wake_payments(user_id,amount_cents) values ($1,500)", [uid]);
  }
}

const owned = [
  { table: "profiles", key: "id", writable: true },
  { table: "mesocycles", key: "user_id", writable: true },
  { table: "user_preferences", key: "user_id", writable: true },
  { table: "workout_history", key: "user_id", writable: true },
  { table: "weekly_reviews", key: "user_id", writable: true },
  { table: "plan_shares", key: "user_id", writable: true },
  { table: "rest_checkins", key: "user_id", writable: true },
  { table: "wearable_connections", key: "user_id", writable: false },
  { table: "recovery_days", key: "user_id", writable: false },
  { table: "wake_settings", key: "user_id", writable: false },
  { table: "wake_days", key: "user_id", writable: false },
  { table: "wake_payments", key: "user_id", writable: false },
] as const;

test("on a fresh database each owned table is readable only by its owner", async () => {
  await seedOwnedRows();
  for (const { table, key } of owned) {
    const seen = (await asActor(db, owner(USER_A), tx => tx.query<{ k: string }>(`select ${key}::text k from public.${table}`))).rows.map(r => r.k);
    assert.deepEqual(seen, [USER_A], `${table}: owner sees only their own row`);
    assert.equal((await asActor(db, oauthClient("client-1", USER_A), tx => tx.query(`select 1 from public.${table}`))).rows.length, 0, `${table}: OAuth client tokens see nothing`);
    await assert.rejects(asActor(db, { role: "anon" }, tx => tx.query(`select 1 from public.${table}`)), /permission denied/, `${table}: anon is refused`);
  }
});

test("on a fresh database each owned table is writable only by its owner", async () => {
  await seedOwnedRows();
  const updatable: Record<string, string> = { profiles: "name = name", mesocycles: "name = name", user_preferences: "onboarding_complete = true", workout_history: "name = 'Pull'", weekly_reviews: "decisions = '{}'::jsonb", plan_shares: "revoked_at = now()", rest_checkins: "sleep = 'poor'" };
  for (const { table, key, writable } of owned) {
    if (!writable) {
      await assert.rejects(asActor(db, owner(USER_A), tx => tx.query(`delete from public.${table}`)), /permission denied/, `${table} is read-only for the owner`);
      continue;
    }
    const changed = (await asActor(db, owner(USER_A), tx => tx.query<{ k: string }>(`update public.${table} set ${updatable[table]} returning ${key}::text k`))).rows.map(r => r.k);
    assert.deepEqual(changed, [USER_A], `${table}: owner updates only their own row`);
    assert.equal((await asActor(db, oauthClient("client-1", USER_A), tx => tx.query(`update public.${table} set ${updatable[table]} returning 1`))).rows.length, 0, `${table}: OAuth client tokens change nothing`);
  }
  // Inserting a row for someone else is refused everywhere the owner can insert.
  await assert.rejects(asActor(db, owner(USER_A), tx => tx.query("insert into public.mesocycles(id,user_id,name,split,duration_weeks,start_week,workouts,volume_progression) values ('x',$1,'x','x',4,1,'[]','{}')", [USER_B])), /row-level security/);
  await assert.rejects(asActor(db, owner(USER_A), tx => tx.query("insert into public.plan_shares(slug,user_id,snapshot) values ('stolen12345',$1,'{}')", [USER_B])), /row-level security/);
  await assert.rejects(asActor(db, owner(USER_A), tx => tx.query("insert into public.weekly_reviews(user_id,mesocycle_id,week,summary) values ($1,'meso',2,'x')", [USER_B])), /row-level security/);
  // Deletes reach only the owner's rows.
  assert.equal((await asActor(db, owner(USER_A), tx => tx.query("delete from public.plan_shares returning 1"))).rows.length, 1);
  assert.equal((await asActor(db, owner(USER_A), tx => tx.query("delete from public.workout_history returning 1"))).rows.length, 1);
  assert.equal((await db.query<{ n: number }>("select count(*)::int n from public.workout_history where user_id = $1", [USER_B])).rows[0].n, 1);
  // The first-party app path still works end to end.
  assert.equal((await rpc<{ user_id: string }>(db, owner(), "app_read_state")).user_id, USER_A);
});
