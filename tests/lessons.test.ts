import assert from "node:assert/strict";
import test from "node:test";
import { progressFor } from "../src/lib/progress/engine.ts";
import { CURRICULUM, nextLesson } from "../src/lib/progress/curriculum.ts";
import { EMPTY_PROGRESS_SEEN, type ProgressSeen } from "../src/lib/progress/seen.ts";
import type { Snapshot } from "../src/lib/agents/types.ts";
import type { Workout } from "../src/lib/training/types.ts";
import { workoutsForWeek } from "../src/lib/training/weeks.ts";
import { completeSlot, fixtureSnapshot, NOW } from "./fixtures.ts";

/** Start block week `week`, slot `slot` as the active Workout. */
function start(state: Snapshot, week = 1, slot = 0, edit?: (w: Workout) => void): Snapshot {
  const w = structuredClone(workoutsForWeek(state.mesocycles[0], week)[slot]);
  w.targetWeek = week; w.mesocycleId = state.mesocycles[0].id; w.startedAt = NOW - 60_000;
  edit?.(w);
  state.preferences.activeWorkout = w;
  return state;
}

test("a lifter who has not started training has no lessons due", () => {
  assert.deepEqual(progressFor(fixtureSnapshot(), NOW).lessonsDue, []);
});

test("starting the first Session (after its Check-in) makes soreness and recovery due", () => {
  assert.ok(progressFor(start(fixtureSnapshot(), 2), NOW).lessonsDue.includes("soreness"));
});

test("a lift new to the lifter makes picking a weight due; a familiar one does not", () => {
  const due = (first: boolean) => progressFor(start(fixtureSnapshot(), 2, 0, w => { w.exercises[0].firstExposure = first || undefined; }), NOW).lessonsDue;
  assert.ok(due(true).includes("picking-weight"));
  assert.ok(!due(false).includes("picking-weight"));
});

test("a joint pain hold makes the pain pause due, ahead of every other Lesson", () => {
  const due = progressFor(start(fixtureSnapshot(), 2, 0, w => { w.exercises[0].painHold = true; w.exercises[0].firstExposure = true; }), NOW).lessonsDue;
  assert.equal(due[0], "pain-pause");
});

test("week 1 makes the stimulus check due; later weeks do not", () => {
  assert.ok(progressFor(start(fixtureSnapshot(), 1), NOW).lessonsDue.includes("stimulus"));
  assert.ok(!progressFor(start(fixtureSnapshot(), 2), NOW).lessonsDue.includes("stimulus"));
});

test("reps left is due once an exercise has all its sets logged (the question shows)", () => {
  const logged = (n: number) => (w: Workout) => {
    w.exercises[0].targetSets = 2;
    w.exercises[0].sets = Array.from({ length: 2 }, (_, i) => ({ weight: 60, reps: 10, completed: i < n }));
  };
  assert.ok(!progressFor(start(fixtureSnapshot(), 2, 0, logged(1)), NOW).lessonsDue.includes("reps-left"));
  assert.ok(progressFor(start(fixtureSnapshot(), 2, 0, logged(2)), NOW).lessonsDue.includes("reps-left"));
});

/** A lifter with `n` finished Sessions (block weeks 1 and up, both slots). */
function trained(n: number): Snapshot {
  const state = fixtureSnapshot();
  state.mesocycles[0].durationWeeks = 8;
  for (let i = 0; i < n; i++) completeSlot(state, Math.floor(i / 2) + 1, i % 2);
  return state;
}

const downSet = (w: Workout) => { w.exercises[0].sets = [
  { weight: 60, reps: 10, completed: false, target: { weight: 60, reps: 10 } },
  { weight: 0, reps: 0, completed: false, target: { weight: 55, reps: 10, downSet: true } },
]; };

test("down sets wait for the lifter's first finished Session (training age), then come due", () => {
  assert.ok(!progressFor(start(trained(0), 2, 0, downSet), NOW).lessonsDue.includes("down-sets"));
  assert.ok(progressFor(start(trained(1), 2, 1, downSet), NOW).lessonsDue.includes("down-sets"));
});

