import assert from "node:assert/strict";
import test from "node:test";
import { calendarWeek, effortInWords, perfectWeeksLine, plural, startTarget, weekProgress, weekState } from "../src/lib/home-summary.ts";
import { liftTrend } from "../src/lib/progress-summary.ts";
import { visibleProposals, weeklyVerdict } from "../src/lib/review/card-logic.ts";
import { completeSlot, completeThroughWeek, fixtureSnapshot, NOW } from "./fixtures.ts";

test("plural never says 1 sets", () => {
  assert.equal(plural(1, "set"), "1 set");
  assert.equal(plural(0, "set"), "0 sets");
  assert.equal(plural(3, "rep"), "3 reps");
});

test("week state: the current week is the first week with an open slot, everywhere", () => {
  const state = fixtureSnapshot();
  const meso = state.mesocycles[0];
  assert.equal(weekState(meso, NOW).currentWeek, 1);
  completeThroughWeek(state, 2);
  const s = weekState(meso, NOW);
  assert.equal(s.currentWeek, 3, "week 2 finished means week 3 is current");
  assert.equal(s.status, "rest", "finished this calendar week, nothing of week 3 logged yet");
  assert.equal(s.finishedWeek, 2);
  assert.equal(s.weeksToGo, 2);
  // A week later the rest state ends and the hero offers week 3.
  assert.equal(weekState(meso, NOW + 8 * 86_400_000).status, "next");
  completeSlot(state, 3);
  assert.equal(weekState(meso, NOW).status, "next");
  completeThroughWeek(state, 4);
  assert.equal(weekState(meso, NOW).status, "blockComplete");
});

test("calendar week runs Monday to Sunday", () => {
  const { start, end } = calendarWeek(NOW);
  assert.equal(new Date(start).getDay(), 1);
  assert.equal(new Date(end).getDay(), 0);
  assert.ok(start <= NOW && NOW <= end);
});

test("effort targets read as plain words and match the RIR schedule", () => {
  assert.equal(effortInWords(1, 4), "Stop each set about 3 reps short of failure");
  assert.equal(effortInWords(2, 4), "Stop each set about 1 rep short of failure");
  assert.equal(effortInWords(3, 4), "Push every set close to failure");
  assert.match(effortInWords(4, 4), /Deload/);
});

test("week progress counts planned and logged sets for the same week", () => {
  const state = fixtureSnapshot(); completeSlot(state, 1);
  const p = weekProgress(state.mesocycles[0], 1);
  assert.deepEqual(p, { plannedSets: 8, doneSets: 1, plannedWorkouts: 2, doneWorkouts: 1 });
});

test("a pending deload hides add-set suggestions and sets the verdict", () => {
  const state = fixtureSnapshot(); completeThroughWeek(state, 2);
  const meso = { ...state.mesocycles[0], durationWeeks: 6 };
  const add = { type: "set_sets" as const, workoutId: "workout-a", exerciseId: "bb-flat-bench", targetSets: 5, title: "Add a set", rationale: "r" };
  const cut = { ...add, targetSets: 3, title: "Cut a set" };
  const deload = { type: "deload_now" as const, title: "Deload", rationale: "r" };
  const shown = visibleProposals(meso, 2, [add, deload, cut]);
  assert.deepEqual(shown.map(s => s.proposal.title), ["Deload", "Cut a set"], "add-set never sits next to a deload");
  const verdict = weeklyVerdict([{ done: 10, target: 10 }], shown);
  assert.equal(verdict.tone, "warn");
  assert.match(verdict.sentence, /deload/);
  // Once the deload is dismissed, the add-set suggestion is offered again and the verdict follows the numbers.
  const dismissed = visibleProposals(meso, 2, [add, deload, cut], { 1: "dismissed" });
  assert.ok(dismissed.some(s => s.proposal.title === "Add a set"));
  assert.equal(weeklyVerdict([{ done: 10, target: 10 }], dismissed, { 1: "dismissed" }).label, "On plan");
  assert.equal(weeklyVerdict([{ done: 5, target: 10 }], []).label, "Under plan");
});

test("lift trend compares this week's best with the last earlier session", () => {
  const day = 86_400_000, { start, end } = calendarWeek(NOW);
  const ses = (at: number, exerciseId: string, weight: number, reps = 10) =>
    ({ completedAt: at, exercises: [{ exerciseId, targetSets: 1, targetReps: 10, sets: [{ weight, reps, completed: true }] }] });
  const t = liftTrend([
    ses(start - 3 * day, "a", 100), ses(start - 3 * day, "b", 100), ses(start - 3 * day, "c", 100),
    ses(start + 1000, "a", 105), ses(start + 1000, "b", 102.5), ses(start + 1000, "c", 95), ses(start + 1000, "d", 50),
  ], start, end);
  assert.deepEqual({ up: t.up, down: t.down, compared: t.compared, trained: t.trainedThisWeek, newBests: t.newBests },
    { up: 2, down: 1, compared: 3, trained: 4, newBests: 2 });
});

test("start target names the next open workout, and says so when nothing is left", () => {
  const state = fixtureSnapshot();
  const meso = state.mesocycles[0];
  const first = startTarget(meso);
  assert.equal(first.kind, "workout");
  assert.ok(first.kind === "workout" && first.week === 1 && first.workout.id === "workout-a");
  completeSlot(state, 1, 0);
  const second = startTarget(meso);
  assert.ok(second.kind === "workout" && second.workout.id === "workout-b");
  completeThroughWeek(state, 4);
  assert.deepEqual(startTarget(meso), { kind: "allDone" });
});

test("the streak page counts perfect weeks gently, with no stray spacing", () => {
  assert.equal(perfectWeeksLine(0), "No perfect weeks yet.");
  assert.equal(perfectWeeksLine(1), "1 perfect week so far.");
  assert.equal(perfectWeeksLine(5), "5 perfect weeks so far.");
});

test("lastTrainedLabel says when the last Session was, so a skipped day shows on Home", async () => {
  const { lastTrainedLabel } = await import("../src/lib/home-summary.ts");
  const now = new Date(2026, 11, 7, 9).getTime();
  const meso = (at: number) => [{ completedWorkouts: [{ completedAt: at }] }] as never;
  assert.equal(lastTrainedLabel([], now), null);
  assert.equal(lastTrainedLabel(meso(new Date(2026, 11, 7, 7).getTime()), now), "today");
  assert.equal(lastTrainedLabel(meso(new Date(2026, 11, 6, 20).getTime()), now), "yesterday");
  assert.equal(lastTrainedLabel(meso(new Date(2026, 11, 4, 7).getTime()), now), "Friday");
  assert.equal(lastTrainedLabel(meso(new Date(2026, 10, 20, 7).getTime()), now), "17 days ago");
});
