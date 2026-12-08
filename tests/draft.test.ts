import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { getTopExercisesForMuscle } from "../src/lib/exercises.ts";
import { SPLIT_TEMPLATES, type SplitTemplate } from "../src/lib/split-templates.ts";
import {
  addDay, addExercise, allMuscles, dayLabels, dayWeekdays, muscleVolumeRows, plannedProgression, topUpToFloor, setDayWeekday, describeSplit, draftSplit, draftFromPriorities, draftFromTemplate, draftSummary, draftToMesocycle,
  effectivePriorities, emptyDraft, fillEmptyDays, moveDay, moveExercise, removeDay, removeExercise, renameDay, resplit,
  setDuration, setExerciseSets, setName, setPriority, setTrainingDays, swapExercise, toggleDayMuscle, type MesocycleDraft,
} from "../src/lib/training/draft.ts";
import { generateDaySplit, generateSplit, newMesocycle, workoutsFromDays, workoutsFromSplitTemplate, type GeneratedDay } from "../src/lib/training/plan.ts";
import { ALL_MUSCLE_GROUPS } from "../src/lib/training/types.ts";
import type { Mesocycle, MuscleGroup, MusclePriority, Split } from "../src/lib/training/types.ts";
import { calculateAllVolumeProgressions } from "../src/lib/volume-calc.ts";
import { maxSetsPerExercise } from "../src/lib/training/engine/caps.ts";
import { VOLUME_DEFAULTS } from "../src/lib/volume-defaults.ts";
import { NOW } from "./fixtures.ts";

const LM = VOLUME_DEFAULTS.intermediate;

const priorities = (over: Partial<Record<MuscleGroup, MusclePriority>> = {}, base: MusclePriority = "normal") =>
  Object.fromEntries(ALL_MUSCLE_GROUPS.map(m => [m, over[m] ?? base])) as Record<MuscleGroup, MusclePriority>;

/** Drops what is random per run (ids, timestamps) so two creations can be compared. */
function shape(m: Mesocycle) {
  // volumeProgression is left out on purpose: since 2026-12-08 a draft's progression starts from the sets the
  // lifter planned (plannedProgression, tested on its own), where the legacy builders used the landmarks alone.
  return { ...m, volumeProgression: {}, id: "", createdAt: 0, workouts: m.workouts.map(w => ({ ...w, id: "" })) };
}

/** `shape` without planned sets: since 2026-12-08 a template's sets are trimmed so no muscle plans more than one
 * session holds (tested on its own below), where the wizard gave every exercise 3. */
function noSets(m: Mesocycle) {
  const s = shape(m);
  return { ...s, workouts: s.workouts.map(w => ({ ...w, exercises: w.exercises.map(e => ({ ...e, targetSets: 0 })) })) };
}

function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object") {
    Object.freeze(value);
    for (const v of Object.values(value)) deepFreeze(v);
  }
  return value;
}

// ── Today's code paths, copied from the components (characterization) ───────

/** meso-builder.tsx `determineSplitType`. */
function builderSplitType(totalDays: number): Split {
  if (totalDays <= 3) return "Full Body";
  if (totalDays === 4) return "Upper/Lower";
  return "PPL";
}

type BuilderDay = { name: string; muscles: MuscleGroup[]; exercises: { exerciseId: string; muscle: MuscleGroup }[] };

/** meso-builder.tsx `effectivePriorities` + `handleCreate`. */
function builderCreate(input: { mode: "smart" | "custom"; priorities: Record<MuscleGroup, MusclePriority>; trainingDays: number;
  days: BuilderDay[]; mesoName: string; duration: number }): Mesocycle {
  let effective: Record<MuscleGroup, MusclePriority>;
  if (input.mode === "custom") {
    effective = {} as Record<MuscleGroup, MusclePriority>;
    ALL_MUSCLE_GROUPS.forEach(m => { effective[m] = input.days.some(d => d.exercises.some(e => e.muscle === m)) ? "normal" : "none"; });
  } else {
    effective = { ...input.priorities };
    ALL_MUSCLE_GROUPS.forEach(m => {
      if (effective[m] === "none" && input.days.some(d => d.exercises.some(e => e.muscle === m))) effective[m] = "normal";
    });
  }
  // Since 2026-12-08 the split is named from the day names when they say it (4 "Full Body" days are Full Body,
  // not Upper/Lower by count); the count is the fallback.
  const named = input.days.length > 0 && input.days.every(d => d.name.toLowerCase().includes("full")) ? "Full Body" : null;
  const splitType: Split = input.mode === "custom" ? "Custom" : named ?? builderSplitType(input.trainingDays);
  const workouts = workoutsFromDays(input.days);
  const volProg = calculateAllVolumeProgressions(LM, input.duration, effective);
  return newMesocycle({ name: input.mesoName, split: splitType, durationWeeks: input.duration, workouts, volumeProgression: volProg, musclePriorities: effective });
}

