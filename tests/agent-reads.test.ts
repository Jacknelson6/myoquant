// Fast connector reads (#69): agent_read returns only the parts a tool asks for, with the same shapes as the full
// snapshot (agent_read_state), and agent_authorize resolves a grant, checks revocation, expiry and the rate limit and
// returns the lifter's state key in one round trip.
import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import type { PGlite } from "@electric-sql/pglite";
import { readFromSnapshot, type ReadRequest, type ReadResult } from "../src/lib/agents/reads.ts";
import type { Identity } from "../src/lib/agents/types.ts";
import { NOW } from "./fixtures.ts";
import { asActor, createKey, openDatabase, owner, readState, resetDatabase, rpc, service, USER_A, USER_B } from "./db-helper.ts";

let db: PGlite;
before(async () => { db = await openDatabase(); });
beforeEach(async () => { await resetDatabase(db); });
after(async () => { await db?.close(); });

const DAY = 86_400_000;
const sets = [{ weight: 60, reps: 10, completed: true }];
const exercises = [{ exerciseId: "bb-flat-bench", targetSets: 4, targetReps: 10, sets }];

/** meso-a has one trained slot that is mirrored in workout_history; the other history rows stand alone. */
async function seedHistory() {
  await db.query("update public.mesocycles set completed_workouts = $1 where id = 'meso-a'",
    [JSON.stringify([{ workoutId: "workout-a", week: 1, completedAt: NOW - 4 * DAY, exercises }])]);
  await db.query("insert into public.mesocycles(id,user_id,name,split,duration_weeks,workouts,volume_progression,active,created_at) values ('meso-c',$1,'Older block','Full body',4,'[]','{}',false,to_timestamp($2))", [USER_A, (NOW - 50 * DAY) / 1000]);
  const rows: [string, string, string | null, number, unknown][] = [
    ["mirror", USER_A, "meso-a", NOW - 4 * DAY, null],
    ["extra-a", USER_A, "meso-a", NOW - 3 * DAY, { notes: "Elbow felt fine." }],
    ["standalone", USER_A, null, NOW - 2 * DAY, { notes: "   " }],
    ["older", USER_A, "meso-c", NOW - 40 * DAY, { notes: "Deload went well." }],
    ["newest", USER_A, "meso-a", NOW - DAY, null],
    ["other-user", USER_B, "meso-b", NOW - DAY, { notes: "Not yours." }],
  ];
  for (const [id, user, meso, at, feedback] of rows) {
    await db.query("insert into public.workout_history(id,user_id,mesocycle_id,name,day_of_week,exercises,started_at,completed_at,feedback) values ($1,$2,$3,'Push',1,$4,to_timestamp($5),to_timestamp($6),$7)",
      [id, user, meso, JSON.stringify(exercises), (at - 3_600_000) / 1000, at / 1000, feedback === null ? null : JSON.stringify(feedback)]);
  }
  await db.query("insert into public.plan_shares(slug,user_id,mesocycle_id,snapshot) values ('ShareLinkA01',$1,'meso-a','{}')", [USER_A]);
}

const read = (hash: string, request: ReadRequest) => rpc<ReadResult>(db, service, "agent_read", [hash, JSON.stringify(request)]);

test("every scoped read matches the same parts of the full snapshot", async () => {
  await seedHistory();
  const key = await createKey(db);
  const full = await readState(db, key.hash);
  const requests: ReadRequest[] = [
    {},
    { profile: true, preferences: true },
    { plans: true },
    { plans: { ids: ["meso-c"] } },
    { shares: true },
    { history: {} },
    { history: { raw: true } },
    { history: { raw: true, offset: 1, limit: 2 } },
    { history: { offset: 1, limit: 1 } },
    { history: { mesocycleId: "meso-a" } },
    { history: { from: NOW - 3 * DAY, to: NOW - 2 * DAY } },
    { history: { withNotes: true, limit: 5 } },
    { profile: true, preferences: true, plans: true, history: {}, shares: true },
  ];
  for (const request of requests) assert.deepEqual(await read(key.hash, request), readFromSnapshot(full, request), JSON.stringify(request));
});

