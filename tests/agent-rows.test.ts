// The connector's profile and plan rows (#68): agent_read_state and agent_apply read and write every profile and plan
// column the app syncs. src/lib/cloud-rows.ts is the app's definition of those rows, so these tests write rows the way
// the outbox does, read them through the connector, apply connector changes and compare the stored row with what the
// app itself would have written. A new synced column that read or apply misses fails here.
import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import type { PGlite } from "@electric-sql/pglite";
import { mesocycleRow, profileFields } from "../src/lib/cloud-rows.ts";
import type { CompletedWorkoutRecord, Mesocycle, UserProfile } from "../src/lib/training/types.ts";
import { fixtureMesocycle, fixtureSnapshot, fixtureWorkout, NOW } from "./fixtures.ts";
import { applyPreview, createKey, openDatabase, previewOperation, previewPatch, readState, resetDatabase, rpc, service, USER_A } from "./db-helper.ts";

let db: PGlite;
before(async () => { db = await openDatabase(); });
beforeEach(async () => { await resetDatabase(db); });
after(async () => { await db?.close(); });

const fullProfile = (): UserProfile => ({
  ...fixtureSnapshot().profile!, name: "Alex", trainingAge: "advanced", goal: "strength", goals: ["strength", "fat-loss"],
  availableDays: 5, dietPhase: "hypocaloric", weightUnit: "lbs", autoProgression: false, recoveryAdjusts: false, notes: "Left shoulder is cranky.",
});

const record = (workoutId: string, week: number): CompletedWorkoutRecord => ({ workoutId, week, completedAt: NOW - 10_000,
  exercises: [{ exerciseId: "bb-flat-bench", targetSets: 4, targetReps: 10, sets: [{ weight: 60, reps: 10, completed: true }] }] } as CompletedWorkoutRecord);

const fullPlan = (): Mesocycle => ({
  ...fixtureMesocycle(), name: "Spring block",
  musclePriorities: { Chest: "high" } as Mesocycle["musclePriorities"],
  report: { muscleGrowth: { Chest: 4 }, bestExercises: [], estimatedLandmarks: {}, recommendations: ["Keep pressing"] },
  completedWorkouts: [record("workout-a", 1)],
  weekWorkouts: { "2": [fixtureWorkout("workout-a", "db-incline-press")] },
  adaptiveSets: { Chest: [8, 11, 13, 4] }, decidedWeeks: [2], recoveryWeeks: [{ muscle: "Chest", week: 2 }],
  dismissedProposals: ["deload-early-3"], skippedWorkouts: [{ workoutId: "workout-b", week: 1, skippedAt: NOW - 5_000 }],
});

/** Writes a row the way the outbox does: only the columns the app's row builder names. */
async function appWrite(table: "profiles" | "mesocycles", row: Record<string, unknown>, conflict: string) {
  const cols = Object.keys(row).map(c => `"${c}"`).join(", ");
  const updates = Object.keys(row).filter(c => c !== conflict).map(c => `"${c}" = excluded."${c}"`).join(", ");
  await db.query(`insert into public.${table}(${cols}) select ${cols} from jsonb_populate_record(null::public.${table}, $1) on conflict(${conflict}) do update set ${updates}`, [JSON.stringify(row)]);
}

/** The stored row, limited to the columns the app's row builder names, with timestamps as epoch milliseconds. */
async function storedColumns(table: "profiles" | "mesocycles", id: string, expected: Record<string, unknown>) {
  const row = (await db.query<{ row: Record<string, unknown> }>(`select to_jsonb(t) as row from public.${table} t where id = $1`, [id])).rows[0].row;
  const norm = (k: string, v: unknown) => k === "created_at" && v ? new Date(v as string).getTime() : v;
  return {
    stored: Object.fromEntries(Object.keys(expected).map(k => [k, norm(k, row[k])])),
    expected: Object.fromEntries(Object.entries(expected).map(([k, v]) => [k, norm(k, v)])),
  };
}

test("read: the connector sees every profile and plan column the app syncs", async () => {
  const profile = fullProfile(), plan = fullPlan();
  await appWrite("profiles", { id: USER_A, ...profileFields(profile) }, "id");
  await appWrite("mesocycles", mesocycleRow(USER_A, plan), "id");
  const key = await createKey(db);
  const state = await readState(db, key.hash);
  assert.deepEqual(state.profile, profile);
  assert.deepEqual(state.mesocycles.find(m => m.id === plan.id), plan);
});