/** meso-builder.tsx smart flow: `generateDaySplitOnly` then `fillExercisesWithAI`. */
function builderSmartDays(p: Record<MuscleGroup, MusclePriority>, trainingDays: number, favorites: string[] = []): GeneratedDay[] {
  const split = generateDaySplit(p, trainingDays);
  const filled = generateSplit(p, trainingDays, favorites);
  return split.map((day, idx) => (day.exercises.length > 0 || !filled[idx] ? day : { ...day, exercises: filled[idx].exercises }));
}

/** mesocycle-wizard.tsx `priorities` + `handleCreate`. */
function wizardCreate(template: SplitTemplate, mesoName: string, duration: number): Mesocycle {
  // Since 2026-12-08 a muscle the template has no exercise for is not trained (it had sets with nowhere to go).
  const covered = new Set(template.days.flatMap(d => d.exercises.map(e => e.muscle)));
  const p = ALL_MUSCLE_GROUPS.reduce((acc, m) => { acc[m] = covered.has(m) ? template.suggestedPriorities[m] ?? "normal" : "none"; return acc; }, {} as Record<MuscleGroup, MusclePriority>);
  return newMesocycle({ name: mesoName || template.name, split: template.name, durationWeeks: duration,
    workouts: workoutsFromSplitTemplate(template), volumeProgression: calculateAllVolumeProgressions(LM, duration, p), musclePriorities: p });
}

// ── Characterization: builder (auto) ─────────────────────────────────────────

for (const days of [2, 3, 4, 5, 6, 7]) {
  test(`characterization: the builder's smart path and the auto draft create the same ${days}-day mesocycle`, () => {
    const p = priorities({ Chest: "top", Back: "high", Calves: "maintenance", Abs: "none" });
    const favorites = ["db-incline-bench"];
    const today = builderCreate({ mode: "smart", priorities: p, trainingDays: days, days: builderSmartDays(p, days, favorites), mesoName: "Hypertrophy plan", duration: 5 });
    const draft = draftFromPriorities(p, days, 5, { favoriteExerciseIds: favorites });
    assert.deepEqual(shape(draftToMesocycle(draft, LM, NOW)), shape(today));

    // The day-split-then-fill flow gives the same result.
    const split = fillEmptyDays(draftFromPriorities(p, days, 5, { withExercises: false, favoriteExerciseIds: favorites }), favorites);
    assert.deepEqual(shape(draftToMesocycle(split, LM, NOW)), shape(today));
  });
}

test("characterization: builder smart edits (swap, remove, reorder, add a skipped muscle) match the reducers", () => {
  const p = priorities({ Abs: "none", Calves: "none" });
  const days = builderSmartDays(p, 4);
  // Builder handlers, applied the way the component applies them.
  const edited = days.map(d => ({ ...d, exercises: [...d.exercises] }));
  edited[0].exercises[0] = { ...edited[0].exercises[0], exerciseId: "db-flat-bench" };      // handleSmartSwap
  edited[1].exercises = edited[1].exercises.filter((_, i) => i !== 0);                       // handleSmartRemove
  [edited[2].exercises[0], edited[2].exercises[1]] = [edited[2].exercises[1], edited[2].exercises[0]]; // handleSmartMoveDown
  edited[3].exercises = [...edited[3].exercises, { exerciseId: "cable-crunch", muscle: "Abs" }]; // handleAddExerciseToDay
  edited[0] = { ...edited[0], name: "Heavy day" };                                           // inline rename
  const today = builderCreate({ mode: "smart", priorities: p, trainingDays: 4, days: edited, mesoName: "Spring", duration: 6 });

  let draft = setName(setDuration(draftFromPriorities(p, 4, 5), 6), "Spring");
  const [d0, d1, d2, d3] = draft.days;
  draft = swapExercise(draft, d0.id, d0.exercises[0].key, "db-flat-bench");
  draft = removeExercise(draft, d1.id, d1.exercises[0].key);
  draft = moveExercise(draft, d2.id, d2.exercises[0].key, 1);
  draft = addExercise(draft, d3.id, "cable-crunch", "Abs");
  draft = renameDay(draft, d0.id, "Heavy day");
  const made = draftToMesocycle(draft, LM, NOW);
  assert.deepEqual(shape(made), shape(today));
  assert.equal(made.musclePriorities?.Abs, "normal", "a skipped muscle with exercises is trained");
  assert.equal(made.musclePriorities?.Calves, "none");
});

