// The one over-limit rule (#82, spec #81): when a change would put a muscle over its Limit the lifter is asked
// "Recovering well?" instead of being refused. Yes keeps the change and marks good recovery for that muscle and week on
// the plan; No trims the extra sets back to the Limit with a one-line note. The plan editor, the review card and the AI
// connector all use it (ADR 0002).
import assert from "node:assert/strict";
import test from "node:test";
import { prepareChange } from "../src/lib/agents/domain.ts";
import { decideOnCard } from "../src/lib/review/card-logic.ts";
import { checkOverLimit, checkRampOverLimit, goodRecoveryWeeks, recoveredWell, RECOVERING_WELL } from "../src/lib/training/over-limit.ts";
import { getExerciseById } from "../src/lib/exercises.ts";
import { workoutsForWeek } from "../src/lib/training/weeks.ts";
import type { MuscleGroup, VolumeLandmarks } from "../src/lib/training/types.ts";
import { VOLUME_DEFAULTS } from "../src/lib/volume-defaults.ts";
import { trainingStateOf } from "../src/lib/cloud-rows.ts";
import { mergeTrainingState, trainingStateFromCloud } from "../src/lib/sync.ts";
import { applyPatch, completeThroughWeek, fixtureSnapshot, NOW, weekEdit } from "./fixtures.ts";

const tightChest = () => {
  const state = fixtureSnapshot();
  state.profile!.volumeLandmarks.Chest = { mv: 1, mev: 2, mav: 4, mrv: 6 };
  return state;
};
const limits = (chest: VolumeLandmarks) => ({ ...structuredClone(VOLUME_DEFAULTS.intermediate), Chest: chest }) as Record<MuscleGroup, VolumeLandmarks>;
const sets = (state: ReturnType<typeof fixtureSnapshot>, week: number) => workoutsForWeek(state.mesocycles[0], week)[0].exercises[0].targetSets;

test("the rule names each muscle over its Limit, by how much, and a trimmed week that fits", () => {
  const week = [{ id: "workout-a", exercises: [{ exerciseId: "bb-flat-bench", targetSets: 8, targetReps: 10 }, { exerciseId: "db-incline-bench", targetSets: 3, targetReps: 10 }] }];
  const check = checkOverLimit(week, limits({ mv: 1, mev: 2, mav: 6, mrv: 9 }), getExerciseById);
  assert.ok(check);
  assert.deepEqual(check.over.map(o => [o.muscle, o.sets, o.limit, o.over]), [["Chest", 11, 9, 2]]);
  const trimmed = check.trimmed[0].exercises.map(e => e.targetSets);
  assert.equal(trimmed[0] + trimmed[1], 9, "two chest sets come off");
  assert.match(check.note, /Chest/); assert.match(check.note, /9/);
  assert.equal(check.note.split("\n").length, 1, "one line");
  assert.equal(checkOverLimit(check.trimmed, limits({ mv: 1, mev: 2, mav: 6, mrv: 9 }), getExerciseById), null, "the trimmed week is within the Limit");
});

test("the rule trims the sets that were added before the ones that were already there", () => {
  const before = [{ id: "w", exercises: [{ exerciseId: "bb-flat-bench", targetSets: 5, targetReps: 10 }, { exerciseId: "db-incline-bench", targetSets: 3, targetReps: 10 }] }];
  const after = [{ id: "w", exercises: [{ exerciseId: "bb-flat-bench", targetSets: 5, targetReps: 10 }, { exerciseId: "db-incline-bench", targetSets: 6, targetReps: 10 }] }];
  const check = checkOverLimit(after, limits({ mv: 1, mev: 2, mav: 6, mrv: 9 }), getExerciseById, { before });
  assert.deepEqual(check?.trimmed[0].exercises.map(e => e.targetSets), [5, 4]);
});

test("the plan editor's ramp is trimmed at its peak to the Limit", () => {
  assert.equal(checkRampOverLimit([8, 10, 12, 4], 12), null);
  const check = checkRampOverLimit([8, 11, 14, 4], 12);
  assert.ok(check);
  assert.deepEqual([check.over, check.trimmed[check.trimmed.length - 2], check.trimmed[0], check.trimmed.at(-1)], [2, 12, 8, 4]);
  assert.match(check.note, /12/);
});

test("the plan editor asks on every step up that leaves the peak over the Limit, not only the step that crosses it", () => {
  // Matches checkOverLimit: what is asked is whether the change leaves a muscle over, not whether it crossed the line.
  assert.ok(checkRampOverLimit([8, 11, 13, 4], 12, [8, 10, 12, 4]), "crossing the Limit asks");
  assert.ok(checkRampOverLimit([8, 12, 15, 4], 12, [8, 11, 14, 4]), "already over and going higher asks again");
  assert.ok(checkRampOverLimit([9, 12, 14, 4], 12, [8, 11, 14, 4]), "more sets in week 1 while the peak stays over asks");
  assert.equal(checkRampOverLimit([8, 11, 13, 4], 12, [8, 11, 14, 4]), null, "a step down never asks, even while still over");
  assert.equal(checkRampOverLimit([8, 10, 12, 4], 12, [8, 9, 11, 4]), null, "a step up within the Limit never asks");
});