test("history pages leave out sessions already on a plan and never show another lifter's rows", async () => {
  await seedHistory();
  const key = await createKey(db);
  const page = await read(key.hash, { history: { limit: 2 } });
  assert.deepEqual(page.history?.map(h => h.id), ["newest", "standalone"]);
  assert.equal(page.historyTotal, 4);
  assert.deepEqual((await read(key.hash, { history: { raw: true } })).history?.map(h => h.id), ["newest", "standalone", "extra-a", "mirror", "older"]);
  assert.deepEqual((await read(key.hash, { history: { withNotes: true } })).history?.map(h => h.id), ["extra-a", "older"]);
  assert.equal(page.profile, undefined, "parts that were not asked for are not read");
});

test("agent_read refuses an unknown or revoked credential", async () => {
  const key = await createKey(db);
  await assert.rejects(read("not-a-key", { profile: true }), /invalid_token/);
  await rpc(db, owner(), "agent_revoke_key", [key.id]);
  await assert.rejects(read(key.hash, { profile: true }), /invalid_token/);
});

interface Authorized extends Identity { tokenHash: string; stateKey: string }
const authorize = (userId: string, clientId: string) => rpc<Authorized | null>(db, service, "agent_authorize", [userId, clientId]);

test("authorize resolves the grant, identity and state key in one call and counts the request", async () => {
  const key = await createKey(db, USER_A, "client-1");
  const grant = await authorize(USER_A, "client-1");
  assert.ok(grant);
  assert.equal(grant.tokenHash, key.hash);
  assert.equal(grant.userId, USER_A);
  assert.equal(grant.credentialId, key.id);
  assert.ok(grant.scopes.includes("data:read"));
  assert.match(grant.stateKey, /^\d+:\d+:[0-9a-f]{32}$/);
  assert.equal(await authorize(USER_A, "someone-else"), null);
  assert.equal(await authorize(USER_B, "client-1"), null);
  const left = (await db.query<{ rate_tokens: number }>("select rate_tokens from public.agent_credentials where id = $1", [key.id])).rows[0].rate_tokens;
  assert.ok(left >= 59 && left < 60, "the call was counted against the grant's allowance");
});

test("authorize refuses revoked and expired grants and enforces the rate limit", async () => {
  const key = await createKey(db, USER_A, "client-1");
  await db.query("update public.agent_credentials set rate_window = now(), rate_tokens = 0 where id = $1", [key.id]);
  await assert.rejects(authorize(USER_A, "client-1"), /rate_limit_exceeded/);
  await db.query("update public.agent_credentials set expires_at = now() - interval '1 minute' where id = $1", [key.id]);
  await assert.rejects(authorize(USER_A, "client-1"), /invalid_token/);
  await db.query("update public.agent_credentials set expires_at = now() + interval '1 day', revoked_at = now() where id = $1", [key.id]);
  await assert.rejects(authorize(USER_A, "client-1"), /invalid_token/);
});

test("a change made in the app moves the state key, including an in-progress workout save", async () => {
  await createKey(db, USER_A, "client-1");
  const first = (await authorize(USER_A, "client-1"))!.stateKey;
  const epoch = String((await db.query<{ epoch: number }>("select epoch from public.agent_state where user_id = $1", [USER_A])).rows[0].epoch);
  await asActor(db, owner(USER_A, epoch), tx => tx.query("update public.mesocycles set name = 'Renamed in the app' where id = 'meso-a'"));
  const second = (await authorize(USER_A, "client-1"))!.stateKey;
  assert.notEqual(second, first);
  await asActor(db, owner(USER_A, epoch), tx => tx.query("update public.user_preferences set active_workout = $1 where user_id = $2", [JSON.stringify({ id: "workout-a", name: "Push" }), USER_A]));
  const third = (await authorize(USER_A, "client-1"))!.stateKey;
  assert.notEqual(third, second, "an active workout save does not move the revision but must move the key");
  assert.equal((await authorize(USER_A, "client-1"))!.stateKey, third, "no change, same key");
});

test("the new connector functions are service-only", async () => {
  for (const fn of ["agent_read(text,jsonb)", "agent_authorize(uuid,text)"]) {
    for (const role of ["anon", "authenticated"]) {
      assert.equal((await db.query<{ ok: boolean }>("select has_function_privilege($1, $2, 'EXECUTE') ok", [role, `public.${fn}`])).rows[0].ok, false, `${role} must not execute ${fn}`);
    }
    assert.equal((await db.query<{ ok: boolean }>("select has_function_privilege('service_role', $1, 'EXECUTE') ok", [`public.${fn}`])).rows[0].ok, true);
  }
});

