import assert from "node:assert/strict";
import test from "node:test";
import { prepareChange } from "../src/lib/agents/domain.ts";
import { SPLIT_TEMPLATES } from "../src/lib/split-templates.ts";
import { ALL_MUSCLE_GROUPS } from "../src/lib/training/types.ts";
import type { Mesocycle, MuscleGroup, MusclePriority } from "../src/lib/training/types.ts";
import {
  copyMesocycle, generateSplit, newMesocycle, resizeMesocycle, resizedFields, setsPerSession, targetFrequency,
  workoutsFromDays, workoutsFromSplitTemplate,
} from "../src/lib/training/plan.ts";
import { calculateAllVolumeProgressions, recalculateRamp } from "../src/lib/volume-calc.ts";
import { VOLUME_DEFAULTS } from "../src/lib/volume-defaults.ts";
import { fixtureMesocycle, fixtureSnapshot, NOW } from "./fixtures.ts";

const priorities = (over: Partial<Record<MuscleGroup, MusclePriority>> = {}) =>
  Object.fromEntries(ALL_MUSCLE_GROUPS.map(m => [m, over[m] ?? "normal"])) as Record<MuscleGroup, MusclePriority>;

// ── generateSplit ────────────────────────────────────────────────────────────

for (const days of [2, 3, 4, 5, 6]) {
  test(`generateSplit gives a usable ${days}-day split`, () => {
    const p = priorities({ Chest: "top", Back: "high", Calves: "maintenance", Abs: "none" });
    const split = generateSplit(p, days);
    assert.equal(split.length, days);
    for (const day of split) {
      assert.ok(day.exercises.length > 0, `${day.name} has exercises`);
      assert.ok(day.muscles.length > 0, `${day.name} has muscles`);
      for (const ex of day.exercises) assert.ok(day.muscles.includes(ex.muscle), `${ex.exerciseId} belongs to a muscle trained that day`);
    }
    const placed = new Set(split.flatMap(d => d.muscles));
    for (const m of ALL_MUSCLE_GROUPS) assert.equal(placed.has(m), p[m] !== "none", `${m} ${p[m] === "none" ? "is skipped" : "is placed"}`);
    assert.equal(new Set(split.map(d => d.name)).size, days, "day names are unique");
    const chestDays = split.filter(d => d.muscles.includes("Chest")).length;
    assert.equal(chestDays, targetFrequency("top", days), "emphasized muscle gets its target frequency");
  });
}

test("generateSplit favors favorite exercises and varies a muscle across sessions", () => {
  const p = priorities({ Chest: "top" });
  const split = generateSplit(p, 4, ["db-incline-press"]);
  const chest = split.flatMap(d => d.exercises).filter(e => e.muscle === "Chest").map(e => e.exerciseId);
  assert.equal(new Set(chest).size, chest.length, "no chest exercise repeats");
});

test("planning constants keep their meaning", () => {
  assert.equal(targetFrequency("none", 5), 0);
  assert.equal(targetFrequency("normal", 3), 1);
  assert.equal(targetFrequency("normal", 4), 2);
  assert.equal(setsPerSession("maintenance"), 2);
});

// ── newMesocycle: one shape from every creator ───────────────────────────────

test("newMesocycle yields one shape from the builder, wizard, copy and MCP create paths", () => {
  const p = priorities();
  const vp = calculateAllVolumeProgressions(VOLUME_DEFAULTS.intermediate, 5, p);
  const builder = newMesocycle({ name: "Mine", split: "Custom", durationWeeks: 5, workouts: workoutsFromDays(generateSplit(p, 4)), volumeProgression: vp, musclePriorities: p });
  const wizard = newMesocycle({ name: "Template", split: SPLIT_TEMPLATES[0].name, durationWeeks: 5, workouts: workoutsFromSplitTemplate(SPLIT_TEMPLATES[0]), volumeProgression: vp, musclePriorities: p });
  const copy = copyMesocycle({ ...fixtureMesocycle(), musclePriorities: p });

  const state = fixtureSnapshot();
  const change = prepareChange(state, { action: "create_routine", name: "Via MCP", split: "Custom", durationWeeks: 5,
    workouts: [{ name: "A", dayOfWeek: 1, exercises: [{ exerciseId: "bb-flat-bench", targetSets: 3, targetReps: 10 }] }] }, NOW);
  const mcp = change.patch.mesocycles!.find(m => m.name === "Via MCP")!;

  const keys = (m: Mesocycle) => Object.keys(m).sort();
  for (const m of [wizard, copy, mcp]) assert.deepEqual(keys(m), keys(builder));
  for (const m of [builder, wizard, copy, mcp]) {
    assert.equal(m.startWeek, 0);
    assert.deepEqual(m.completedWorkouts, []);
    assert.deepEqual(m.weekWorkouts, {});
    assert.equal(m.adaptiveSets, undefined);
  }
  assert.equal(builder.active, true);
  assert.equal(mcp.active, false, "MCP creates inactive");
});