// ── Characterization: builder (manual) ───────────────────────────────────────

test("characterization: the builder's custom path and the manual draft create the same mesocycle", () => {
  // initCustomDays + toggleCustomMuscle + handleCustomAddExercise + handleCustomSwap + updateCustomDayName
  const top = (m: MuscleGroup) => getTopExercisesForMuscle(m, 1)[0].id;
  const custom: BuilderDay[] = [
    { name: "Upper", muscles: ["Chest", "Back"], exercises: [{ exerciseId: top("Chest"), muscle: "Chest" }, { exerciseId: "lat-pulldown", muscle: "Back" }, { exerciseId: "db-incline-bench", muscle: "Chest" }] },
    { name: "Day 2", muscles: ["Quads"], exercises: [{ exerciseId: top("Quads"), muscle: "Quads" }] },
    { name: "Day 3", muscles: ["Biceps"], exercises: [{ exerciseId: top("Biceps"), muscle: "Biceps" }] },
  ];
  const today = builderCreate({ mode: "custom", priorities: priorities({}, "none"), trainingDays: 3, days: custom, mesoName: "Hypertrophy plan", duration: 5 });

  let draft = emptyDraft(3);
  const [a, b, c] = draft.days;
  draft = toggleDayMuscle(draft, a.id, "Chest");
  draft = toggleDayMuscle(draft, a.id, "Back");
  draft = toggleDayMuscle(draft, a.id, "Shoulders");
  draft = toggleDayMuscle(draft, a.id, "Shoulders"); // off again: its exercise goes too
  draft = swapExercise(draft, a.id, draft.days[0].exercises[1].key, "lat-pulldown");
  draft = addExercise(draft, a.id, "db-incline-bench", "Chest");
  draft = renameDay(draft, a.id, "Upper");
  draft = toggleDayMuscle(draft, b.id, "Quads");
  draft = toggleDayMuscle(draft, c.id, "Biceps");
  assert.deepEqual(shape(draftToMesocycle(draft, LM, NOW)), shape(today));
});

// ── Characterization: wizard (template) ──────────────────────────────────────

for (const template of SPLIT_TEMPLATES) {
  test(`characterization: the wizard and the template draft create the same mesocycle for "${template.name}"`, () => {
    for (const duration of [4, 5, 6, 7, 8]) {
      assert.deepEqual(noSets(draftToMesocycle(draftFromTemplate(template, { durationWeeks: duration }), LM, NOW)), noSets(wizardCreate(template, "", duration)));
    }
    const named = draftFromTemplate(template, { name: "Mine", durationWeeks: 6 });
    assert.deepEqual(noSets(draftToMesocycle(named, LM, NOW)), noSets(wizardCreate(template, "Mine", 6)));
    const blank = setName(draftFromTemplate(template), "");
    assert.equal(draftToMesocycle(blank, LM, NOW).name, template.name, "a blank template name falls back to the template's");
  });
}

test("every creation path yields the same mesocycle shape", () => {
  const auto = draftToMesocycle(draftFromPriorities(priorities(), 4), LM, NOW);
  const one = emptyDraft(1);
  const manual = draftToMesocycle(addExercise(one, one.days[0].id, "bb-flat-bench"), LM, NOW);
  const template = draftToMesocycle(draftFromTemplate(SPLIT_TEMPLATES[0]), LM, NOW);
  const keys = (m: Mesocycle) => Object.keys(m).sort();
  assert.deepEqual(keys(manual), keys(auto));
  assert.deepEqual(keys(template), keys(auto));
  for (const m of [auto, template]) assert.equal(m.createdAt, NOW);
});

test("draftToMesocycle refuses a draft with issues, in plain English", () => {
  assert.throws(() => draftToMesocycle(emptyDraft(2), LM, NOW), /Pick at least one muscle to train\./);
});