test("apply: a connector write lands in the same columns, with the same values, the app writes", async () => {
  const key = await createKey(db);
  // A new plan: created_at is written once, so the reset fixture's meso-a would keep its own.
  const profile = fullProfile(), plan = { ...fullPlan(), id: "meso-new" };
  await applyPreview(db, key.hash, await previewPatch(db, key.hash, { profile, mesocycles: [plan] }));
  for (const [table, expectedRow] of [["profiles", { id: USER_A, ...profileFields(profile) }], ["mesocycles", mesocycleRow(USER_A, plan)]] as const) {
    const { stored, expected } = await storedColumns(table, table === "profiles" ? USER_A : plan.id, expectedRow);
    assert.deepEqual(stored, expected, `${table} matches the app's row`);
  }
  // Clearing: a plan without engine state and a profile without notes or ranked goals clear those columns.
  const bare = { ...fixtureMesocycle(), id: plan.id }, plain = fixtureSnapshot().profile!;
  await applyPreview(db, key.hash, await previewPatch(db, key.hash, { profile: plain, mesocycles: [bare] }), "request-0002");
  const cleared = await db.query<{ training_state: unknown; notes: unknown; goals: unknown }>("select m.training_state, p.notes, p.goals from public.mesocycles m join public.profiles p on p.id = m.user_id where m.id = $1", [bare.id]);
  assert.deepEqual(cleared.rows[0], { training_state: {}, notes: null, goals: null });
});

test("a connector start in week 2 decides the week into training_state and keeps the app's skipped sessions", async () => {
  const plan: Mesocycle = { ...fixtureMesocycle(), completedWorkouts: [record("workout-a", 1)],
    skippedWorkouts: [{ workoutId: "workout-b", week: 1, skippedAt: NOW - 5_000 }], dismissedProposals: ["deload-early-3"] };
  await appWrite("mesocycles", mesocycleRow(USER_A, plan), "id");
  const key = await createKey(db);
  const preview = await previewOperation(db, key.hash, { action: "start_workout", mesocycleId: plan.id, workoutId: "workout-a", week: 2, checkIn: { Chest: 2 } });
  await applyPreview(db, key.hash, preview);
  const state = (await db.query<{ training_state: Record<string, unknown> }>("select training_state from public.mesocycles where id = $1", [plan.id])).rows[0].training_state;
  assert.deepEqual(state.decidedWeeks, [2]);
  assert.ok(state.adaptiveSets && typeof state.adaptiveSets === "object", "the week's sets are stored");
  assert.deepEqual(state.skippedWorkouts, plan.skippedWorkouts);
  assert.deepEqual(state.dismissedProposals, ["deload-early-3"]);
  // Read back through the connector, the decision is already made: a second start would not decide again.
  const meso = (await readState(db, key.hash)).mesocycles.find(m => m.id === plan.id)!;
  assert.deepEqual(meso.decidedWeeks, [2]);
});

test("plan menu actions (#70) apply atomically, show in the change list and undo back to the app's row", async () => {
  const key = await createKey(db);
  const original = (await readState(db, key.hash)).mesocycles.find(m => m.id === "meso-a")!;
  const actions = [
    { action: "skip_week", mesocycleId: "meso-a" },
    { action: "rename_plan", mesocycleId: "meso-a", name: "Renamed" },
    { action: "duplicate_plan", mesocycleId: "meso-a", name: "Copy" },
    { action: "end_plan", mesocycleId: "meso-a" },
    { action: "delete_plan", mesocycleId: "meso-a" },
  ];
  for (const [i, operation] of actions.entries()) {
    const before = await readState(db, key.hash);
    const applied = await applyPreview(db, key.hash, await previewOperation(db, key.hash, operation), `plan-menu-${i}-do`);
    const after = await readState(db, key.hash);
    assert.notDeepEqual(after.mesocycles, before.mesocycles, `${operation.action} changed the plans`);
    const audit = await rpc<{ action: string; undoable: boolean }[]>(db, service, "agent_read_audit", [key.hash, 1]);
    assert.deepEqual([audit[0].action, audit[0].undoable], [operation.action, true], `${operation.action} is in the change list`);
    const undo = await rpc<{ id: string }>(db, service, "agent_undo_preview", [key.hash, applied.auditId]);
    await applyPreview(db, key.hash, undo, `plan-menu-${i}-undo`);
    assert.deepEqual((await readState(db, key.hash)).mesocycles, before.mesocycles, `undo of ${operation.action} restores the plans`);
  }
  // Undo of skip_week restored the app's own row, training state included.
  const { stored, expected } = await storedColumns("mesocycles", "meso-a", mesocycleRow(USER_A, original));
  assert.deepEqual(stored, expected);
});
