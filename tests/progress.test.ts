import assert from "node:assert/strict";
import test from "node:test";
import { levelFor, progressDelta, progressFor, XP_TABLE } from "../src/lib/progress/engine.ts";
import { calendarWeek } from "../src/lib/home-summary.ts";
import type { Snapshot } from "../src/lib/agents/types.ts";
import { prepareChange } from "../src/lib/agents/domain.ts";
import { completeSession, prepareSession } from "../src/lib/training/lifecycle.ts";
import { EXERCISE_DATABASE } from "../src/lib/exercises.ts";
import { applyPatch, completeSlot, fixtureSnapshot, NOW } from "./fixtures.ts";

test("a lifter with no sessions has no streak, no XP and is level 1", () => {
  const p = progressFor(fixtureSnapshot(), NOW);
  assert.equal(p.streak.current, 0);
  assert.equal(p.streak.longest, 0);
  assert.equal(p.streak.passes, 0);
  assert.equal(p.streak.weekDots.length, 7);
  assert.ok(p.streak.weekDots.every(d => !d.trained));
  const { total, level, intoLevel, toNextLevel } = p.xp;
  assert.deepEqual({ total, level, intoLevel, toNextLevel }, { total: 0, level: 1, intoLevel: 0, toNextLevel: 300 });
});

/** Noon on day `day` (0 = Monday) of the calendar week `weeksAgo` weeks before the week of NOW. */
function at(weeksAgo: number, day: number): number {
  const d = new Date(calendarWeek(NOW).start);
  d.setDate(d.getDate() - 7 * weeksAgo + day);
  d.setHours(12, 0, 0, 0);
  return d.getTime();
}

/** Finish slot `slot` of block week `week` at time `t`. */
function finish(state: Snapshot, week: number, slot: number, t: number): void {
  completeSlot(state, week, slot);
  state.mesocycles[0].completedWorkouts!.at(-1)!.completedAt = t;
}

/** Both Sessions of block week `week`, `weeksAgo` calendar weeks before NOW (Tuesday and Thursday). */
function fullWeek(state: Snapshot, week: number, weeksAgo: number): void {
  finish(state, week, 0, at(weeksAgo, 1)); finish(state, week, 1, at(weeksAgo, 3));
}

/**
 * Progress under the streak rule before the daily rule (DAILY_STREAK_FROM): every rest day keeps the streak. NOW is
 * after the switch, so the tests of that earlier rule move the switch out of reach.
 */
const beforeDaily = (state: Snapshot, now: number) => progressFor(state, now, [], { dailyStreakFrom: Infinity });

/** A long block so tests can train many weeks in a row. */
function longBlock(weeks = 16): Snapshot {
  const state = fixtureSnapshot();
  state.mesocycles[0].durationWeeks = weeks;
  return state;
}

test("before the daily rule, training days and rest days both keep the streak alive and count", () => {
  const state = longBlock();
  // Two planned Sessions a week. Last week: Tuesday and Thursday; the other five days are rest days.
  fullWeek(state, 1, 1);
  const monday = at(0, 0);
  const p = beforeDaily(state, monday);
  // Tuesday (trained) through Sunday: 6 days, today (Monday) not counted until something happens.
  assert.equal(p.streak.current, 6);
  assert.equal(p.streak.longest, 6);
});

test("training today adds today; an untrained today never breaks or adds", () => {
  const state = longBlock();
  fullWeek(state, 1, 1);
  const monday = at(0, 0);
  assert.equal(beforeDaily(state, monday).streak.current, 6);
  finish(state, 2, 0, monday);
  assert.equal(beforeDaily(state, monday + 1000).streak.current, 7);
});

test("a rest day before the streak has started does not start it", () => {
  const state = longBlock();
  finish(state, 1, 0, at(1, 4)); finish(state, 1, 1, at(1, 6)); // first ever Sessions: last Friday and Sunday
  // Monday to Thursday came before the first Session and count for nothing; Friday, Saturday (rest), Sunday: 3 days.
  assert.equal(beforeDaily(state, at(0, 0)).streak.current, 3);
});

