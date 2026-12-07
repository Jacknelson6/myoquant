// Weekly review decisions in the database (20261217000000_agent_review_decisions.sql): decide_review_suggestion writes
// the plan and weekly_reviews.decisions in one apply, undo puts both back, the app's own decision writes move the
// revision (so a stale preview conflicts), and the new helpers stay internal.
import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import type { PGlite } from "@electric-sql/pglite";
import type { ReadResult } from "../src/lib/agents/reads.ts";
import type { Preview } from "../src/lib/agents/types.ts";
import { workoutsForWeek } from "../src/lib/training/weeks.ts";
import { fixtureSnapshot, NOW } from "./fixtures.ts";
import { applyPreview, asActor, createKey, openDatabase, owner, previewOperation, previewPatch, readState, resetDatabase, rpc, service, USER_A, USER_B } from "./db-helper.ts";

let db: PGlite;
before(async () => { db = await openDatabase(); });
beforeEach(async () => { await resetDatabase(db); });
after(async () => { await db?.close(); });

const proposals = [
  { type: "set_sets", workoutId: "workout-a", exerciseId: "bb-flat-bench", targetSets: 5, title: "One more bench set", rationale: "Chest recovered early." },
  { type: "swap_exercise", workoutId: "workout-b", exerciseId: "lat-pulldown", newExerciseId: "close-grip-pulldown", title: "Swap the pulldown", rationale: "Elbow felt it." },
];

/** Week 1 of each lifter's plan trained and reviewed; returns the review ids. */
async function seedReviews(): Promise<{ a: string; b: string }> {
  const slots = fixtureSnapshot().mesocycles[0].workouts.map(w => ({ workoutId: w.id, week: 1, completedAt: NOW - 1000,
    exercises: w.exercises.map(e => ({ ...e, sets: [{ weight: 60, reps: 10, completed: true }] })) }));
  await db.query("update public.mesocycles set completed_workouts = $1", [JSON.stringify(slots)]);
  const review = async (user: string, meso: string) => (await db.query<{ id: string }>(
    "insert into public.weekly_reviews(user_id,mesocycle_id,week,summary,proposals) values ($1,$2,1,'A solid first week.',$3) returning id",
    [user, meso, JSON.stringify(proposals)])).rows[0].id;
  return { a: await review(USER_A, "meso-a"), b: await review(USER_B, "meso-b") };
}
const decisionsOf = async (id: string) => (await db.query<{ decisions: unknown }>("select decisions from public.weekly_reviews where id = $1", [id])).rows[0].decisions;
const decide = (reviewId: string, suggestionId: number, decision: "apply" | "dismiss") => ({ action: "decide_review_suggestion", reviewId, suggestionId, decision });

test("both reads carry the lifter's reviews with their ids, and agent_read finds one review by id", async () => {
  const ids = await seedReviews();
  const key = await createKey(db);
  const full = await readState(db, key.hash);
  assert.deepEqual(full.weeklyReviews?.map(r => [r.id, r.mesocycleId, r.week, r.decisions]), [[ids.a, "meso-a", 1, {}]]);
  const one = await rpc<ReadResult>(db, service, "agent_read", [key.hash, JSON.stringify({ reviews: { id: ids.a } })]);
  assert.deepEqual(one.weeklyReviews, full.weeklyReviews);
  assert.equal(one.reviewsTotal, 1);
  const theirs = await rpc<ReadResult>(db, service, "agent_read", [key.hash, JSON.stringify({ reviews: { id: ids.b } })]);
  assert.deepEqual([theirs.weeklyReviews, theirs.reviewsTotal], [[], 0], "another lifter's review is not found");
});

test("applying a suggestion writes the plan and the decision in one apply, and undo puts both back", async () => {
  const ids = await seedReviews();
  const key = await createKey(db), start = await readState(db, key.hash);
  const applied = await applyPreview(db, key.hash, await previewOperation(db, key.hash, decide(ids.a, 0, "apply")));
  const state = await readState(db, key.hash);
  assert.equal(workoutsForWeek(state.mesocycles[0], 2)[0].exercises[0].targetSets, 5);
  assert.deepEqual(await decisionsOf(ids.a), { "0": "applied" });
  assert.equal(state.revision > start.revision, true, "the change moved the revision");
  const undo = await rpc<Preview>(db, service, "agent_undo_preview", [key.hash, applied.auditId]);
  await applyPreview(db, key.hash, undo, "undo-request-1");
  const restored = await readState(db, key.hash);
  assert.deepEqual(restored.mesocycles, start.mesocycles);
  assert.deepEqual(await decisionsOf(ids.a), {});
});

test("dismissing writes only the decision", async () => {
  const ids = await seedReviews();
  const key = await createKey(db), start = await readState(db, key.hash);
  await applyPreview(db, key.hash, await previewOperation(db, key.hash, decide(ids.a, 1, "dismiss")));
  assert.deepEqual((await readState(db, key.hash)).mesocycles, start.mesocycles);
  assert.deepEqual(await decisionsOf(ids.a), { "1": "dismissed" });
});

test("the app's decision writes are held to the device's epoch and move the revision, so a stale preview conflicts", async () => {
  const ids = await seedReviews();
  const key = await createKey(db);
  const preview = await previewOperation(db, key.hash, decide(ids.a, 0, "apply"));
  const { epoch } = await readState(db, key.hash);
  const appWrite = (e: string) => asActor(db, owner(USER_A, e), tx => tx.query("update public.weekly_reviews set decisions = $1 where id = $2", [JSON.stringify({ "0": "dismissed" }), ids.a]));
  await assert.rejects(appWrite(String(epoch + 1)), /agent_sync_conflict/, "a device holding other data is refused");
  await appWrite(String(epoch));
  await assert.rejects(applyPreview(db, key.hash, preview), /revision_conflict/);
  assert.deepEqual(await decisionsOf(ids.a), { "0": "dismissed" }, "the app's choice stands");
});

test("a decision patch naming another lifter's review stops the whole apply", async () => {
  const ids = await seedReviews();
  const key = await createKey(db);
  const preview = await previewPatch(db, key.hash, { profile: { ...fixtureSnapshot().profile!, name: "Changed" }, reviewDecisions: [{ id: ids.b, decisions: { "0": "dismissed" } }] });
  await assert.rejects(applyPreview(db, key.hash, preview), /ownership_conflict/);
  assert.deepEqual(await decisionsOf(ids.b), {});
  assert.notEqual((await readState(db, key.hash)).profile!.name, "Changed", "nothing else was written");
});

test("the new helpers are internal: no API role can execute them", async () => {
  for (const fn of ["agent_review_json(public.weekly_reviews)", "agent_apply_review_decisions(uuid,jsonb)"]) {
    for (const role of ["anon", "authenticated", "service_role"]) {
      assert.equal((await db.query<{ ok: boolean }>("select has_function_privilege($1, $2, 'EXECUTE') ok", [role, `public.${fn}`])).rows[0].ok, false, `${role} must not execute ${fn}`);
    }
  }
  for (const fn of ["agent_read(text,jsonb)", "agent_read_state(text)", "agent_apply(text,uuid,text,boolean)"]) {
    for (const role of ["anon", "authenticated"]) {
      assert.equal((await db.query<{ ok: boolean }>("select has_function_privilege($1, $2, 'EXECUTE') ok", [role, `public.${fn}`])).rows[0].ok, false, `${role} must not execute ${fn}`);
    }
  }
});