test("draftToMesocycle carries planned sets and a rep range override", () => {
  let draft = draftFromTemplate(SPLIT_TEMPLATES[0]);
  const day = draft.days[0];
  draft = setExerciseSets(draft, day.id, day.exercises[0].key, 5);
  draft = { ...draft, days: draft.days.map((d, i) => i !== 0 ? d : { ...d, exercises: d.exercises.map((e, j) => j !== 1 ? e : { ...e, repRange: { min: 10, max: 20 } }) }) };
  const meso = draftToMesocycle(draft, LM, NOW, { id: "meso-x", newWorkoutId: () => "w" });
  assert.equal(meso.id, "meso-x");
  assert.equal(meso.workouts[0].id, "w");
  assert.equal(meso.workouts[0].exercises[0].targetSets, Math.min(5, maxSetsPerExercise(day.exercises[0].muscle)));
  assert.deepEqual(meso.workouts[0].exercises[1].repRange, { min: 10, max: 20 });
  assert.equal(meso.workouts[0].exercises[1].targetReps, 15);
  assert.equal(meso.workouts[0].exercises[2].repRange, undefined);
});

// ── Reducers ─────────────────────────────────────────────────────────────────

function frozenAuto(): MesocycleDraft {
  return deepFreeze(draftFromPriorities(priorities({ Chest: "top" }), 4));
}

test("every reducer leaves its input untouched (frozen drafts do not throw)", () => {
  const draft = frozenAuto();
  const before = structuredClone(draft);
  const day = draft.days[0];
  const ex = day.exercises[0];
  const results = [
    addDay(draft), removeDay(draft, day.id), renameDay(draft, day.id, "X"), moveDay(draft, day.id, 2),
    addExercise(draft, day.id, "cable-crunch", "Abs"), removeExercise(draft, day.id, ex.key), swapExercise(draft, day.id, ex.key, "db-flat-bench"),
    moveExercise(draft, day.id, ex.key, 1), setExerciseSets(draft, day.id, ex.key, 4), setPriority(draft, "Abs", "top"),
    setDuration(draft, 7), setTrainingDays(draft, 5), setName(draft, "New"), toggleDayMuscle(draft, day.id, "Abs"),
    resplit(draft), fillEmptyDays(draft),
  ];
  assert.deepEqual(draft, before);
  for (const r of results.slice(0, 15)) assert.notEqual(r, draft, "a real change gives a new draft");
});

test("reducers with nothing to do return the same draft", () => {
  const draft = frozenAuto();
  const day = draft.days[0];
  assert.equal(renameDay(draft, "missing", "X"), draft);
  assert.equal(renameDay(draft, day.id, day.name), draft);
  assert.equal(moveDay(draft, day.id, 0), draft);
  assert.equal(removeExercise(draft, day.id, "missing"), draft);
  assert.equal(moveExercise(draft, day.id, day.exercises[0].key, 0), draft);
  assert.equal(setExerciseSets(draft, day.id, day.exercises[0].key, 3), draft);
  assert.equal(setPriority(draft, "Chest", "top"), draft);
  assert.equal(setDuration(draft, 5), draft);
  assert.equal(setTrainingDays(draft, 4), draft);
  assert.equal(fillEmptyDays(draft), draft, "no empty day to fill");
  assert.equal(addExercise(draft, day.id, "not-an-exercise"), draft, "an unknown exercise with no muscle is ignored");
});

test("days: add, remove, rename, move keep the count and order in step", () => {
  let draft = emptyDraft(2, { newId: (p) => `${p}-${Math.random()}` });
  draft = addDay(draft, "Arms");
  assert.equal(draft.days.length, 3);
  assert.equal(draft.trainingDays, 3);
  assert.equal(draft.days[2].name, "Arms");
  assert.equal(addDay(draft).days[3].name, "Day 4");
  const arms = draft.days[2].id;
  draft = moveDay(draft, arms, 0);
  assert.deepEqual(draft.days.map(d => d.name), ["Arms", "Day 1", "Day 2"]);
  assert.equal(moveDay(draft, arms, 99).days[2].id, arms, "moves clamp to the list");
  draft = removeDay(draft, arms);
  assert.deepEqual(draft.days.map(d => d.name), ["Day 1", "Day 2"]);
  assert.equal(draft.trainingDays, 2);
  const one = removeDay(draft, draft.days[0].id);
  assert.equal(removeDay(one, one.days[0].id), one, "the last day cannot be removed");
  let seven = emptyDraft(7);
  assert.equal(addDay(seven), seven, "seven days is the most");
  seven = renameDay(seven, seven.days[0].id, "");
  assert.equal(seven.days[0].name, "", "a name is kept as typed");
});

