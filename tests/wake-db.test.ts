// Wake Me Up write functions: the guards that keep the owed ledger honest under concurrent requests live in SQL.
import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import type { PGlite } from "@electric-sql/pglite";
import { asActor, type Actor, oauthClient, openDatabase, owner, resetDatabase, service, USER_A, USER_B } from "./db-helper.ts";

let db: PGlite;
before(async () => { db = await openDatabase(); });
beforeEach(async () => { await resetDatabase(db); });
after(async () => { await db?.close(); });

const DEADLINE = "2026-12-08T06:45:00Z";
const call = <T>(sql: string, args: unknown[], actor: Actor = service) => asActor(db, actor, async tx => (await tx.query<T>(sql, args)).rows);
const claim = (user = USER_A, date = "2026-12-08", max = 30, stake = 500) =>
  call<{ attempts: number; status: string; deadline_at: Date; stake_cents: number }>("select * from public.wake_claim_check($1, $2, 'a cup of coffee', $3, $4, $5)", [user, date, DEADLINE, stake, max]);
const verdict = async (approved: boolean, score: number, date = "2026-12-08") =>
  (await call<{ ok: boolean }>("select public.wake_record_verdict($1, $2, $3, $4, $5) ok", [USER_A, date, approved, score, "2026-12-08T06:40:00Z"]))[0].ok;
const settle = (rows: unknown[]) => call("select public.wake_settle_missed($1, $2)", [USER_A, JSON.stringify(rows)]);
const pay = async (cents: number, user = USER_A) => (await call<{ ok: boolean }>("select public.wake_add_payment($1, $2) ok", [user, cents]))[0].ok;
const seed = (date: string, status: string, stake = 0, attempts = 1) =>
  db.query("insert into public.wake_days(user_id, local_date, target, status, stake_cents, attempts, match_score) values ($1, $2, 'a cup of coffee', $3, $4, $5, 0.9)", [USER_A, date, status, stake, attempts]);
const dayRow = async (date: string) => (await db.query<{ status: string; stake_cents: number; attempts: number; match_score: number | null; approved_at: Date | null }>(
  "select status, stake_cents, attempts, match_score, approved_at from public.wake_days where user_id = $1 and local_date = $2", [USER_A, date])).rows[0];

test("wake_claim_check inserts pending, counts attempts up to the cap, and refuses a non-pending row", async () => {
  const first = await claim();
  assert.equal(first.length, 1); assert.equal(first[0].attempts, 1); assert.equal(first[0].status, "pending");
  assert.equal(first[0].stake_cents, 500, "the stake in force is written with the row");
  assert.equal((await claim(USER_A, "2026-12-08", 30, 100))[0].stake_cents, 500, "a later claim does not reprice it");
  assert.equal(new Date(first[0].deadline_at).toISOString(), "2026-12-08T06:45:00.000Z");
  for (let i = 3; i <= 30; i++) assert.equal((await claim())[0].attempts, i);
  assert.deepEqual(await claim(), [], "the 31st check is refused");
  assert.equal((await dayRow("2026-12-08")).attempts, 30);
  assert.equal((await claim(USER_B))[0].attempts, 1, "another user is unaffected");

  for (const status of ["approved", "missed", "off"]) {
    const date = { approved: "2026-12-01", missed: "2026-12-02", off: "2026-12-03" }[status]!;
    await seed(date, status, status === "missed" ? 500 : 0);
    assert.deepEqual(await claim(USER_A, date), [], `${status} rows are final`);
    assert.equal((await dayRow(date)).status, status); assert.equal((await dayRow(date)).attempts, 1);
  }
});

test("wake_record_verdict scores a pending row, approves it, and never downgrades an approved row", async () => {
  await claim();
  assert.equal(await verdict(false, 0.2), true);
  assert.equal((await dayRow("2026-12-08")).status, "pending");
  assert.ok(Math.abs((await dayRow("2026-12-08")).match_score! - 0.2) < 1e-6);
  assert.equal(await verdict(true, 0.95), true);
  const approved = await dayRow("2026-12-08");
  assert.equal(approved.status, "approved"); assert.ok(approved.approved_at);
  assert.equal(await verdict(false, 0.1), false, "nothing recorded");
  assert.deepEqual(await dayRow("2026-12-08"), approved, "a late rejection changes nothing");
  await seed("2026-12-02", "missed", 500);
  assert.equal(await verdict(true, 0.99, "2026-12-02"), false);
  assert.equal((await dayRow("2026-12-02")).status, "missed", "a miss cannot be approved after the fact");
});