test("missing a planned training day with no pass holds the streak: it neither grows nor resets", () => {
  const state = longBlock();
  finish(state, 1, 0, at(1, 1)); // last week only one of two Sessions: Sunday became a missed planned day
  const p = beforeDaily(state, at(0, 0));
  assert.equal(p.streak.passes, 0, "5 days is too short to earn a pass");
  assert.equal(p.streak.current, 5, "Tuesday through Saturday, held on Sunday");
  assert.equal(p.streak.weeks.at(-2)!.status, "missed");
});

test("a held pass covers one missed planned day and the streak keeps going", () => {
  const state = longBlock();
  fullWeek(state, 1, 3); fullWeek(state, 2, 2); // 13 days by the end of week 2: one pass earned at day 7
  finish(state, 3, 0, at(1, 1)); // last week one Session short: Sunday missed, the pass covers it
  const p = beforeDaily(state, at(0, 0));
  assert.equal(p.streak.passes, 1, "earned at day 7 and day 14, one spent on Sunday");
  assert.ok(p.streak.current > 13, "the streak survived the missed day");
  assert.equal(p.streak.current, 13 + 7, "the covered day still adds a streak day");
});

test("passes: one per 7 streak days, never more than 2", () => {
  const state = longBlock();
  for (let w = 1; w <= 6; w++) fullWeek(state, w, 7 - w);
  const p = beforeDaily(state, at(0, 0));
  assert.equal(p.streak.passes, 2);
  assert.equal(p.streak.towardPass, p.streak.current % 7);
});

test("the streak calendar marks each week perfect, passed, missed or open", () => {
  const state = longBlock();
  fullWeek(state, 1, 3); fullWeek(state, 2, 2);
  finish(state, 3, 0, at(1, 1)); // covered by a pass
  const weeks = beforeDaily(state, at(0, 0)).streak.weeks;
  assert.deepEqual(weeks.map(w => w.status), ["perfect", "perfect", "passed", "open"]);
  assert.equal(weeks.at(-1)!.start, calendarWeek(at(0, 0)).start);
  assert.deepEqual(beforeDaily(fixtureSnapshot(), NOW).streak.weeks, []);
});

test("a perfect week means every planned Session: one of two on a first Sunday is not perfect", () => {
  // QA found the Perfect week badge after 1 of 2 Sessions, logged on the Sunday a plan started.
  const state = longBlock();
  finish(state, 1, 0, at(0, 6));
  const p = beforeDaily(state, at(0, 6));
  assert.equal(p.badges.find(b => b.id === "perfect-weeks")!.tier, 0, "no Perfect week badge");
  assert.equal(p.xp.bySource.perfectWeek, 0);
  assert.equal(p.streak.weeks.at(-1)!.status, "open");
  assert.equal(p.streak.current, 1, "the streak still counts the trained day");
});

test("a missed week with no pass shows as missed", () => {
  const state = longBlock();
  fullWeek(state, 1, 3);
  fullWeek(state, 2, 0);
  const weeks = beforeDaily(state, NOW).streak.weeks;
  assert.deepEqual(weeks.map(w => w.status), ["perfect", "missed", "missed", "perfect"]);
});

test("a completed Deload week keeps the streak going", () => {
  const state = fixtureSnapshot(); // week 4 is the Deload
  fullWeek(state, 1, 4); fullWeek(state, 2, 3); fullWeek(state, 3, 2); fullWeek(state, 4, 1);
  const p = beforeDaily(state, at(0, 0));
  assert.equal(p.streak.current, 4 * 7 - 1, "Tuesday four weeks ago through last Sunday");
});

test("each finished Session with a logged set earns Session XP", () => {
  const state = longBlock();
  finish(state, 1, 0, at(0, 0));
  assert.equal(progressFor(state, NOW).xp.total, 50);
  // A Session saved with every set skipped earns no Session XP (it still completes the week).
  finish(state, 1, 1, at(0, 1));
  state.mesocycles[0].completedWorkouts!.at(-1)!.exercises[0].sets[0].reps = 0;
  assert.equal(progressFor(state, NOW).xp.bySource.session, 50);
});