test("exercises: removing a day's last exercise leaves an empty day that the summary flags", () => {
  const one = emptyDraft(1);
  let draft = addExercise(one, one.days[0].id, "bb-flat-bench");
  const day = draft.days[0];
  assert.deepEqual(day.muscles, ["Chest"], "the exercise's muscle joins the day");
  draft = removeExercise(draft, day.id, day.exercises[0].key);
  assert.equal(draft.days[0].exercises.length, 0);
  assert.deepEqual(draft.days[0].muscles, ["Chest"], "the day's muscles stay");
  assert.ok(draft.days[0].edited);
  const codes = draftSummary(draft, LM).issues.map(i => i.code);
  assert.ok(codes.includes("empty-day"));
});

test("exercises: order stays 0..n-1 through moves and removals; swap keeps the key and sets", () => {
  let draft = draftFromTemplate(SPLIT_TEMPLATES[0]);
  const day = draft.days[0];
  const [first, , third] = day.exercises;
  draft = setExerciseSets(draft, day.id, first.key, 99);
  assert.equal(draft.days[0].exercises[0].sets, maxSetsPerExercise(first.muscle), "sets stop at the engine's per-exercise cap");
  draft = moveExercise(draft, day.id, first.key, 2);
  assert.equal(draft.days[0].exercises[2].key, first.key);
  draft = removeExercise(draft, day.id, third.key);
  assert.deepEqual(draft.days[0].exercises.map(e => e.order), draft.days[0].exercises.map((_, i) => i));
  draft = swapExercise(draft, day.id, first.key, "db-flat-bench");
  const swapped = draft.days[0].exercises.find(e => e.key === first.key)!;
  assert.equal(swapped.exerciseId, "db-flat-bench");
  assert.equal(swapped.sets, maxSetsPerExercise("Chest"));
  assert.equal(swapped.muscle, "Chest");
  assert.equal(swapExercise(draft, day.id, first.key, "cable-crunch", "Abs").days[0].exercises.find(e => e.key === first.key)!.muscle, "Abs");
});

test("setPriority and setDuration", () => {
  const draft = emptyDraft(2);
  assert.equal(setPriority(draft, "Chest", "top").musclePriorities.Chest, "top");
  assert.equal(setPriority(draft, "Chest", "top").days, draft.days, "priorities never re-split");
  assert.equal(setDuration(draft, 1).durationWeeks, 2);
  assert.equal(setDuration(draft, 20).durationWeeks, 9);
});

// ── setTrainingDays: the re-split rule ───────────────────────────────────────

test("setTrainingDays on an auto draft re-splits and keeps the lifter's edited days in place", () => {
  const p = priorities({ Chest: "top" });
  let draft = draftFromPriorities(p, 4);
  const edited = draft.days[1];
  draft = renameDay(draft, edited.id, "My day");
  const grown = setTrainingDays(draft, 5);
  assert.equal(grown.days.length, 5);
  assert.equal(grown.trainingDays, 5);
  assert.equal(grown.days[1], draft.days[1], "the edited day survives as it was");
  const fresh = generateSplit(p, 5);
  for (const i of [0, 2, 3, 4]) {
    assert.equal(grown.days[i].name, fresh[i].name);
    assert.deepEqual(grown.days[i].exercises.map(e => e.exerciseId), fresh[i].exercises.map(e => e.exerciseId));
    assert.equal(grown.days[i].edited, false);
  }
  const shrunk = setTrainingDays(grown, 1);
  assert.equal(shrunk.days.length, 1);
  assert.equal(shrunk.days[0].name, generateSplit(p, 1)[0].name, "edited days past the new count are dropped");
  assert.equal(setTrainingDays(draft, 99).days.length, 7, "clamped to seven");
});

test("setTrainingDays on manual and template drafts adds or drops days at the end", () => {
  let manual = emptyDraft(2);
  manual = addExercise(manual, manual.days[0].id, "bb-flat-bench");
  const grown = setTrainingDays(manual, 4);
  assert.deepEqual(grown.days.map(d => d.name), ["Day 1", "Day 2", "Day 3", "Day 4"]);
  assert.equal(grown.days[0], manual.days[0]);
  assert.equal(setTrainingDays(grown, 1).days[0], manual.days[0]);
  const template = draftFromTemplate(SPLIT_TEMPLATES[0]);
  const fewer = setTrainingDays(template, template.days.length - 1);
  assert.deepEqual(fewer.days, template.days.slice(0, -1));
  assert.equal(resplit(template), template, "templates are never re-split");
});

