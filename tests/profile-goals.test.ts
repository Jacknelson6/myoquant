// Ranked goals (Settings > Profile > Goals): the list, the engine goal that follows it, the store migration, the cloud
// row, backup import, the MCP connector and the weekly review.
import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import type { PGlite } from "@electric-sql/pglite";
import { prepareChange } from "../src/lib/agents/domain.ts";
import { operationSchema } from "../src/lib/agents/schema.ts";
import { mesocycleHandoffPrompt } from "../src/lib/agents/handoff.ts";
import { profileFields } from "../src/lib/cloud-rows.ts";
import { buildReviewInput } from "../src/lib/review/input.ts";
import { REVIEW_SYSTEM_PROMPT } from "../src/lib/review/generate.ts";
import { getExerciseById } from "../src/lib/exercises.ts";
import { cleanGoals, engineGoal, goalsOf, migrateProfileGoals, promoteGoal, withGoals } from "../src/lib/training/goals.ts";
import { applyPatch, fixtureSnapshot, NOW } from "./fixtures.ts";
import { applyPreview, createKey, openDatabase, previewOperation, readState, resetDatabase } from "./db-helper.ts";

test("clean goals: known values only, no repeats, at most 4, never empty", () => {
  assert.deepEqual(cleanGoals(["strength", "bogus", "strength", "fat-loss"]), ["strength", "fat-loss"]);
  assert.deepEqual(cleanGoals([], "strength"), ["strength"]);
  assert.deepEqual(cleanGoals("hypertrophy"), ["hypertrophy"]);
  assert.equal(cleanGoals(["hypertrophy", "strength", "fat-loss", "maintenance", "hypertrophy"]).length, 4);
});

test("the engine goal is the first ranked goal the engine knows; fat loss alone means maintenance", () => {
  assert.equal(engineGoal(["fat-loss", "strength"]), "strength");
  assert.equal(engineGoal(["fat-loss"]), "maintenance");
  assert.deepEqual(withGoals(["fat-loss", "hypertrophy"]), { goals: ["fat-loss", "hypertrophy"], goal: "hypertrophy" });
  assert.deepEqual(promoteGoal(["hypertrophy", "fat-loss", "strength"], "strength"), ["strength", "hypertrophy", "fat-loss"]);
});

test("migration: a saved profile without goals reads as [goal]; a stale list falls back to [goal]", () => {
  const legacy = { profile: { ...fixtureSnapshot().profile!, goal: "strength" as const }, mesocycles: [] };
  const migrated = migrateProfileGoals(legacy);
  assert.deepEqual(migrated.profile.goals, ["strength"]);
  assert.equal(migrated.mesocycles, legacy.mesocycles, "other state passes through");
  assert.equal(migrateProfileGoals({ profile: null }).profile, null);
  const kept = migrateProfileGoals({ profile: { ...legacy.profile, goal: "hypertrophy" as const, goals: ["hypertrophy" as const, "fat-loss" as const] } });
  assert.deepEqual(kept.profile.goals, ["hypertrophy", "fat-loss"]);
  // An older client changed only `goal`: the list no longer leads to it, so it is not trusted.
  assert.deepEqual(goalsOf({ goal: "maintenance", goals: ["hypertrophy", "fat-loss"] }), ["maintenance"]);
  assert.deepEqual(goalsOf(null), ["hypertrophy"]);
});

test("the cloud profile row carries goals only when they say more than goal", () => {
  const profile = fixtureSnapshot().profile!;
  assert.equal("goals" in profileFields(profile), false);
  assert.equal("goals" in profileFields({ ...profile, goals: ["hypertrophy"] }), false);
  const ranked = profileFields({ ...profile, goal: "hypertrophy", goals: ["hypertrophy", "fat-loss"] });
  assert.deepEqual(ranked.goals, ["hypertrophy", "fat-loss"]);
  assert.equal(ranked.goal, "hypertrophy");
});

test("update_settings: goals set the ranked list and goal; a lone goal moves to the top; repeats are rejected", () => {
  let state = fixtureSnapshot();
  const ranked = prepareChange(state, { action: "update_settings", settings: { goals: ["fat-loss", "strength", "hypertrophy"] } }, NOW);
  assert.deepEqual(ranked.patch.profile?.goals, ["fat-loss", "strength", "hypertrophy"]);
  assert.equal(ranked.patch.profile?.goal, "strength");
  state = applyPatch(state, ranked.patch);
  const legacy = prepareChange(state, { action: "update_settings", settings: { goal: "hypertrophy" } }, NOW);
  assert.deepEqual(legacy.patch.profile?.goals, ["hypertrophy", "fat-loss", "strength"]);
  assert.equal(operationSchema.safeParse({ action: "update_settings", settings: { goals: ["strength", "strength"] } }).success, false);
  assert.equal(operationSchema.safeParse({ action: "update_settings", settings: { goals: [] } }).success, false);
});

test("handoff and weekly review mention the goals in order", () => {
  const profile = { ...fixtureSnapshot().profile!, goal: "hypertrophy" as const, goals: ["hypertrophy" as const, "fat-loss" as const] };
  assert.match(mesocycleHandoffPrompt(profile), /my goals, in order, are build muscle, then lose fat/);
  const input = buildReviewInput(fixtureSnapshot().mesocycles[0], 1, getExerciseById, null, profile);
  assert.deepEqual(input.goals, ["Build muscle", "Lose fat"]);
  assert.match(REVIEW_SYSTEM_PROMPT, /- goals: /);
  assert.equal("goals" in buildReviewInput(fixtureSnapshot().mesocycles[0], 1, getExerciseById, null, null), false);
});

let db: PGlite;
before(async () => { db = await openDatabase(); });
beforeEach(async () => { await resetDatabase(db); });
after(async () => { await db?.close(); });

test("database: the agent snapshot reads ranked goals and apply writes them; the column rejects bad lists", async () => {
  const key = await createKey(db);
  assert.equal("goals" in (await readState(db, key.hash)).profile!, false, "a legacy row has no list");
  await applyPreview(db, key.hash, await previewOperation(db, key.hash, { action: "update_settings", settings: { goals: ["strength", "fat-loss"] } }));
  let profile = (await readState(db, key.hash)).profile!;
  assert.deepEqual(profile.goals, ["strength", "fat-loss"]);
  assert.equal(profile.goal, "strength");
  await applyPreview(db, key.hash, await previewOperation(db, key.hash, { action: "update_settings", settings: { name: "Renamed" } }), "request-0002");
  assert.deepEqual((await readState(db, key.hash)).profile!.goals, ["strength", "fat-loss"], "other setting changes keep the list");
  await applyPreview(db, key.hash, await previewOperation(db, key.hash, { action: "update_settings", settings: { goal: "maintenance" } }), "request-0003");
  profile = (await readState(db, key.hash)).profile!;
  assert.deepEqual(profile.goals, ["maintenance", "strength", "fat-loss"]);
  assert.equal(profile.goal, "maintenance");
  await assert.rejects(db.query("update public.profiles set goals = array['strength','strength']"), /profiles_goals_allowed/);
  await assert.rejects(db.query("update public.profiles set goals = array['cardio']"), /profiles_goals_allowed/);
  await assert.rejects(db.query("update public.profiles set goals = array[]::text[]"), /profiles_goals_allowed/);
});
