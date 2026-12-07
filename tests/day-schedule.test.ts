import assert from "node:assert/strict";
import test from "node:test";
import { progressFor } from "../src/lib/progress/engine.ts";
import { calendarWeek } from "../src/lib/home-summary.ts";
import type { Snapshot } from "../src/lib/agents/types.ts";
import {
  addsToSchedule, dayKey, dayOffEffect, dayScheduleFrom, dayTakenBy, mergeDaySchedule, nextFreeDay, REASON_EFFECTS,
  setTrainingDay, sickDaysThisWeek, type DayLog, type DayOffReason,
} from "../src/lib/training/day-schedule.ts";
import { buildSession } from "../src/lib/training/engine/session.ts";
import { proposalsFor } from "../src/lib/training/engine/volume.ts";
import { EXERCISE_DATABASE } from "../src/lib/exercises.ts";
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

/** A long block whose Training days (Push Tuesday, Pull Friday) were set three weeks ago. */
function scheduled(): Snapshot {
  const state = fixtureSnapshot();
  const meso = state.mesocycles[0];
  meso.durationWeeks = 16;
  meso.createdAt = at(4, 0);
  state.preferences.daySchedule = { logs: [], since: { [meso.id]: midnight(at(3, 0)) } };
  return state;
}
const log = (state: Snapshot, t: number, reason: DayOffReason, extra: Partial<DayLog> = {}) =>
  state.preferences.daySchedule!.logs.push({ date: dayKey(t), reason, at: t, ...extra });

test("Training days: moving a Workout changes every week, and a taken day is reported", () => {
  const meso = fixtureSnapshot().mesocycles[0];
  meso.weekWorkouts = { "2": structuredClone(meso.workouts) };
  assert.equal(dayTakenBy(meso, "workout-a", 4)?.id, "workout-b", "Friday already has Pull");
  assert.equal(dayTakenBy(meso, "workout-a", 2), undefined);
  const moved = setTrainingDay(meso, "workout-a", 2);
  assert.equal(moved.workouts[0].dayOfWeek, 2);
  assert.equal(moved.weekWorkouts!["2"][0].dayOfWeek, 2);
  assert.equal(moved.workouts[1].dayOfWeek, 4, "the other Workout stays");
  assert.throws(() => setTrainingDay(meso, "workout-a", 7));
  assert.throws(() => setTrainingDay(meso, "nope", 1));
});

test("the next free day is later this week, unplanned, untrained and not already taken", () => {
  const state = scheduled();
  const meso = state.mesocycles[0];
  const tuesday = at(0, 1);
  assert.equal(nextFreeDay({ meso, week: 1, schedule: state.preferences.daySchedule!, today: tuesday, trained: new Set() }), dayKey(at(0, 2)));
  assert.equal(nextFreeDay({ meso, week: 1, schedule: state.preferences.daySchedule!, today: tuesday, trained: new Set([dayKey(at(0, 2))]) }), dayKey(at(0, 3)));
  assert.equal(nextFreeDay({ meso, week: 1, schedule: state.preferences.daySchedule!, today: at(0, 6), trained: new Set() }), undefined, "Sunday has no later day");
});

/** The lifter's snapshot with Rest day check-ins on the given days. */
const checkedIn = (state: Snapshot, ...days: number[]): Snapshot =>
  ({ ...state, restCheckins: days.map(t => ({ day: dayKey(t), soreness: {}, updatedAt: 0 })) });

// The streak tests below follow the shipped daily rule (DAILY_STREAK_FROM is before the fixture clock): a rest day adds
// only with a Rest day check-in, and a missed day spends a pass or holds the streak; tests/day-schedule-streak.test.ts
// covers the combined rule end to end.
test("a week on Training days: planned days trained count, checked-in rest days add, unchecked ones hold", () => {
  const state = scheduled();
  finish(state, 1, 0, at(1, 1)); finish(state, 1, 1, at(1, 4));
  assert.equal(progressFor(checkedIn(state, at(1, 2), at(1, 3), at(1, 5), at(1, 6)), at(0, 0)).streak.current, 6, "Tuesday to Sunday");
  const held = progressFor(state, at(0, 0)).streak;
  assert.equal(held.current, 2, "rest days with no check-in hold the streak, never reset it");
  assert.equal(held.toExplain, null, "a missed rest day is not a training day to ask about");
});