// ── draftSummary ─────────────────────────────────────────────────────────────

test("split label: describeSplit for auto, Custom for manual, the template's name for templates", () => {
  assert.equal(describeSplit([{ name: "Full Body A" }, { name: "Full Body B" }], 2), "Full body");
  assert.equal(describeSplit([{ name: "Upper A" }, { name: "Lower A" }], 2), "Upper, lower");
  assert.equal(describeSplit([{ name: "Upper" }, { name: "Push" }, { name: "Lower" }], 3), "Hybrid");
  assert.equal(describeSplit([{ name: "Push" }, { name: "Pull" }, { name: "Legs" }], 3), "Push, pull, legs");
  assert.equal(describeSplit([{ name: "Arms" }], 1), "Custom");
  assert.equal(describeSplit([], 4), "Upper/Lower");
  assert.equal(describeSplit([], 6), "PPL");
  const auto = draftFromPriorities(priorities(), 3);
  assert.equal(draftSummary(auto, LM).splitLabel, draftSplit(auto)); // Review and the saved plan agree
  assert.equal(draftSummary(emptyDraft(3), LM).splitLabel, "Custom");
  assert.equal(draftSummary(draftFromTemplate(SPLIT_TEMPLATES[1]), LM).splitLabel, SPLIT_TEMPLATES[1].name);
});

test("total workouts is days times weeks", () => {
  for (const [days, weeks] of [[3, 4], [5, 6], [7, 9]] as const) {
    const s = draftSummary(setDuration(draftFromPriorities(priorities(), days), weeks), LM);
    assert.equal(s.totalWorkouts, days * weeks);
    assert.equal(s.daysPerWeek, days);
  }
});

test("volume preview follows volume-calc for the effective priorities", () => {
  const draft = draftFromPriorities(priorities({ Chest: "top", Calves: "maintenance", Abs: "none" }), 4, 6);
  const s = draftSummary(draft, LM);
  const expected = plannedProgression(draft, LM);
  for (const row of s.volume) assert.deepEqual(row.weeklySets, expected[row.muscle]);
  const chest = s.volume.find(v => v.muscle === "Chest")!;
  assert.equal(chest.peakSets, Math.max(...expected.Chest.slice(0, -1)));
  assert.equal(chest.line, `${chest.startSets} to ${chest.peakSets} sets, deload ${chest.deloadSets}`);
  assert.ok(chest.peakZone);
  assert.equal(chest.daysPerWeek, draft.days.filter(d => d.exercises.some(e => e.muscle === "Chest")).length);
  assert.match(s.volume.find(v => v.muscle === "Calves")!.line, /^Holds at \d+ sets?, deload \d+$/);
  assert.equal(s.volume.find(v => v.muscle === "Abs")!.line, "Not trained");
  assert.deepEqual(draftSummary(draft).volume, [], "no landmarks, no volume preview");
});

test("day preview flags a long workout", () => {
  let draft = emptyDraft(1);
  const id = draft.days[0].id;
  for (const m of ["Chest", "Back", "Quads", "Hamstrings", "Shoulders", "Biceps", "Triceps"] as MuscleGroup[]) {
    draft = addExercise(draft, id, getTopExercisesForMuscle(m, 1)[0].id, m);
  }
  for (const ex of draft.days[0].exercises) draft = setExerciseSets(draft, id, ex.key, 4);
  const day = draftSummary(draft, LM).days[0];
  assert.equal(day.sets, 28);
  assert.equal(day.long, true);
});

test("validation messages", () => {
  const messages = (d: MesocycleDraft) => draftSummary(d, LM).issues.map(i => i.message);
  const fresh = emptyDraft(2);
  assert.deepEqual(messages(fresh), [
    "Pick at least one muscle to train.",
    "Add at least one exercise to Day 1.",
    "Add at least one exercise to Day 2.",
  ]);
  assert.equal(draftSummary(fresh, LM).canCreate, false);

  const priorityOnly = setPriority(fresh, "Chest", "top");
  assert.ok(!messages(priorityOnly).includes("Pick at least one muscle to train."), "a priority counts as a trained muscle");

  let named = setName(addExercise(fresh, fresh.days[0].id, "bb-flat-bench"), "  ");
  named = renameDay(named, named.days[1].id, "");
  assert.deepEqual(messages(named), [
    "Give your plan a name.",
    "Add at least one exercise to Thursday.",
  ]);
  assert.equal(draftSummary(named, LM).issues[1].dayId, named.days[1].id);

  assert.deepEqual(messages({ ...fresh, days: [] }).slice(0, 1), ["Add at least one training day."]);
  assert.equal(draftSummary(draftFromPriorities(priorities(), 4), LM).canCreate, true);
  for (const t of SPLIT_TEMPLATES) assert.equal(draftSummary(draftFromTemplate(t), LM).canCreate, true, t.name);
});

