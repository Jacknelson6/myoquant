// "Recovering well?" in the database (20261218100000_recovering_well.sql, #82): agent_apply refuses an over-limit
// preview without the lifter's answer, applies it as previewed on Yes (the good-recovery mark lands in the plan's
// training_state and reads back) and the trimmed change on No; undo reverses the change that was applied.
import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import type { PGlite } from "@electric-sql/pglite";
import type { Preview, Snapshot } from "../src/lib/agents/types.ts";
import { workoutsForWeek } from "../src/lib/training/weeks.ts";
import { applyPreview, createKey, openDatabase, previewOperation, readState, resetDatabase, rpc, service } from "./db-helper.ts";

let db: PGlite;
before(async () => { db = await openDatabase(); });
beforeEach(async () => {
  await resetDatabase(db);
  await db.query(`update public.profiles set volume_landmarks = jsonb_set(volume_landmarks, '{Chest}', '{"mv":1,"mev":2,"mav":4,"mrv":6}')`);
});
after(async () => { await db?.close(); });

const overLimit = (state: Snapshot) => {
  const meso = state.mesocycles[0];
  return { action: "edit_week", mesocycleId: meso.id, week: 1, workouts: workoutsForWeek(meso, 1).map(w => ({ id: w.id, name: w.name, dayOfWeek: w.dayOfWeek,
    exercises: w.exercises.map(e => ({ exerciseId: e.exerciseId, targetSets: e.exerciseId === "bb-flat-bench" ? 7 : e.targetSets, targetReps: e.targetReps })) })) };
};
const bench = (state: Snapshot) => workoutsForWeek(state.mesocycles[0], 1)[0].exercises.find(e => e.exerciseId === "bb-flat-bench")!.targetSets;

test("an over-limit preview needs the answer, and Yes applies it with the good-recovery mark", async () => {
  const key = await createKey(db), start = await readState(db, key.hash);
  const preview = await previewOperation(db, key.hash, overLimit(start));
  assert.equal(preview.recoveringWell?.question, "Recovering well?");
  await assert.rejects(applyPreview(db, key.hash, preview), /recovering_well_required/);
  await applyPreview(db, key.hash, preview, "answer-yes-1", true);
  const state = await readState(db, key.hash);
  assert.equal(bench(state), 7);
  assert.deepEqual(state.mesocycles[0].goodRecoveryWeeks, [{ muscle: "Chest", week: 1 }]);
  const stored = (await db.query<{ t: Record<string, unknown> }>("select training_state as t from public.mesocycles where id = $1", [start.mesocycles[0].id])).rows[0].t;
  assert.deepEqual(stored.goodRecoveryWeeks, [{ muscle: "Chest", week: 1 }], "the app reads the mark from training_state");
});

test("No applies the trimmed change, and undo reverses that change", async () => {
  const key = await createKey(db), start = await readState(db, key.hash);
  const applied = await applyPreview(db, key.hash, await previewOperation(db, key.hash, overLimit(start)), "answer-no-1", false);
  const state = await readState(db, key.hash);
  assert.equal(bench(state), 6);
  assert.equal(state.mesocycles[0].goodRecoveryWeeks, undefined);
  assert.match(applied.summary, /week 1/);
  const undo = await rpc<Preview>(db, service, "agent_undo_preview", [key.hash, applied.auditId]);
  await applyPreview(db, key.hash, undo, "undo-request-1");
  assert.deepEqual((await readState(db, key.hash)).mesocycles, start.mesocycles);
});

test("an answer to a preview within the Limit is ignored", async () => {
  const key = await createKey(db);
  const preview = await previewOperation(db, key.hash, { action: "rename_plan", mesocycleId: (await readState(db, key.hash)).mesocycles[0].id, name: "Renamed" });
  await applyPreview(db, key.hash, preview, "answer-none-1", false);
  assert.equal((await readState(db, key.hash)).mesocycles[0].name, "Renamed");
});
