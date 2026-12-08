import assert from "node:assert/strict";
import test from "node:test";
import { restEligibility } from "../src/lib/progress/engine.ts";
import { calendarWeek } from "../src/lib/home-summary.ts";
import type { Snapshot } from "../src/lib/agents/types.ts";
import { mergeRestCheckins, musclesForRestCheckin, saveRestCheckin } from "../src/lib/training/rest-checkin.ts";
import type { RestCheckin } from "../src/lib/training/types.ts";
import { getExerciseById } from "../src/lib/exercises.ts";
import { completeSlot, fixtureSnapshot, NOW } from "./fixtures.ts";

/** Noon on day `day` (0 = Monday) of the calendar week `weeksAgo` weeks before the week of NOW. */
function at(weeksAgo: number, day: number, hour = 12): number {
  const d = new Date(calendarWeek(NOW).start);
  d.setDate(d.getDate() - 7 * weeksAgo + day);
  d.setHours(hour, 0, 0, 0);
  return d.getTime();
}

function finish(state: Snapshot, week: number, slot: number, t: number): void {
  completeSlot(state, week, slot);
  state.mesocycles[0].completedWorkouts!.at(-1)!.completedAt = t;
}

/** The fixture plan has two Sessions a week; a lifter with history from last week. */
function lifter(): Snapshot {
  const state = fixtureSnapshot();
  state.mesocycles[0].durationWeeks = 8;
  finish(state, 1, 0, at(1, 1)); finish(state, 1, 1, at(1, 3));
  return state;
}

test("rest-eligible: Monday with both Sessions still owed and six days left after today", () => {
  const r = restEligibility(lifter(), at(0, 0));
  assert.deepEqual(r, { restEligible: true, trainedToday: false, dayOffToday: false, scheduled: false, owed: 2, daysLeft: 6, flexible: true });
});

test("must train: Saturday with both Sessions owed and only Sunday left", () => {
  const r = restEligibility(lifter(), at(0, 5));
  assert.equal(r.restEligible, false);
  assert.equal(r.owed, 2);
  assert.equal(r.daysLeft, 1);
});

test("rest-eligible: Saturday with one Session done and one owed fits in Sunday", () => {
  const state = lifter();
  finish(state, 2, 0, at(0, 1));
  assert.equal(restEligibility(state, at(0, 5)).restEligible, true);
  assert.equal(restEligibility(state, at(0, 6)).restEligible, false, "Sunday with one owed must train");
});

test("not rest-eligible once a Session is logged today", () => {
  const state = lifter();
  finish(state, 2, 0, at(0, 2, 9));
  const r = restEligibility(state, at(0, 2, 18));
  assert.equal(r.trainedToday, true);
  assert.equal(r.restEligible, false);
});

test("a week already done leaves every remaining day rest-eligible", () => {
  const state = lifter();
  finish(state, 2, 0, at(0, 0)); finish(state, 2, 1, at(0, 1));
  const r = restEligibility(state, at(0, 6));
  assert.deepEqual(r, { restEligible: true, trainedToday: false, dayOffToday: false, scheduled: false, owed: 0, daysLeft: 0, flexible: false });
});

// ── The record and its rules ────────────────────────────────────


test("the check-in asks soreness only for muscles trained in the last three days", () => {
  const state = lifter();
  finish(state, 2, 0, at(0, 1)); // Tuesday: Push, Chest
  assert.deepEqual(musclesForRestCheckin(state.mesocycles, at(0, 3), getExerciseById), ["Chest"], "Tuesday is two days before Thursday");
  assert.deepEqual(musclesForRestCheckin(state.mesocycles, at(0, 4), getExerciseById), ["Chest"], "three days back still counts");
  assert.deepEqual(musclesForRestCheckin(state.mesocycles, at(0, 5), getExerciseById), [], "four days back no longer asks");
});

test("saving keeps one record per day: a second save the same day edits it", () => {
  let list: RestCheckin[] = [];
  list = saveRestCheckin(list, { day: "2027-01-12", soreness: { Chest: 2 }, sleep: "poor" }, 1000);
  list = saveRestCheckin(list, { day: "2027-01-12", soreness: { Chest: 1 }, energy: "okay" }, 2000);
  list = saveRestCheckin(list, { day: "2027-01-13", soreness: {} }, 3000);
  assert.deepEqual(list, [
    { day: "2027-01-12", soreness: { Chest: 1 }, energy: "okay", updatedAt: 2000 },
    { day: "2027-01-13", soreness: {}, updatedAt: 3000 },
  ]);
});

test("saving drops answers that are not valid ratings", () => {
  const list = saveRestCheckin([], { day: "2027-01-12", soreness: { Chest: 3, Back: 1, Nope: 0 } as never, sleep: "great" as never, energy: "run_down" }, 5);
  assert.deepEqual(list, [{ day: "2027-01-12", soreness: { Back: 1 }, energy: "run_down", updatedAt: 5 }]);
});

test("two devices merge by day: the newer edit wins, and local-only or newer local days are pushed back", () => {
  const cloud: RestCheckin[] = [
    { day: "2027-01-10", soreness: {}, sleep: "good", updatedAt: 10 },
    { day: "2027-01-11", soreness: {}, sleep: "poor", updatedAt: 50 },
  ];
  const local: RestCheckin[] = [
    { day: "2027-01-11", soreness: {}, sleep: "ok", updatedAt: 40 },
    { day: "2027-01-12", soreness: { Quads: 2 }, updatedAt: 60 },
  ];
  const { merged, push } = mergeRestCheckins(cloud, local);
  assert.deepEqual(merged.map(c => [c.day, c.sleep ?? null]), [["2027-01-10", "good"], ["2027-01-11", "poor"], ["2027-01-12", null]]);
  assert.deepEqual(push.map(c => c.day), ["2027-01-12"]);
  const newerLocal = mergeRestCheckins(cloud, [{ day: "2027-01-10", soreness: {}, sleep: "poor", updatedAt: 11 }]);
  assert.equal(newerLocal.merged[0].sleep, "poor");
  assert.deepEqual(newerLocal.push.map(c => c.day), ["2027-01-10"]);
});

test("flexible: with no Training days a day with a Session still open is neither a rest day nor a must-train day", () => {
  const r = restEligibility(lifter(), at(0, 0));
  assert.equal(r.flexible, true, "Monday with both Sessions open: Home leads with the workout, rest waits behind 'Resting today?'");
  assert.equal(restEligibility(lifter(), at(0, 5)).flexible, false, "a must-train day is not flexible");
});