test("wake_settle_missed inserts misses and converts pending, but never overwrites approved, missed or off", async () => {
  await seed("2026-12-01", "approved");
  await seed("2026-12-02", "missed", 500);
  await seed("2026-12-03", "off");
  await seed("2026-12-04", "pending");
  await claim(USER_A, "2026-12-08", 30, 500); // pending with a fixed deadline and the stake in force at the time
  const rows: { localDate: string; target: string; stakeCents: number; deadlineAt: string | number }[] = ["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-07", "2026-12-08"].map(localDate =>
    ({ localDate, target: "a cup of coffee", stakeCents: 900, deadlineAt: `${localDate}T06:45:00Z` }));
  rows.push({ localDate: "2026-12-09", target: "a cup of coffee", stakeCents: 900, deadlineAt: Date.parse("2026-12-09T06:45:00Z") });
  await settle(rows);
  assert.deepEqual([(await dayRow("2026-12-08")).status, (await dayRow("2026-12-08")).stake_cents], ["missed", 500], "a fixed-deadline row keeps its stake");
  assert.equal((await dayRow("2026-12-01")).status, "approved");
  assert.deepEqual([(await dayRow("2026-12-02")).status, (await dayRow("2026-12-02")).stake_cents], ["missed", 500], "a recorded miss keeps its stake");
  assert.equal((await dayRow("2026-12-03")).status, "off");
  assert.deepEqual([(await dayRow("2026-12-04")).status, (await dayRow("2026-12-04")).stake_cents], ["missed", 900]);
  assert.deepEqual([(await dayRow("2026-12-07")).status, (await dayRow("2026-12-07")).stake_cents], ["missed", 900]);
  const deadline = (await db.query<{ d: Date }>("select deadline_at d from public.wake_days where user_id = $1 and local_date = '2026-12-07'", [USER_A])).rows[0].d;
  assert.equal(new Date(deadline).toISOString(), "2026-12-07T06:45:00.000Z");
  const fromMs = (await db.query<{ d: Date }>("select deadline_at d from public.wake_days where user_id = $1 and local_date = '2026-12-09'", [USER_A])).rows[0].d;
  assert.equal(new Date(fromMs).toISOString(), "2026-12-09T06:45:00.000Z", "epoch ms is accepted too");
});

test("wake_mark_fault marks only a pending row, and a faulted pending row settles off with no stake", async () => {
  await claim(USER_A, "2026-12-08", 30, 500);
  await seed("2026-12-01", "approved");
  await seed("2026-12-02", "missed", 500);
  const mark = async (date: string) => (await call<{ ok: boolean }>("select public.wake_mark_fault($1, $2) ok", [USER_A, date]))[0].ok;
  assert.equal(await mark("2026-12-08"), true);
  assert.equal(await mark("2026-12-01"), false, "an approved row is final");
  assert.equal(await mark("2026-12-02"), false, "a missed row is final");
  assert.equal(await mark("2026-12-05"), false, "no row, nothing to mark");
  const faulted = (await db.query<{ n: number }>("select count(*)::int n from public.wake_days where user_id = $1 and faulted_at is not null", [USER_A])).rows[0].n;
  assert.equal(faulted, 1);
  await settle([{ localDate: "2026-12-08", target: "a cup of coffee", stakeCents: 900, deadlineAt: DEADLINE }]);
  assert.deepEqual([(await dayRow("2026-12-08")).status, (await dayRow("2026-12-08")).stake_cents], ["off", 0]);
  assert.equal(await pay(501), false, "the excused morning adds nothing to what is owed");
  assert.equal(await pay(500), true, "only the real miss is owed");
});

test("wake_add_payment refuses any amount above what is owed", async () => {
  assert.equal(await pay(100), false, "nothing owed yet");
  await seed("2026-12-01", "missed", 500);
  await seed("2026-12-02", "missed", 300);
  assert.equal(await pay(900), false);
  assert.equal(await pay(500), true);
  assert.equal(await pay(301), false);
  assert.equal(await pay(300), true);
  assert.equal(await pay(1), false);
  assert.equal(await pay(100, USER_B), false, "another user's misses do not count");
  assert.equal((await db.query<{ n: number }>("select coalesce(sum(amount_cents), 0)::int n from public.wake_payments where user_id = $1", [USER_A])).rows[0].n, 800);
});

test("the wake write functions are service-only", async () => {
  const fns = ["wake_claim_check(uuid,date,text,timestamptz,integer,integer)", "wake_record_verdict(uuid,date,boolean,real,timestamptz)", "wake_settle_missed(uuid,jsonb)", "wake_mark_fault(uuid,date)", "wake_add_payment(uuid,integer)"];
  for (const fn of fns) {
    for (const role of ["anon", "authenticated"]) {
      assert.equal((await db.query<{ ok: boolean }>("select has_function_privilege($1, $2, 'EXECUTE') ok", [role, `public.${fn}`])).rows[0].ok, false, `${role} must not execute ${fn}`);
    }
    assert.equal((await db.query<{ ok: boolean }>("select has_function_privilege('service_role', $1, 'EXECUTE') ok", [`public.${fn}`])).rows[0].ok, true);
    const p = (await db.query<{ secdef: boolean; config: string[] | null }>("select prosecdef secdef, proconfig config from pg_proc where oid = $1::regprocedure", [`public.${fn}`])).rows[0];
    assert.equal(p.secdef, true); assert.deepEqual(p.config, ["search_path=\"\""]);
  }
  for (const actor of [owner(USER_A), oauthClient("client-1", USER_A), { role: "anon" } as const]) {
    await assert.rejects(asActor(db, actor, tx => tx.query("select * from public.wake_claim_check($1, '2026-12-09', 'x', now(), 500, 30)", [USER_A])), /permission denied/);
    await assert.rejects(asActor(db, actor, tx => tx.query("select public.wake_add_payment($1, 1)", [USER_A])), /permission denied/);
    await assert.rejects(asActor(db, actor, tx => tx.query("select public.wake_settle_missed($1, '[]')", [USER_A])), /permission denied/);
    await assert.rejects(asActor(db, actor, tx => tx.query("select public.wake_mark_fault($1, '2026-12-08')", [USER_A])), /permission denied/);
    await assert.rejects(asActor(db, actor, tx => tx.query("select public.wake_record_verdict($1, '2026-12-08', true, 1, now())", [USER_A])), /permission denied/);
  }
});