test("copyMesocycle starts clean: no engine state or history, heaviest weight becomes the start", () => {
  const source: Mesocycle = { ...fixtureMesocycle(), adaptiveSets: { Chest: [8, 9, 10, 4] }, decidedWeeks: [2], recoveryWeeks: [{ muscle: "Chest", week: 2 }],
    dismissedProposals: ["p1"], weekWorkouts: { "2": fixtureMesocycle().workouts },
    completedWorkouts: [{ workoutId: "workout-a", week: 1, completedAt: 1, exercises: [{ exerciseId: "bb-flat-bench", targetSets: 4, targetReps: 10,
      sets: [{ weight: 60, reps: 10, completed: true }, { weight: 70, reps: 8, completed: true }] }] }] };
  const copy = copyMesocycle(source);
  assert.notEqual(copy.id, source.id);
  assert.equal(copy.name, "Four-week block 2");
  assert.equal(copy.adaptiveSets, undefined);
  assert.equal(copy.decidedWeeks, undefined);
  assert.equal(copy.recoveryWeeks, undefined);
  assert.equal(copy.dismissedProposals, undefined);
  assert.deepEqual(copy.weekWorkouts, {});
  assert.equal(copy.workouts[0].exercises[0].suggestedWeight, 70);
});

test("builder to create: generated days become a block with planned exercises", () => {
  const p = priorities();
  const days = generateSplit(p, 3);
  const workouts = workoutsFromDays(days);
  const meso = newMesocycle({ name: "Built", split: "Full Body", durationWeeks: 6, workouts, volumeProgression: calculateAllVolumeProgressions(VOLUME_DEFAULTS.intermediate, 6, p), musclePriorities: p });
  assert.equal(meso.workouts.length, 3);
  assert.deepEqual(meso.workouts.map(w => w.dayOfWeek), [0, 2, 4]); // Mon, Wed, Fri: rest between, not stacked
  assert.equal(new Set(meso.workouts.map(w => w.id)).size, 3);
  assert.deepEqual(meso.workouts.map(w => w.exercises.map(e => e.exerciseId)), days.map(d => d.exercises.map(e => e.exerciseId)));
  assert.ok(meso.workouts.every(w => w.exercises.every(e => e.targetSets === 3 && e.targetReps > 0 && e.sets.length === 0)));
  assert.equal(meso.volumeProgression.Chest.length, 6);
});

// ── resizeMesocycle ──────────────────────────────────────────────────────────

/** Five weeks, week 2 and 3 decided, weeks 1-2 trained, a custom deload workout, and a recovery session. */
function running(): Mesocycle {
  const base = fixtureMesocycle();
  const volumeProgression = Object.fromEntries(Object.keys(base.volumeProgression).map(m => [m, [8, 10, 12, 14, 4]])) as Mesocycle["volumeProgression"];
  const record = (workoutId: string, week: number) => ({ workoutId, week, completedAt: week, exercises: [] });
  return { ...base, durationWeeks: 5, volumeProgression,
    adaptiveSets: { Chest: [8, 11, 13, 14, 4] }, decidedWeeks: [2, 3], recoveryWeeks: [{ muscle: "Chest", week: 3 }],
    completedWorkouts: [record("workout-a", 1), record("workout-b", 1), record("workout-a", 2), record("workout-b", 2)],
    weekWorkouts: { "3": base.workouts, "5": base.workouts.map(w => ({ ...w, name: `${w.name} (deload)` })) } };
}