test("progressive overload is due the first time a target beats what was logged last time", () => {
  const target = (weight: number, reps: number) => (w: Workout) => {
    w.exercises[0].sets = [{ weight: 0, reps: 0, completed: false, target: { weight, reps } }];
  };
  const due = (weight: number, reps: number) => progressFor(start(trained(2), 2, 0, target(weight, reps)), NOW).lessonsDue;
  assert.ok(!due(60, 10).includes("overload"), "same as last time");
  assert.ok(due(62.5, 10).includes("overload"), "more weight");
  assert.ok(due(60, 11).includes("overload"), "more reps at the same weight");
});

/** A Weekly set decision that set Chest to `sets` for block week 3. */
function decided(state: Snapshot, sets: number): Snapshot {
  const meso = state.mesocycles[0];
  meso.adaptiveSets = { Chest: [8, 10, sets] };
  meso.decidedWeeks = [3];
  return state;
}

test("each volume landmark is due on the first Weekly set decision that cites it, once training age allows", () => {
  const due = (sessions: number, sets: number) => progressFor(decided(trained(sessions), sets), NOW).lessonsDue;
  assert.deepEqual(due(4, 20).filter(id => ["keep", "grow", "sweet-spot", "limit"].includes(id)), ["limit"]);
  assert.deepEqual(due(4, 16).filter(id => ["keep", "grow", "sweet-spot", "limit"].includes(id)), ["sweet-spot"]);
  assert.deepEqual(due(4, 8).filter(id => ["keep", "grow", "sweet-spot", "limit"].includes(id)), ["grow"]);
  assert.deepEqual(due(4, 4).filter(id => ["keep", "grow", "sweet-spot", "limit"].includes(id)), ["keep"]);
  assert.ok(!due(2, 20).includes("limit"), "too early in training age");
});

test("sets between Grow and the Sweet spot cite no landmark", () => {
  const due = progressFor(decided(trained(4), 12), NOW).lessonsDue;
  assert.deepEqual(due.filter(id => ["keep", "grow", "sweet-spot", "limit"].includes(id)), []);
});

test("the Deload is due the week before it, once training age allows", () => {
  // Four-week block: week 4 is the Deload, so week 3 is the week before.
  const before = start(trained(4), 3);
  before.mesocycles[0].durationWeeks = 4;
  assert.ok(progressFor(before, NOW).lessonsDue.includes("deload"));
  const early = start(trained(4), 2);
  early.mesocycles[0].durationWeeks = 4;
  assert.ok(!progressFor(early, NOW).lessonsDue.includes("deload"));
});

test("planning the next Mesocycle is due once a Mesocycle is finished", () => {
  const state = fixtureSnapshot();
  assert.ok(!progressFor(state, NOW).lessonsDue.includes("mesocycle-planning"));
  for (let w = 1; w <= 4; w++) { completeSlot(state, w, 0); completeSlot(state, w, 1); }
  assert.ok(progressFor(state, NOW).lessonsDue.includes("mesocycle-planning"));
});

const seen = (lessons: string[], on = true): ProgressSeen => ({ ...structuredClone(EMPTY_PROGRESS_SEEN), lessons, tips: { on, at: 1 } });

test("the bubble shows the first due Lesson the lifter has not seen", () => {
  assert.equal(nextLesson(["soreness", "stimulus"], seen([])), "soreness");
  assert.equal(nextLesson(["soreness", "stimulus"], seen(["soreness"])), "stimulus");
  assert.equal(nextLesson(["soreness"], seen(["soreness"])), null);
});

test("at most one Lesson per Session, and none with trainer tips off", () => {
  assert.equal(nextLesson(["soreness", "stimulus"], seen([]), "pain-pause"), null);
  assert.equal(nextLesson(["soreness"], seen([], false)), null);
});

test("every bubble is one or two short lines in app words, never MEV, MRV or RIR", () => {
  for (const c of CURRICULUM) {
    assert.ok(c.bubble.length <= 120, `${c.id} bubble is too long`);
    for (const text of [c.bubble, c.title, ...c.guide]) assert.doesNotMatch(text, /\b(MEV|MRV|MAV|RIR|MV)\b|\u2014/, c.id);
  }
});