test("effective priorities: a skipped muscle with exercises is trained, others keep their priority", () => {
  let draft = emptyDraft(1);
  draft = addExercise(draft, draft.days[0].id, "bb-flat-bench");
  const eff = effectivePriorities(setPriority(draft, "Back", "top"));
  assert.equal(eff.Chest, "normal");
  assert.equal(eff.Back, "top");
  assert.equal(eff.Quads, "none");
  assert.deepEqual(allMuscles("none").Chest, "none");
});

// ── Plain-English copy ───────────────────────────────────────────────────────

test("copy is plain English: no jargon and no em dashes", () => {
  const jargon = /\b(RIR|MEV|MAV|MRV|MV)\b|—/;
  const drafts = [
    emptyDraft(3), setName(emptyDraft(1), ""), ((d) => renameDay(d, d.days[0].id, ""))(emptyDraft(2)),
    draftFromPriorities(priorities({ Chest: "top", Calves: "maintenance", Abs: "none" }), 5),
    ...SPLIT_TEMPLATES.map(t => draftFromTemplate(t)),
  ];
  for (const d of drafts) {
    const s = draftSummary(d, LM);
    const text = [s.splitLabel, ...s.issues.map(i => i.message), ...s.volume.flatMap(v => [v.line, v.peakZone ?? ""]), ...s.days.map(x => x.name)];
    for (const line of text) assert.doesNotMatch(line, jargon, line);
  }
  const source = readFileSync(new URL("../src/lib/training/draft.ts", import.meta.url), "utf8");
  assert.doesNotMatch(source, jargon, "draft.ts has no jargon or em dashes, even in comments");
});

test("builder days default to a spread-out week and keep a picked weekday", () => {
  assert.deepEqual(dayWeekdays([{}, {}, {}]), [0, 2, 4]);
  assert.deepEqual(dayWeekdays([{}, {}, {}, {}]), [0, 1, 3, 4]);
  assert.deepEqual(dayWeekdays([{ weekday: 2 }, {}]), [2, 0]);
  // Never two days on one weekday, whatever was picked.
  const seven = dayWeekdays([{ weekday: 6 }, {}, {}, {}, {}, {}, {}]);
  assert.equal(new Set(seven).size, 7);
});

test("moving a day to a taken weekday trades places, sorts Monday first, and reaches the plan", () => {
  let draft = draftFromTemplate(SPLIT_TEMPLATES.find((t) => t.days.length === 3)!);
  const [a, b, c] = draft.days.map((d) => d.id);
  assert.deepEqual(dayWeekdays(draft.days), [0, 2, 4]);
  draft = setDayWeekday(draft, c, 0); // Friday's day onto Monday: Monday's day takes Friday
  assert.deepEqual(draft.days.map((d) => d.id), [c, b, a]);
  assert.deepEqual(dayWeekdays(draft.days), [0, 2, 4]);
  draft = setDayWeekday(draft, b, 3);
  const plan = draftToMesocycle(draft, LM, NOW);
  assert.deepEqual(plan.workouts.map((w) => w.dayOfWeek), [0, 3, 4]);
  assert.equal(setDayWeekday(draft, b, 9), draft);
});

test("a blank day name falls back to its weekday and still creates", () => {
  let d = emptyDraft(2);
  d = addExercise(d, d.days[0].id, "bb-flat-bench");
  d = addExercise(d, d.days[1].id, getTopExercisesForMuscle("Quads", 1)[0].id);
  d = renameDay(d, d.days[1].id, "  ");
  d = setName(d, "Test plan");
  assert.deepEqual(dayLabels(d.days), ["Day 1", "Thursday"]);
  assert.equal(draftSummary(d, LM).canCreate, true);
  const m = draftToMesocycle(d, LM, NOW);
  assert.equal(m.workouts[1].name, "Thursday");
});