test("Ember never asks about a missed day a full week back, whose weekday would read as today", () => {
  const state = scheduled();
  finish(state, 1, 0, at(1, 1)); // Pull on Friday last week never happened
  finish(state, 2, 0, at(0, 1)); // Push this Tuesday was done
  const p = progressFor(checkedIn(state, at(1, 2), at(1, 3), at(1, 4), at(1, 5), at(1, 6), at(0, 0), at(0, 2), at(0, 3)), at(0, 4));
  assert.equal(p.streak.toExplain, null, "last Friday is 7 days back on a Friday: too old to name by weekday");
});

test("a planned day that passes with nothing logged is missed: it holds the streak and Ember asks about it", () => {
  const state = scheduled();
  finish(state, 1, 0, at(1, 1)); // Pull on Friday never happened
  const p = progressFor(checkedIn(state, at(1, 2), at(1, 3), at(1, 4), at(1, 5), at(1, 6)), at(0, 0));
  assert.equal(p.streak.current, 5, "Tuesday to Thursday, then Saturday and Sunday; a check-in never stands in for Friday");
  assert.equal(p.streak.toExplain, midnight(at(1, 4)), "Ember asks about Friday");
});

test("a planned day skipped with a reason is excused: it neither breaks nor adds", () => {
  const state = scheduled();
  finish(state, 1, 0, at(1, 1));
  log(state, at(1, 4), "sick");
  const p = progressFor(checkedIn(state, at(1, 2), at(1, 3), at(1, 5), at(1, 6)), at(0, 0));
  assert.equal(p.streak.current, 5, "Tuesday to Thursday, then Saturday and Sunday; Friday adds nothing");
  assert.equal(p.streak.toExplain, null);
});

test("answering what happened reclassifies the day: a reason keeps the pass, Just missed it spends it", () => {
  const state = scheduled();
  // Two weeks ago: both Sessions and every rest day checked in (6 days), then last Monday: 7 days earn a pass.
  finish(state, 1, 0, at(2, 1)); finish(state, 1, 1, at(2, 4));
  finish(state, 2, 0, at(1, 1)); // last week's Pull on Friday never happened
  const days = [at(2, 2), at(2, 3), at(2, 5), at(2, 6), at(1, 0), at(1, 2), at(1, 3), at(1, 5), at(1, 6)];
  log(state, at(1, 4), "missed");
  const missed = progressFor(checkedIn(state, ...days), at(0, 0)).streak;
  assert.deepEqual([missed.current, missed.passes], [13, 0], "the pass covers Friday, and the saved day still adds");
  assert.equal(missed.toExplain, null, "asked once: any answer settles it");
  state.preferences.daySchedule!.logs = [];
  log(state, at(1, 4), "busy");
  const busy = progressFor(checkedIn(state, ...days), at(0, 0)).streak;
  assert.deepEqual([busy.current, busy.passes], [12, 1], "an excused Friday adds nothing and spends nothing");
});

test("training on a day nothing was planned is a bonus day and counts", () => {
  const state = scheduled();
  finish(state, 1, 0, at(1, 1)); finish(state, 1, 1, at(1, 2)); // Pull on Wednesday instead of Friday
  log(state, at(1, 4), "busy");
  const p = progressFor(checkedIn(state, at(1, 3), at(1, 5)), at(1, 6));
  assert.deepEqual(p.streak.weekDots.map(d => d.state), ["rest", "trained", "bonus", "checkedIn", "excused", "checkedIn", "rest"]);
  assert.equal(p.streak.current, 4);
});