/** #73: weekly reviews for both lifters, A's lessons and an Oura link with a stored day of readings. */
async function seedLearningAndReviews() {
  const review = (user: string, meso: string, week: number, summary: string, at: number) => db.query(
    "insert into public.weekly_reviews(user_id,mesocycle_id,week,summary,proposals,decisions,created_at) values ($1,$2,$3,$4,$5,$6,to_timestamp($7))",
    [user, meso, week, summary, JSON.stringify([{ type: "deload_now", title: "Deload now", rationale: "Tired." }]), JSON.stringify({ "0": "dismissed" }), at / 1000]);
  await review(USER_A, "meso-a", 1, "Week one went well.", NOW - 8 * DAY);
  await review(USER_A, "meso-a", 2, "Week two held.", NOW - DAY);
  await review(USER_A, "meso-c", 3, "An older plan.", NOW - 30 * DAY);
  await review(USER_B, "meso-b", 1, "Not yours.", NOW);
  await db.query("update public.user_preferences set progress_seen = $1 where user_id = $2", [JSON.stringify({ learned: ["sets-per-week"], lessons: ["keep"] }), USER_A]);
  await db.query("update public.user_preferences set progress_seen = $1 where user_id = $2", [JSON.stringify({ learned: ["keep-grow"] }), USER_B]);
}

test("reviews, lessons and the wearable link read only the lifter's own rows, as readFromSnapshot means them", async () => {
  await seedLearningAndReviews();
  const key = await createKey(db);
  const decisions = { "0": "dismissed" as const }, proposals = [{ type: "deload_now" as const, title: "Deload now", rationale: "Tired." }];
  // agent_read_state carries the reviews too (20261217000000); progressSeen and the wearable link are agent_read only.
  const full = { ...(await readState(db, key.hash)), progressSeen: { learned: ["sets-per-week"], lessons: ["keep"] }, wearable: null };
  const ids = (await db.query<{ id: string }>("select id from public.weekly_reviews where user_id = $1 order by created_at desc", [USER_A])).rows.map(r => r.id);
  assert.deepEqual(full.weeklyReviews, [
    { id: ids[0], mesocycleId: "meso-a", week: 2, summary: "Week two held.", proposals, decisions, createdAt: NOW - DAY },
    { id: ids[1], mesocycleId: "meso-a", week: 1, summary: "Week one went well.", proposals, decisions, createdAt: NOW - 8 * DAY },
    { id: ids[2], mesocycleId: "meso-c", week: 3, summary: "An older plan.", proposals, decisions, createdAt: NOW - 30 * DAY },
  ]);
  const requests: ReadRequest[] = [
    { progressSeen: true }, { wearable: true }, { reviews: {} }, { reviews: { limit: 1 } }, { reviews: { offset: 1, limit: 5 } },
    { reviews: { mesocycleId: "meso-a" } }, { reviews: { mesocycleId: "meso-b" } }, { reviews: { id: ids[1] } }, { reviews: { id: ids[1], mesocycleId: "meso-c" } }, { plans: true, reviews: { limit: 20 }, progressSeen: true, wearable: true },
  ];
  for (const request of requests) assert.deepEqual(await read(key.hash, request), readFromSnapshot(full, request), JSON.stringify(request));
  const other = await createKey(db, USER_B);
  assert.deepEqual((await read(other.hash, { reviews: {} })).weeklyReviews?.map(r => r.summary), ["Not yours."]);
});

test("a lifter with no preferences row reads empty lessons, and the wearable link never carries readings", async () => {
  const key = await createKey(db);
  await db.query("delete from public.user_preferences where user_id = $1", [USER_A]);
  assert.deepEqual((await read(key.hash, { progressSeen: true })).progressSeen, {});
  await db.query("insert into public.wearable_connections(user_id,provider,status) values ($1,'oura','needs_reconnect')", [USER_A]);
  await db.query("insert into public.recovery_days(user_id,provider,day,readiness_score,sleep_minutes) values ($1,'oura','2026-12-05',58,310)", [USER_A]);
  const result = await read(key.hash, { wearable: true });
  assert.deepEqual(result.wearable, { provider: "oura", status: "needs_reconnect" });
  assert.doesNotMatch(JSON.stringify(result), /58|310|readiness|sleep/);
  assert.equal((await read((await createKey(db, USER_B)).hash, { wearable: true })).wearable, null, "another lifter's link is not yours");
});
