// The combined streak rule: Training days and Days off (#64) on top of the shipped daily rule (#81, #84).
// Scheduled days are training days, every other day is a rest day; a rest day adds with a Rest day check-in, a Session
// on a rest day is a bonus day, a Day off neither adds nor breaks, a missed day spends a pass (and still adds) or holds,
// and only a whole past week with no Session, no check-in and no Day off resets the streak.
import assert from "node:assert/strict";
import test from "node:test";
import { progressFor, restEligibility } from "../src/lib/progress/engine.ts";
import { calendarWeek } from "../src/lib/home-summary.ts";
import type { Snapshot } from "../src/lib/agents/types.ts";
import { dayKey, type DayOffReason } from "../src/lib/training/day-schedule.ts";
import { completeSlot, fixtureSnapshot, NOW } from "./fixtures.ts";

/** Noon on day `day` (0 = Monday) of the calendar week `weeksAgo` weeks before the week of NOW. */
function at(weeksAgo: number, day: number): number {
  const d = new Date(calendarWeek(NOW).start);
  d.setDate(d.getDate() - 7 * weeksAgo + day);
  d.setHours(12, 0, 0, 0);
  return d.getTime();
}
const midnight = (t: number) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };

function finish(state: Snapshot, week: number, slot: number, t: number): void {
  completeSlot(state, week, slot);
  state.mesocycles[0].completedWorkouts!.at(-1)!.completedAt = t;
}

/** A long block of Push (Tuesday) and Pull (Friday), Training days set five weeks ago. */
function scheduled(): Snapshot {
  const state = fixtureSnapshot();
  const meso = state.mesocycles[0];
  meso.durationWeeks = 16;
  meso.createdAt = at(6, 0);
  state.preferences.daySchedule = { logs: [], since: { [meso.id]: midnight(at(5, 0)) } };
  return state;
}
/** The same block with no Training days: planned days are inferred from two Sessions a week. */
function inferred(): Snapshot {
  const state = fixtureSnapshot();
  state.mesocycles[0].durationWeeks = 16;
  state.preferences.daySchedule = { logs: [], since: {} };
  return state;
}
const dayOff = (state: Snapshot, t: number, reason: DayOffReason) =>
  state.preferences.daySchedule!.logs.push({ date: dayKey(t), reason, at: t });
const checkedIn = (state: Snapshot, ...days: number[]): Snapshot =>
  ({ ...state, restCheckins: days.map(t => ({ day: dayKey(t), soreness: {}, updatedAt: 0 })) });

/** Two weeks ago: both Sessions and every rest day checked in, then last Monday checked in: 7 days, one pass. */
function earnedAPass(state: Snapshot): number[] {
  finish(state, 1, 0, at(2, 1)); finish(state, 1, 1, at(2, 4));
  return [at(2, 2), at(2, 3), at(2, 5), at(2, 6), at(1, 0)];
}

test("one week with every kind of day: excused, check-in, saved, missed and bonus", () => {
  const state = scheduled();
  const days = earnedAPass(state);
  dayOff(state, at(1, 1), "sick");                     // Tuesday: a Day off on a training day
  days.push(at(1, 2));                                 // Wednesday: a checked-in rest day
  /* Thursday: a rest day with no check-in, the pass saves it */
  /* Friday: a training day with nothing logged, no pass left: it holds */
  finish(state, 2, 0, at(1, 5));                       // Saturday: a Session on a rest day, a bonus day
  days.push(at(1, 6));                                 // Sunday: checked in
  const p = progressFor(checkedIn(state, ...days), at(0, 0)).streak;
  assert.equal(p.current, 11, "7, then Wednesday, saved Thursday, Saturday and Sunday; Tuesday and Friday add nothing");
  assert.equal(p.passes, 0);
  assert.equal(p.toExplain, midnight(at(1, 4)), "Ember asks about Friday, the missed training day");
  const lastWeek = progressFor(checkedIn(state, ...days), at(1, 6)).streak.weekDots.map(d => d.state);
  assert.deepEqual(lastWeek, ["checkedIn", "excused", "checkedIn", "passed", "missed", "bonus", "checkedIn"]);
});

test("with Training days, a check-in adds on a rest day but never stands in for a training day", () => {
  const state = scheduled();
  const days = earnedAPass(state);
  const tuesday = progressFor(checkedIn(state, ...days, at(1, 1)), at(1, 1)).streak;
  assert.equal(tuesday.weekDots[1].state, "planned", "Tuesday is open and still owed a Session");
  assert.equal(tuesday.current, 7);
  const wednesday = progressFor(checkedIn(state, ...days, at(1, 2)), at(1, 2)).streak;
  assert.equal(wednesday.weekDots[2].state, "checkedIn", "today's check-in on a rest day adds it at once");
});

test("the streak resets only after a whole past week with no Session, no check-in and no Day off", () => {
  const empty = scheduled();
  const days = earnedAPass(empty).slice(0, 4); // two weeks ago only
  assert.equal(progressFor(checkedIn(empty, ...days), at(0, 0)).streak.current, 0, "last week was empty");
  const offOnly = scheduled();
  earnedAPass(offOnly);
  dayOff(offOnly, at(1, 1), "sick");
  const held = progressFor(checkedIn(offOnly, ...days), at(0, 0)).streak;
  assert.equal(held.current, 6, "a logged Day off keeps the week from counting as a week off; every other day held");
  assert.equal(held.passes, 0);
});

test("with Training days set, unscheduled days are rest days and the check-in shows there, never beside Take the day off", () => {
  const state = scheduled();
  const wednesday = restEligibility(state, at(0, 2));
  assert.deepEqual([wednesday.restEligible, wednesday.scheduled], [true, true]);
  const tuesday = restEligibility(state, at(0, 1));
  assert.deepEqual([tuesday.restEligible, tuesday.trainedToday, tuesday.dayOffToday], [false, false, false], "due to train: Take the day off");
  dayOff(state, at(0, 1), "busy");
  assert.deepEqual([restEligibility(state, at(0, 1)).restEligible, restEligibility(state, at(0, 1)).dayOffToday], [false, true],
    "after a Day off today neither card shows");
  finish(state, 1, 0, at(0, 3));
  assert.equal(restEligibility(state, at(0, 3)).restEligible, false, "trained today");
});

test("without Training days, eligibility stays the inferred slack rule and a Day off asks for one Session fewer", () => {
  const state = inferred();
  assert.equal(restEligibility(state, at(0, 0)).restEligible, true, "Monday: two Sessions fit in six days");
  const saturday = restEligibility(state, at(0, 5));
  assert.deepEqual([saturday.restEligible, saturday.scheduled], [false, false], "Saturday with both still owed is a training day");
  dayOff(state, at(0, 5), "sick");
  assert.equal(restEligibility(state, at(0, 5)).dayOffToday, true);
  assert.equal(restEligibility(state, at(0, 6)).restEligible, false, "Sunday still owes the other Session");
});