test("levels need a bit more XP each time", () => {
  assert.deepEqual(levelFor(299), { total: 299, level: 1, intoLevel: 299, toNextLevel: 1 });
  assert.deepEqual(levelFor(300), { total: 300, level: 2, intoLevel: 0, toNextLevel: 400 });
  assert.deepEqual(levelFor(699), { total: 699, level: 2, intoLevel: 399, toNextLevel: 1 });
  assert.deepEqual(levelFor(700), { total: 700, level: 3, intoLevel: 0, toNextLevel: 500 });
  assert.equal(levelFor(1200).level, 4);
});

/** Replace the last finished Session's first Exercise with `count` logged sets and the reps left reported. */
function loggedSets(state: Snapshot, count: number, repsLeft: number, targetRIR = 3, weight = 60): void {
  const ex = state.mesocycles[0].completedWorkouts!.at(-1)!.exercises[0];
  ex.targetRIR = targetRIR; ex.repsInReserve = repsLeft;
  ex.sets = Array.from({ length: count }, () => ({ weight, reps: 10, completed: true }));
}

test("hard sets earn XP only up to the muscle's planned sets for the week", () => {
  const state = longBlock(); // Chest and Back are planned at 8 sets in week 1
  finish(state, 1, 0, at(0, 0)); loggedSets(state, 10, 1); // 10 bench sets, 1 rep left against a target of 3
  assert.equal(progressFor(state, NOW).xp.bySource.hardSet, 8 * XP_TABLE.hardSet, "extra volume earns nothing");
  finish(state, 1, 1, at(0, 1)); loggedSets(state, 3, 5); // pulldowns stopped 5 short of failure
  assert.equal(progressFor(state, NOW).xp.bySource.hardSet, 8 * XP_TABLE.hardSet, "sets short of the target are not hard");
});

test("a set's own reps left decides when it was reported per set", () => {
  const state = longBlock();
  finish(state, 1, 0, at(0, 0)); loggedSets(state, 2, 5);
  state.mesocycles[0].completedWorkouts!.at(-1)!.exercises[0].sets[1].feedback = { performance: "hard", estimatedRIR: 2 };
  assert.equal(progressFor(state, NOW).xp.bySource.hardSet, XP_TABLE.hardSet);
});

test("beating an Exercise's best from an earlier Session is a personal best; a first Session is not", () => {
  const state = longBlock();
  finish(state, 1, 0, at(2, 0)); loggedSets(state, 2, 3, 3, 60);
  finish(state, 2, 0, at(1, 0)); loggedSets(state, 2, 3, 3, 65);
  finish(state, 3, 0, at(0, 0)); loggedSets(state, 2, 3, 3, 65);
  assert.equal(progressFor(state, NOW).xp.bySource.personalBest, XP_TABLE.personalBest);
});

test("perfect weeks, a finished Deload and a finished Mesocycle earn bonus XP", () => {
  const state = fixtureSnapshot();
  fullWeek(state, 1, 3); fullWeek(state, 2, 2); fullWeek(state, 3, 1);
  let xp = progressFor(state, NOW).xp.bySource;
  assert.equal(xp.perfectWeek, 3 * XP_TABLE.perfectWeek);
  assert.equal(xp.finishedDeload + xp.finishedMesocycle, 0);
  fullWeek(state, 4, 0);
  xp = progressFor(state, at(0, 6)).xp.bySource;
  assert.equal(xp.perfectWeek, 4 * XP_TABLE.perfectWeek, "the in-progress week pays out once it counts");
  assert.equal(xp.finishedDeload, XP_TABLE.finishedDeload);
  assert.equal(xp.finishedMesocycle, XP_TABLE.finishedMesocycle);
});

test("redoing a Session never awards twice", () => {
  const once = longBlock();
  finish(once, 1, 0, at(1, 0)); loggedSets(once, 4, 1);
  finish(once, 1, 1, at(1, 2));
  const twice = structuredClone(once);
  finish(twice, 1, 0, at(0, 1)); loggedSets(twice, 4, 1); // the redo, a week later
  assert.deepEqual(progressFor(twice, NOW), progressFor(once, NOW));
});