test("an over-limit week edit asks Recovering well? instead of refusing, with the trimmed alternative", () => {
  const state = tightChest();
  const edit = weekEdit(state); edit.workouts[0].exercises[0].targetSets = 7;
  const preview = prepareChange(state, edit, NOW);
  assert.equal(preview.recoveringWell?.question, RECOVERING_WELL);
  assert.deepEqual(preview.recoveringWell?.over.map(o => [o.muscle, o.sets, o.limit]), [["Chest", 7, 6]]);
  // Yes, as proposed: the change goes through and marks good recovery for Chest in week 1.
  const yes = applyPatch(state, preview.patch);
  assert.equal(sets(yes, 1), 7);
  assert.deepEqual(goodRecoveryWeeks(yes.mesocycles[0]), [{ muscle: "Chest", week: 1 }]);
  assert.equal(recoveredWell(yes.mesocycles[0], "Chest", 1), true);
  assert.equal(recoveredWell(yes.mesocycles[0], "Chest", 2), false);
  // No: trimmed to the Limit, no mark, and the note says what was trimmed.
  const no = applyPatch(state, preview.recoveringWell!.trimmed.patch);
  assert.equal(sets(no, 1), 6);
  assert.deepEqual(goodRecoveryWeeks(no.mesocycles[0]), []);
  assert.ok(preview.recoveringWell!.trimmed.warnings.includes(preview.recoveringWell!.note));
  assert.doesNotMatch(JSON.stringify(preview.recoveringWell), /MRV|MAV/);
});

test("an answer decides the change directly, and a change within the Limit never asks", () => {
  const state = tightChest();
  const edit = weekEdit(state); edit.workouts[0].exercises[0].targetSets = 7;
  const yes = prepareChange(state, edit, NOW, undefined, { recoveringWell: true });
  assert.equal(yes.recoveringWell, undefined);
  assert.match(yes.warnings.join(" "), /Chest is above its Limit: 7 weighted sets \(Limit 6\)/);
  assert.deepEqual(goodRecoveryWeeks(applyPatch(state, yes.patch).mesocycles[0]), [{ muscle: "Chest", week: 1 }]);
  const no = prepareChange(state, edit, NOW, undefined, { recoveringWell: false });
  assert.equal(sets(applyPatch(state, no.patch), 1), 6);
  edit.workouts[0].exercises[0].targetSets = 5;
  assert.equal(prepareChange(state, edit, NOW).recoveringWell, undefined);
  assert.equal(prepareChange(state, edit, NOW, undefined, { recoveringWell: false }).patch.mesocycles?.[0].goodRecoveryWeeks, undefined);
});

test("applying a review suggestion over a Limit asks the same question on the card", () => {
  const state = tightChest();
  completeThroughWeek(state, 1);
  const review = { id: "3f0c8d2e-5b7a-4c1e-9a6d-2b4f8e1c7a90", mesocycleId: "meso-a", week: 1, decisions: {},
    proposals: [{ type: "set_sets" as const, workoutId: "workout-a", exerciseId: "bb-flat-bench", targetSets: 8, title: "More bench", rationale: "Chest recovered early." }] };
  const app = { profile: state.profile, mesocycles: state.mesocycles, ...state.preferences };
  const asked = decideOnCard(app, review, 0, "apply", NOW);
  assert.equal(asked.question?.question, RECOVERING_WELL);
  assert.equal(asked.fields, undefined, "nothing changes until the lifter answers");
  const yes = decideOnCard(app, review, 0, "apply", NOW, true);
  assert.equal(yes.question, undefined);
  assert.equal(yes.fields?.weekWorkouts?.["2"][0].exercises[0].targetSets, 8);
  assert.deepEqual(yes.fields?.goodRecoveryWeeks, [{ muscle: "Chest", week: 2 }]);
  assert.deepEqual(yes.decisions, { "0": "applied" });
  const no = decideOnCard(app, review, 0, "apply", NOW, false);
  assert.equal(no.fields?.weekWorkouts?.["2"][0].exercises[0].targetSets, 6);
  assert.match(no.note ?? "", /Chest/);
  assert.deepEqual(no.decisions, { "0": "applied" });
});

test("good-recovery marks sync with the plan's training state and merge across devices", () => {
  const meso = { ...fixtureSnapshot().mesocycles[0], goodRecoveryWeeks: [{ muscle: "Chest" as const, week: 1 }] };
  assert.deepEqual(trainingStateFromCloud(JSON.parse(JSON.stringify(trainingStateOf(meso)))).goodRecoveryWeeks, [{ muscle: "Chest", week: 1 }]);
  const other = { ...meso, goodRecoveryWeeks: [{ muscle: "Back" as const, week: 2 }] };
  const merged = mergeTrainingState(meso, other, 4);
  assert.deepEqual(merged.state.goodRecoveryWeeks, [{ muscle: "Chest", week: 1 }, { muscle: "Back", week: 2 }]);
  assert.equal(merged.added, true);
});
