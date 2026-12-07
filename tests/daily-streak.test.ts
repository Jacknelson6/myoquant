// Daily Streak (#84, spec #81): from DAILY_STREAK_FROM a day keeps the streak with a Session or a Rest day check-in.
import assert from "node:assert/strict";
import test from "node:test";
import { DAILY_STREAK_FROM, progressDelta, progressFor, XP_TABLE } from "../src/lib/progress/engine.ts";
import { calendarWeek } from "../src/lib/home-summary.ts";
import type { Snapshot } from "../src/lib/agents/types.ts";
import { completeSlot, fixtureSnapshot, NOW } from "./fixtures.ts";

/** Noon on day `day` (0 = Monday) of the calendar week `weeksAgo` weeks before the week of NOW. */
function at(weeksAgo: number, day: number): number {
  const d = new Date(calendarWeek(NOW).start);
  d.setDate(d.getDate() - 7 * weeksAgo + day);
  d.setHours(12, 0, 0, 0);
  return d.getTime();
}

/** The local "YYYY-MM-DD" of a time, as RestCheckin.day stores it. */
function dayOf(t: number): string {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function finish(state: Snapshot, week: number, slot: number, t: number): void {
  completeSlot(state, week, slot);
  state.mesocycles[0].completedWorkouts!.at(-1)!.completedAt = t;
}

/** A long block of two Sessions a week. */
function lifter(): Snapshot {
  const state = fixtureSnapshot();
  state.mesocycles[0].durationWeeks = 16;
  return state;
}

/** Both Sessions of block week `week`, `weeksAgo` calendar weeks before NOW, on Tuesday and Thursday. */
function fullWeek(state: Snapshot, week: number, weeksAgo: number): void {
  finish(state, week, 0, at(weeksAgo, 1)); finish(state, week, 1, at(weeksAgo, 3));
}

/** The lifter's snapshot with Rest day check-ins on the given days (as "YYYY-MM-DD" strings or times). */
const checkedIn = (state: Snapshot, ...days: (number | string)[]): Snapshot =>
  ({ ...state, restCheckins: days.map(d => ({ day: typeof d === "string" ? d : dayOf(d), soreness: {}, updatedAt: 0 })) });

test("the daily rule starts on Monday 7 December 2026, local midnight", () => {
  const d = new Date(DAILY_STREAK_FROM);
  assert.deepEqual([d.getFullYear(), d.getMonth(), d.getDate(), d.getDay(), d.getHours(), d.getMinutes()], [2026, 11, 7, 1, 0, 0]);
  assert.ok(DAILY_STREAK_FROM < at(4, 0), "the fixture clock is past the switch");
});

test("a rest day with a check-in keeps the streak and adds a day", () => {
  const state = lifter();
  fullWeek(state, 1, 1);
  const p = progressFor(checkedIn(state, at(1, 2), at(1, 4), at(1, 5), at(1, 6)), at(0, 0));
  assert.equal(p.streak.current, 6, "Tuesday (trained) through Sunday");
  assert.equal(p.streak.longest, 6);
});

test("a past rest day with neither a Session nor a check-in is missed: with no pass it holds the streak, never resets it", () => {
  const state = lifter();
  fullWeek(state, 1, 1);
  const none = progressFor(state, at(0, 0));
  assert.equal(none.streak.current, 2, "Tuesday and Thursday count; the untouched rest days hold, they do not add or reset");
  assert.equal(none.streak.towardPass, 2, "a held day does not move toward a pass");
  assert.equal(none.streak.weeks.at(-2)!.status, "perfect", "the weekly Session target rule is unchanged");
  // Saturday forgotten: Tuesday to Friday was 4 days, Saturday holds, then Sunday's check-in adds a fifth.
  const p = progressFor(checkedIn(state, at(1, 2), at(1, 4), at(1, 6)), at(0, 0));
  assert.equal(p.streak.longest, 5);
  assert.equal(p.streak.current, 5);
});

test("only a whole past calendar week with no Session and no check-in resets the streak", () => {
  const state = lifter();
  fullWeek(state, 1, 2); // two weeks ago; last week nothing at all
  assert.equal(progressFor(state, at(0, 0)).streak.current, 0, "an empty week resets it");
  assert.equal(progressFor(state, at(0, 0)).streak.longest, 2);
  assert.equal(progressFor(checkedIn(state, at(1, 2)), at(0, 0)).streak.current, 3, "one check-in in that week keeps it alive");
  assert.equal(progressFor(state, at(1, 6)).streak.current, 2, "the empty week is not over yet on its Sunday: nothing resets");
});

test("a 5-a-week lifter who trained Monday, Wednesday and Friday still has a streak on Sunday evening", () => {
  const state = lifter();
  const meso = state.mesocycles[0];
  meso.workouts = Array.from({ length: 5 }, (_, i) => ({ ...structuredClone(meso.workouts[i % meso.workouts.length]), id: `slot-${i}` }));
  for (let w = 4; w >= 1; w--) for (let d = 0; d < 4; d++) finish(state, 5 - w, d, at(w, d)); // 4 of 5, Monday to Thursday
  finish(state, 5, 0, at(0, 0)); finish(state, 5, 1, at(0, 2)); finish(state, 5, 2, at(0, 4));
  const p = progressFor(state, at(0, 6) + 7 * 3_600_000);
  assert.ok(p.streak.current > 0, `streak ${p.streak.current}`);
  assert.notEqual(p.streak.weekDots[5].state, "trained", "Saturday, the must-train day, was left untrained");
});

test("a held pass covers a forgotten rest-day check-in", () => {
  const state = lifter();
  fullWeek(state, 1, 3); fullWeek(state, 2, 2); fullWeek(state, 3, 1);
  const rest = [at(3, 2), at(3, 4), at(3, 5), at(3, 6), at(2, 0), at(2, 2), at(2, 4), at(2, 5), at(2, 6), at(1, 0), at(1, 4), at(1, 5), at(1, 6)];
  const p = progressFor(checkedIn(state, ...rest), at(0, 0)); // last Wednesday forgotten
  // 13 days by the end of week 2 ago (pass at day 7), last Monday and Tuesday make 15 (pass at day 14), Wednesday
  // spends one and still adds, Thursday to Sunday add 4.
  assert.equal(p.streak.current, 20);
  assert.equal(p.streak.passes, 1);
  assert.equal(p.streak.weeks.at(-2)!.status, "perfect");
});

test("a check-in never stands in for a Session on a planned training day", () => {
  const state = lifter();
  finish(state, 1, 0, at(1, 1)); // one of two Sessions last week: Sunday was a must-train day
  const rest = [at(1, 2), at(1, 3), at(1, 4), at(1, 5), at(1, 6)];
  const p = progressFor(checkedIn(state, ...rest), at(0, 0));
  assert.equal(p.streak.current, 5, "Tuesday to Saturday; the Sunday check-in did not add the missed Session");
  assert.equal(p.streak.weeks.at(-2)!.status, "missed");
});

test("today never breaks the streak while it is open, and a check-in today adds it", () => {
  const state = lifter();
  finish(state, 1, 0, at(0, 0)); // Monday trained, one Session still owed with days to spare
  const wednesday = at(0, 2);
  const open = progressFor(checkedIn(state, at(0, 1)), wednesday);
  assert.equal(open.streak.current, 2, "Monday and Tuesday; today not counted yet, nothing broken");
  assert.deepEqual(open.streak.weekDots.map(d => d.state), ["trained", "checkedIn", "planned", "rest", "rest", "rest", "rest"]);
  const done = progressFor(checkedIn(state, at(0, 1), wednesday), wednesday);
  assert.equal(done.streak.current, 3);
  assert.deepEqual(done.streak.weekDots.map(d => d.state), ["trained", "checkedIn", "checkedIn", "planned", "rest", "rest", "rest"]);
  assert.deepEqual(done.streak.weekDots.map(d => d.checkedIn), [false, true, true, false, false, false, false]);
  const delta = progressDelta(open, done);
  assert.equal(delta.streak.extended, true);
  assert.equal(delta.xp.bySource.restCheckin, XP_TABLE.restCheckin);
});

test("a check-in and a Session on the same day both count", () => {
  const state = lifter();
  finish(state, 1, 0, at(0, 0));
  const p = progressFor(checkedIn(state, at(0, 0)), at(0, 1));
  assert.equal(p.streak.current, 1, "one day, counted once");
  assert.equal(p.streak.weekDots[0].state, "trained");
  assert.equal(p.xp.bySource.restCheckin, XP_TABLE.restCheckin, "the check-in still earns its XP");
  assert.equal(p.xp.bySource.session, XP_TABLE.session);
});

test("history before the switch is unchanged: earlier rest days keep counting without a check-in", () => {
  const state = lifter();
  fullWeek(state, 1, 2); fullWeek(state, 2, 1);
  const monday = new Date(at(0, 0)); monday.setHours(0, 0, 0, 0);
  const switchedToday = { dailyStreakFrom: monday.getTime() };
  const before = progressFor(state, at(0, 0), [], { dailyStreakFrom: Infinity });
  assert.equal(before.streak.current, 13);
  assert.deepEqual(progressFor(state, at(0, 0), [], switchedToday), before, "no streak shrinks on upgrade day");
  const tuesday = progressFor(state, at(0, 1), [], switchedToday);
  assert.equal(before.streak.passes, 1, "earned at day 7");
  assert.equal(tuesday.streak.weekDots[0].state, "passed", "Monday, after the switch, with no check-in spent the pass");
  assert.equal(tuesday.streak.current, 14, "the saved day still adds");
  assert.equal(tuesday.streak.passes, 1, "spent on Monday, earned again at day 14");
  assert.equal(progressFor(checkedIn(state, at(0, 0)), at(0, 1), [], switchedToday).streak.current, 14);
});

test("each check-in day earns check-in XP once; future days and malformed days earn nothing", () => {
  const state = lifter();
  finish(state, 1, 0, at(0, 0));
  const p = progressFor(checkedIn(state, at(0, 1), at(0, 1), at(0, 2), at(0, 4), "nope"), at(0, 2));
  assert.equal(p.xp.bySource.restCheckin, 2 * XP_TABLE.restCheckin);
  assert.ok(XP_TABLE.restCheckin <= XP_TABLE.hardSet * 2 && XP_TABLE.restCheckin < XP_TABLE.session, "small, not a Session");
  assert.equal(p.xp.total, Object.values(p.xp.bySource).reduce((a, b) => a + b, 0));
});