test("a Session logged through the AI connector counts the same as one logged in the app", () => {
  const set = { weight: 65, reps: 9, completed: true, feedback: { performance: "right" as const, estimatedRIR: 2 } };
  // AI connector: the agent domain's start, log and finish operations.
  let agent = fixtureSnapshot();
  for (const [op, t] of [[{ action: "start_workout", mesocycleId: "meso-a", workoutId: "workout-a", week: 1 }, NOW],
    [{ action: "log_set", exerciseIndex: 0, setIndex: 0, ...set }, NOW + 100], [{ action: "finish_workout" }, NOW + 200]] as const) {
    agent = applyPatch(agent, prepareChange(agent, op, t).patch);
  }
  // App: the store's lifecycle calls.
  const app = fixtureSnapshot();
  const lookup = (id: string) => EXERCISE_DATABASE.find(e => e.id === id);
  const { meso, workout } = prepareSession({ meso: app.mesocycles[0], workoutId: "workout-a", week: 1, profile: app.profile,
    lookup, weightUnit: "kg" });
  workout.exercises[0].sets[0] = { ...workout.exercises[0].sets[0], ...set, timestamp: NOW + 100 };
  workout.startedAt = NOW;
  app.mesocycles[0] = completeSession({ meso, workout, now: NOW + 200 }).meso;

  const later = NOW + 1000;
  assert.equal(progressFor(app, later).xp.total, XP_TABLE.session + XP_TABLE.hardSet);
  assert.deepEqual(progressFor(agent, later), progressFor(app, later));
});

test("this week's dots run Monday to Sunday and mark the days trained", () => {
  const state = longBlock();
  finish(state, 1, 0, at(0, 1)); finish(state, 1, 1, at(0, 3));
  const dots = progressFor(state, at(0, 4)).streak.weekDots;
  assert.deepEqual(dots.map(d => d.trained), [false, true, false, true, false, false, false]);
  assert.deepEqual(dots.map(d => d.isToday), [false, false, false, false, true, false, false]);
  assert.equal(new Date(dots[0].date).getDay(), 1);
});

test("week dots say what each day was: trained, rest, missed, or still planned", () => {
  const state = longBlock();
  fullWeek(state, 1, 1);
  finish(state, 2, 0, at(0, 0)); // Monday trained
  // Wednesday: one Session still needed with days to spare.
  const dots = beforeDaily(state, at(0, 2)).streak.weekDots;
  assert.deepEqual(dots.map(d => d.state), ["trained", "rest", "planned", "rest", "rest", "rest", "rest"]);
  const late = longBlock();
  finish(late, 1, 0, at(3, 4)); // one Session three weeks ago; the streak broke long since and no pass is held
  // Sunday with nothing done: Saturday's end left too few days, so Saturday was a missed planned day.
  const sunday = beforeDaily(late, at(0, 6)).streak.weekDots;
  assert.deepEqual(sunday.map(d => d.state), ["rest", "rest", "rest", "rest", "rest", "missed", "planned"]);
});

test("progressDelta says what one Session changed: XP by source, level crossed, streak extended", () => {
  const state = fixtureSnapshot();
  fullWeek(state, 1, 3); fullWeek(state, 2, 2); fullWeek(state, 3, 1);
  finish(state, 4, 0, at(0, 0));
  const before = progressFor(state, at(0, 2));
  assert.equal(before.xp.total, 650);
  finish(state, 4, 1, at(0, 2));
  const after = progressFor(state, at(0, 2) + 1000);
  const delta = progressDelta(before, after);
  assert.equal(delta.xp.gained, 50 + 100 + 100 + 250);
  assert.equal(delta.xp.bySource.session, 50);
  assert.equal(delta.xp.bySource.perfectWeek, 100);
  assert.equal(delta.xp.bySource.finishedDeload, 100);
  assert.equal(delta.xp.bySource.finishedMesocycle, 250);
  assert.equal(delta.xp.bySource.hardSet, 0);
  assert.deepEqual(delta.level, { from: 2, to: 3 });
  assert.equal(delta.streak.to, delta.streak.from + 1, "training today adds today");
  assert.equal(delta.streak.extended, true);
});

test("progressDelta reports nothing when nothing changed", () => {
  const state = fixtureSnapshot();
  fullWeek(state, 1, 1);
  const p = progressFor(state, NOW);
  const delta = progressDelta(p, p);
  assert.equal(delta.xp.gained, 0);
  assert.equal(delta.level, null);
  assert.equal(delta.streak.extended, false);
});