test("growing keeps decided state and moves the deload to the new last week", () => {
  const meso = running();
  const grown = resizeMesocycle(meso, 7);
  assert.equal(grown.durationWeeks, 7);
  for (const row of Object.values(grown.volumeProgression)) {
    assert.equal(row.length, 7);
    assert.equal(row[6], 4, "deload value is the last week");
    assert.equal(row[0], 8, "start is kept");
  }
  assert.deepEqual(grown.adaptiveSets?.Chest?.slice(0, 3), [8, 11, 13], "decided weeks keep their sets");
  assert.equal(grown.adaptiveSets?.Chest?.length, 7);
  assert.equal(grown.adaptiveSets?.Chest?.[6], grown.volumeProgression.Chest[6], "deload week follows the ramp");
  assert.equal(grown.adaptiveSets?.Chest?.[4], grown.volumeProgression.Chest[4], "old deload week is a training week on the ramp now");
  assert.deepEqual(grown.decidedWeeks, [2, 3]);
  assert.deepEqual(grown.recoveryWeeks, [{ muscle: "Chest", week: 3 }]);
  assert.deepEqual(Object.keys(grown.weekWorkouts ?? {}).sort(), ["3", "7"], "the deload override moved with the deload");
  assert.equal(grown.weekWorkouts?.["7"][0].name, "Push (deload)");
  assert.equal(grown.completedWorkouts?.length, 4, "history untouched");
});

test("shrinking drops future state and moves the deload", () => {
  const meso = running();
  const shrunk = resizeMesocycle(meso, 3);
  assert.equal(shrunk.durationWeeks, 3);
  for (const row of Object.values(shrunk.volumeProgression)) {
    assert.equal(row.length, 3);
    assert.equal(row[2], 4, "deload value is the last week");
  }
  assert.equal(shrunk.adaptiveSets?.Chest?.length, 3);
  assert.deepEqual(shrunk.adaptiveSets?.Chest?.slice(0, 2), [8, 11]);
  assert.equal(shrunk.adaptiveSets?.Chest?.[2], 4, "week 3 was decided as a training week; as the deload it resets to the deload sets");
  assert.deepEqual(shrunk.decidedWeeks, [2], "the deload week is never decided");
  assert.deepEqual(shrunk.recoveryWeeks, [], "no recovery sessions on the deload week");
  assert.deepEqual(Object.keys(shrunk.weekWorkouts ?? {}), ["3"], "overrides past the end are gone");
  assert.deepEqual(resizedFields(shrunk).durationWeeks, 3);
});

test("resize keeps the lifter's start, peak and deload values", () => {
  const meso = running();
  const shrunk = resizeMesocycle(meso, 4);
  assert.deepEqual(shrunk.volumeProgression.Chest, recalculateRamp(8, 14, 4, 4));
});

test("shrinking below a trained week is refused with a readable error", () => {
  const meso = running();
  assert.throws(() => resizeMesocycle(meso, 1), /at least 2 weeks/);
  const trained = { ...meso, completedWorkouts: [...(meso.completedWorkouts ?? []), { workoutId: "workout-a", week: 4, completedAt: 4, exercises: [] }] };
  assert.throws(() => resizeMesocycle(trained, 3), /You've already trained week 4, so the plan can't be shorter than that\./);
  assert.equal(resizeMesocycle(trained, 4).durationWeeks, 4, "the trained week itself may become the deload");
});

test("shrinking below the week you are on is refused", () => {
  const meso = running(); // weeks 1-2 done, so week 3 is next
  assert.throws(() => resizeMesocycle(meso, 2), /already trained week 2|You're on week 3/);
  assert.equal(resizeMesocycle(meso, 3).durationWeeks, 3);
});

test("a block cannot grow once its deload week has been trained", () => {
  const meso = running();
  const done = { ...meso, completedWorkouts: [...(meso.completedWorkouts ?? []), { workoutId: "workout-a", week: 5, completedAt: 5, exercises: [] }] };
  assert.throws(() => resizeMesocycle(done, 6), /deload week/);
});

test("resizing to the same length returns the block unchanged", () => {
  const meso = running();
  assert.equal(resizeMesocycle(meso, 5), meso);
});