test("muscleVolumeRows shows what the plan programs and flags trained muscles with no exercises", () => {
  let d = setPriority(emptyDraft(2), "Chest", "high");
  d = setPriority(d, "Back", "normal");
  d = addExercise(d, d.days[0].id, "bb-flat-bench");
  const rows = muscleVolumeRows(draftSummary(d, LM).volume);
  assert.equal(rows[0].muscle, "Back");
  assert.equal(rows[0].status, "missing");
  assert.equal(rows[0].days, 0);
  const chest = rows.find(r => r.muscle === "Chest")!;
  assert.equal(chest.days, 1);
  assert.ok(chest.peakSets >= chest.startSets && chest.startSets > 0);
  assert.notEqual(chest.status, "missing");
  assert.ok(!rows.some(r => r.muscle === "Quads"), "skipped muscles are left out");
});

test("plannedProgression starts at the planned sets, ramps toward the landmark peak, and stays within the caps", () => {
  let d = setPriority(emptyDraft(2), "Chest", "top");
  d = addExercise(d, d.days[0].id, "bb-flat-bench");
  d = addExercise(d, d.days[1].id, "bb-flat-bench");
  const chest = plannedProgression(d, LM).Chest;
  const training = chest.slice(0, -1);
  assert.equal(training[0], 6, "week 1 is 3 + 3 planned sets");
  assert.ok(training.every((v, i) => i === 0 || v >= training[i - 1]), "never goes down before the deload");
  assert.ok(Math.max(...training) <= 8, "two 4-set exercises hold at most 8 sets");
  assert.ok(chest[chest.length - 1] < training[0], "deload is lighter");

  const landmarkOnly = plannedProgression(setPriority(emptyDraft(2), "Back", "normal"), LM).Back;
  assert.deepEqual(landmarkOnly, calculateAllVolumeProgressions(LM, 5, effectivePriorities(setPriority(emptyDraft(2), "Back", "normal"))).Back,
    "a muscle with no exercises keeps the landmark progression");
});

test("the set stepper stops at the engine's per-exercise cap", () => {
  const empty = emptyDraft(1);
  const base = addExercise(empty, empty.days[0].id, "bb-flat-bench");
  const day = base.days[0];
  const up = setExerciseSets(base, day.id, day.exercises[0].key, 9);
  assert.equal(up.days[0].exercises[0].sets, 4, "Chest exercises stop at 4");
});

test("Ember tops its plans up so every trained muscle can grow, without long days", () => {
  for (const days of [3, 4, 5, 6]) {
    const draft = topUpToFloor(draftFromPriorities(priorities(), days, 5, { newId: (p) => `${p}-${Math.random()}` }), LM);
    const summary = draftSummary(draft, LM);
    const rows = muscleVolumeRows(summary.volume);
    assert.ok(rows.every(r => r.status !== "capped" && r.status !== "missing"), `${days} days: every muscle can reach its minimum`);
    assert.ok(rows.every(r => r.peakSets >= LM[r.muscle].mev), `${days} days: peaks reach minimum effective volume`);
    assert.ok(summary.days.every(d => d.sets <= 22), `${days} days: no day past 22 sets`);
    assert.ok(draft.days.every(d => !d.edited), "Ember's top-up does not count as the lifter's edit");
  }
});

test("no template day plans more sets for a muscle than one session holds", () => {
  for (const t of SPLIT_TEMPLATES) {
    for (const day of draftFromTemplate(t).days) {
      const byMuscle = new Map<string, number>();
      for (const e of day.exercises) byMuscle.set(e.muscle, (byMuscle.get(e.muscle) ?? 0) + e.sets);
      for (const [m, n] of byMuscle) assert.ok(n <= 10, `${t.name}, ${day.name}: ${m} plans ${n}`);
      assert.ok(day.exercises.every(e => e.sets >= 1 && e.sets <= maxSetsPerExercise(e.muscle)));
    }
  }
});

test("Ember ramps grow muscles evenly when a long day is held to 30 sets", () => {
  for (const days of [3, 4, 5, 6]) {
    const draft = topUpToFloor(draftFromPriorities(allMuscles("normal"), days, 6, { newId: (p) => `${p}-${Math.random()}` }), LM);
    const prog = plannedProgression(draft, LM);
    const growth = Object.values(prog).filter((w) => w[0] > 0).map((w) => Math.max(...w.slice(0, -1)) - w[0]);
    assert.ok(Math.max(...growth) - Math.min(...growth) <= 4, `${days} days: growth ${growth.join(",")}`);
  }
});
