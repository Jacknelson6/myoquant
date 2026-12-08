// The builder's promise: what the plan builder shows for week 1 is what the engine programs.
import assert from "node:assert/strict";
import test from "node:test";
import { getExerciseById } from "../src/lib/exercises.ts";
import { SPLIT_TEMPLATES } from "../src/lib/split-templates.ts";
import { allMuscles, draftFromPriorities, draftFromTemplate, draftToMesocycle, setName, topUpToFloor, type MesocycleDraft } from "../src/lib/training/draft.ts";
import { buildSession } from "../src/lib/training/engine/session.ts";
import { VOLUME_DEFAULTS } from "../src/lib/volume-defaults.ts";
import { NOW } from "./fixtures.ts";

const LM = VOLUME_DEFAULTS.intermediate;
let n = 0;
const newId = (p: string) => `${p}-${++n}`;

function assertWeekOneRunsAsBuilt(label: string, draft: MesocycleDraft) {
  const meso = draftToMesocycle(setName(draft, draft.name || "Plan"), LM, NOW);
  meso.workouts.forEach((w, d) => {
    const session = buildSession({ meso, workoutId: w.id, week: 1, lookup: getExerciseById, weightUnit: "kg" });
    const ran = session.exercises.map(e => e.targetSets);
    const built = draft.days[d].exercises.map(e => e.sets);
    assert.deepEqual(ran, built, `${label}, ${w.name}: week 1 runs as built`);
  });
}

test("Ember's plans run in week 1 exactly as the builder shows them", () => {
  for (const days of [2, 3, 4, 5, 6]) {
    assertWeekOneRunsAsBuilt(`Ember ${days} days`, topUpToFloor(draftFromPriorities(allMuscles("normal"), days, 5, { newId }), LM, newId));
  }
});

test("every template runs in week 1 exactly as the builder shows it", () => {
  for (const t of SPLIT_TEMPLATES) assertWeekOneRunsAsBuilt(t.name, draftFromTemplate(t, { newId }));
});

test("a swap or an add into a full session shares its 10 sets, so the day still runs as built", async () => {
  const { addExercise, swapExercise, emptyDraft, setExerciseSets } = await import("../src/lib/training/draft.ts");
  const { getTopExercisesForMuscle } = await import("../src/lib/exercises.ts");
  // Back and traps: swap the arm exercise on the back day for a back exercise.
  const t = SPLIT_TEMPLATES.find(x => x.name.startsWith("Back and traps"))!;
  let d = draftFromTemplate(t, { newId });
  const dayIdx = d.days.findIndex(x => x.exercises.some(e => e.muscle === "Back") && x.exercises.some(e => e.muscle !== "Back"));
  const day = d.days[dayIdx];
  const other = day.exercises.find(e => e.muscle !== "Back")!;
  const used = new Set(day.exercises.map(e => e.exerciseId));
  const backPick = getTopExercisesForMuscle("Back", 20).find(e => !used.has(e.id))!;
  d = swapExercise(d, day.id, other.key, backPick.id, "Back");
  assert.ok(d.days[dayIdx].exercises.filter(e => e.muscle === "Back").reduce((a, e) => a + e.sets, 0) <= 10);
  assertWeekOneRunsAsBuilt("Back and traps after a swap", d);

  // A fourth chest exercise on a day already at 4/3/3.
  let c = emptyDraft(2, { newId });
  const chest = getTopExercisesForMuscle("Chest", 4);
  for (const ex of chest.slice(0, 3)) c = addExercise(c, c.days[0].id, ex.id, "Chest", newId);
  c = setExerciseSets(c, c.days[0].id, c.days[0].exercises[0].key, 4);
  c = addExercise(c, c.days[0].id, chest[3].id, "Chest", newId);
  c = addExercise(c, c.days[1].id, getTopExercisesForMuscle("Quads", 1)[0].id, "Quads", newId);
  assert.equal(c.days[0].exercises.reduce((a, e) => a + e.sets, 0), 10);
  assertWeekOneRunsAsBuilt("four chest exercises", c);
});

test("Ember's ramp keeps every day at or under 30 sets, and the peak still runs as shown", async () => {
  const { draftSummary, DAY_PEAK_SETS } = await import("../src/lib/training/draft.ts");
  for (const days of [2, 3, 4, 5, 6]) {
    const draft = setName(topUpToFloor(draftFromPriorities(allMuscles("normal"), days, 6, { newId }), LM, newId), "Plan");
    const summary = draftSummary(draft, LM);
    assert.ok(summary.days.every(d => d.peakSets <= DAY_PEAK_SETS), `${days} days: peak days ${summary.days.map(d => d.peakSets).join("/")}`);
    const meso = draftToMesocycle(draft, LM, NOW);
    for (let week = 1; week < meso.durationWeeks; week++) {
      meso.workouts.forEach((w, d) => {
        const ran = buildSession({ meso, workoutId: w.id, week, lookup: getExerciseById, weightUnit: "kg" }).exercises.reduce((a, e) => a + e.targetSets, 0);
        assert.ok(ran <= summary.days[d].peakSets, `${days} days, week ${week}, ${w.name}: runs ${ran}, shown up to ${summary.days[d].peakSets}`);
      });
    }
  }
});