test("this week's dots: excused today, the moved Workout planned on its new day", () => {
  const state = scheduled();
  finish(state, 1, 0, at(1, 1)); finish(state, 1, 1, at(1, 4));
  const tuesday = at(0, 1);
  log(state, tuesday, "tired", { movedTo: dayKey(at(0, 2)), workoutId: "workout-a", mesocycleId: "meso-a" });
  // Every rest day checked in: Tuesday last week to Monday is 7 streak days, which earns a pass.
  const withCheckins = checkedIn(state, at(1, 2), at(1, 3), at(1, 5), at(1, 6), at(0, 0));
  const dots = progressFor(withCheckins, tuesday).streak.weekDots;
  assert.deepEqual(dots.map(d => d.state), ["checkedIn", "excused", "planned", "rest", "planned", "rest", "rest"]);
  const thursday = progressFor(withCheckins, at(0, 3)).streak;
  assert.equal(thursday.weekDots[2].state, "passed", "the moved Workout was not trained on Wednesday; the pass covers it");
});

test("days before the Training days were set are rest days, never missed training days", () => {
  const state = scheduled();
  state.preferences.daySchedule!.since["meso-a"] = midnight(at(1, 3)); // set on Thursday last week
  finish(state, 1, 0, at(1, 0)); finish(state, 1, 1, at(1, 4)); // Monday (a bonus day) and Friday
  const p = progressFor(checkedIn(state, at(1, 1), at(1, 2), at(1, 3), at(1, 5), at(1, 6)), at(0, 0)).streak;
  assert.equal(p.current, 7, "Tuesday came before the schedule, so its check-in counts like any rest day");
  assert.equal(progressFor(state, at(0, 0)).streak.toExplain, null, "an unchecked Tuesday is a missed rest day, not a training day");
});

test("a block without Training days still infers planned days, and a Day off asks for one Session fewer", () => {
  const state = fixtureSnapshot();
  state.mesocycles[0].durationWeeks = 16;
  finish(state, 1, 0, at(1, 1)); // one of two Sessions last week: Sunday is a planned training day
  const days = [at(1, 2), at(1, 4), at(1, 5), at(1, 6)];
  const without = progressFor(checkedIn(state, ...days), at(0, 0)).streak;
  assert.equal(without.current, 4, "Tuesday, Wednesday, Friday, Saturday; Thursday (no check-in) and Sunday (owed) hold");
  assert.equal(without.toExplain, midnight(at(1, 6)), "Ember asks about Sunday");
  state.preferences.daySchedule = { logs: [], since: {} };
  log(state, at(1, 3), "sore");
  const p = progressFor(checkedIn(state, ...days), at(0, 0)).streak;
  assert.equal(p.current, 5, "Thursday is excused and the week asks for one Session, so Sunday is a checked-in rest day");
  assert.equal(p.toExplain, null);
  assert.equal(p.weekDots.length, 7);
});

test("the reason table: what each reason does", () => {
  assert.deepEqual(REASON_EFFECTS, {
    sore: { excuses: true, soreCheckIn: true, holdLoad: false, holdSets: false, lighterWeek: false },
    sick: { excuses: true, soreCheckIn: false, holdLoad: true, holdSets: true, lighterWeek: true },
    tired: { excuses: true, soreCheckIn: false, holdLoad: true, holdSets: false, lighterWeek: false },
    busy: { excuses: true, soreCheckIn: false, holdLoad: false, holdSets: false, lighterWeek: false },
    other: { excuses: true, soreCheckIn: false, holdLoad: false, holdSets: false, lighterWeek: false },
    missed: { excuses: false, soreCheckIn: false, holdLoad: false, holdSets: false, lighterWeek: false },
  });
});

const lookup = (id: string) => EXERCISE_DATABASE.find(e => e.id === id);

test("Days off since the last Session shape the next one, once", () => {
  const state = scheduled();
  finish(state, 1, 0, at(0, 0));
  const schedule = () => dayScheduleFrom(state.preferences.daySchedule);
  const effect = (now: number) => dayOffEffect({ schedule: schedule(), mesocycles: state.mesocycles, now, lookup });
  assert.deepEqual(effect(at(0, 2)), { holdLoad: false, holdSets: false, soreMuscles: [] });
  log(state, at(0, 1), "sore", { workoutId: "workout-b", mesocycleId: "meso-a" });
  assert.deepEqual(effect(at(0, 2)).soreMuscles, ["Back"], "Pull's muscles start at Sore");
  log(state, at(0, 2), "tired");
  assert.deepEqual({ ...effect(at(0, 2)), soreMuscles: [] }, { holdLoad: true, holdSets: false, soreMuscles: [] });
  log(state, at(0, 3), "sick");
  assert.equal(effect(at(0, 3)).holdSets, true);
  log(state, at(0, 4), "busy");
  finish(state, 1, 1, at(0, 5));
  assert.deepEqual(effect(at(0, 6)), { holdLoad: false, holdSets: false, soreMuscles: [] }, "used up by the next Session");
});

test("sick days count per calendar week", () => {
  const state = scheduled();
  log(state, at(1, 6), "sick"); log(state, at(0, 1), "sick"); log(state, at(0, 3), "sick"); log(state, at(0, 4), "tired");
  assert.equal(sickDaysThisWeek(dayScheduleFrom(state.preferences.daySchedule), at(0, 4)), 2);
});

test("held load repeats last time's numbers; held sets keep last time's set count", () => {
  const meso = scheduled().mesocycles[0];
  meso.completedWorkouts = [{ workoutId: "workout-a", week: 1, completedAt: at(1, 1),
    exercises: [{ exerciseId: "bb-flat-bench", targetSets: 2, targetReps: 8, targetRIR: 3, repsInReserve: 3,
      sets: [{ weight: 80, reps: 8, completed: true }, { weight: 80, reps: 8, completed: true }] }] }];
  const base = { meso, workoutId: "workout-a", week: 2, lookup, weightUnit: "kg" as const };
  const free = buildSession(base).exercises[0];
  const held = buildSession({ ...base, dayOff: { holdLoad: true, holdSets: true } }).exercises[0];
  assert.ok(free.sets.length > 2 || free.sets.some(s => s.weight > 80 || s.reps > 8), "without a Day off the session progresses");
  assert.deepEqual(held.sets.map(s => [s.weight, s.reps]), [[80, 8], [80, 8]]);
});

test("two sick days in a week offer the lighter week (the early Deload Proposal)", () => {
  const meso = scheduled().mesocycles[0];
  assert.equal(proposalsFor({ meso, week: 4, lookup, sickDays: 1 }).length, 0);
  const [p] = proposalsFor({ meso, week: 4, lookup, sickDays: 2 });
  assert.equal(p.kind, "early_deload");
  assert.equal(proposalsFor({ meso: { ...meso, dismissedProposals: [p.id] }, week: 4, lookup, sickDays: 2 }).length, 0);
});

test("Day logs: one per day, the later wins, malformed entries dropped, merge keeps the earlier start", () => {
  const a = dayScheduleFrom({ logs: [{ date: "2026-12-01", reason: "sick", at: 1 }, { date: "bad", reason: "sick", at: 2 }, { date: "2026-12-02", reason: "nope", at: 3 }], since: { m: 10 } });
  assert.deepEqual(a, { logs: [{ date: "2026-12-01", reason: "sick", at: 1 }], since: { m: 10 } });
  const b = dayScheduleFrom({ logs: [{ date: "2026-12-01", reason: "busy", at: 5 }], since: { m: 20, n: 30 } });
  const merged = mergeDaySchedule(a, b);
  assert.deepEqual(merged, { logs: [{ date: "2026-12-01", reason: "busy", at: 5 }], since: { m: 10, n: 30 } });
  assert.equal(addsToSchedule(a, b), true);
  assert.equal(addsToSchedule(merged, a), false);
  assert.deepEqual(dayScheduleFrom(null), { logs: [], since: {} });
});
