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

test("rest days never break the streak: a week counts once its planned Sessions are done, whatever the days", () => {
  const state = fixtureSnapshot();
  finish(state, 1, 0, at(3, 0)); finish(state, 1, 1, at(3, 6)); // Monday and Sunday
  finish(state, 2, 0, at(2, 2)); finish(state, 2, 1, at(2, 3)); // back to back midweek
  finish(state, 3, 0, at(1, 4)); finish(state, 3, 1, at(1, 5));
  const p = progressFor(state, NOW);
  assert.equal(p.streak.current, 3);
  assert.equal(p.streak.longest, 3);
});

/** Both Sessions of block week `week`, `weeksAgo` calendar weeks before NOW (Tuesday and Thursday). */
function fullWeek(state: Snapshot, week: number, weeksAgo: number): void {
  finish(state, week, 0, at(weeksAgo, 1)); finish(state, week, 1, at(weeksAgo, 3));
}

/** A long block so tests can train many weeks in a row. */
function longBlock(weeks = 16): Snapshot {
  const state = fixtureSnapshot();
  state.mesocycles[0].durationWeeks = weeks;
  return state;
}

test("the in-progress week never breaks the streak and adds once its Sessions are done", () => {
  const state = fixtureSnapshot();
  fullWeek(state, 1, 3); fullWeek(state, 2, 2); fullWeek(state, 3, 1);
  const thisWeek = at(0, 0);
  assert.equal(progressFor(state, thisWeek).streak.current, 3, "nothing logged yet this week");
  finish(state, 4, 0, thisWeek);
  assert.equal(progressFor(state, thisWeek + 1000).streak.current, 3, "half the week done");
  finish(state, 4, 1, thisWeek + 2000);
  assert.equal(progressFor(state, thisWeek + 3000).streak.current, 4);
});

test("a finished week with missing Sessions breaks the streak; the longest streak remembers it", () => {
  const state = longBlock();
  fullWeek(state, 1, 5); fullWeek(state, 2, 4); fullWeek(state, 3, 3);
  finish(state, 4, 0, at(2, 1)); // only half of week 4
  fullWeek(state, 5, 1);
  const p = progressFor(state, NOW);
  assert.equal(p.streak.current, 1);
  assert.equal(p.streak.longest, 3);
});

test("a completed Deload week counts toward the streak", () => {
  const state = fixtureSnapshot(); // week 4 is the Deload
  fullWeek(state, 1, 4); fullWeek(state, 2, 3); fullWeek(state, 3, 2); fullWeek(state, 4, 1);
  assert.equal(progressFor(state, NOW).streak.current, 4);
});

test("every 4 perfect weeks earn a pass, spent automatically on a missed week", () => {
  const state = longBlock();
  for (let w = 1; w <= 4; w++) fullWeek(state, w, 7 - w); // 6, 5, 4 and 3 weeks ago
  // 2 weeks ago: missed
  fullWeek(state, 5, 1);
  const p = progressFor(state, NOW);
  assert.equal(p.streak.current, 5, "the pass bridges the missed week, which itself adds nothing");
  assert.equal(p.streak.passes, 0, "the pass was spent");
});

test("without a pass a missed week resets the streak", () => {
  const state = longBlock();
  for (let w = 1; w <= 3; w++) fullWeek(state, w, 6 - w);
  fullWeek(state, 4, 1);
  assert.equal(progressFor(state, NOW).streak.current, 1);
});

test("passes cap at 2", () => {
  const state = longBlock();
  for (let w = 1; w <= 12; w++) fullWeek(state, w, 13 - w);
  const p = progressFor(state, NOW);
  assert.equal(p.streak.current, 12);
  assert.equal(p.streak.passes, 2);
});

test("a fourth perfect week at the pass cap earns no pass and is not marked as earning one", () => {
  const state = longBlock();
  for (let w = 1; w <= 12; w++) fullWeek(state, w, 13 - w);
  const weeks = progressFor(state, NOW).streak.weeks;
  assert.deepEqual(weeks.flatMap((w, i) => (w.earnedPass ? [i + 1] : [])), [4, 8], "the 12th week found the cap full");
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
  assert.deepEqual(delta.streak, { from: 3, to: 4, extended: true, passesEarned: 0 });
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

test("the streak calendar lists each training week from the first Session to this week with how it went", () => {
  const state = longBlock();
  for (let w = 1; w <= 4; w++) fullWeek(state, w, 7 - w); // 6, 5, 4 and 3 weeks ago
  // 2 weeks ago: missed, bridged by the pass the fourth perfect week earned
  fullWeek(state, 5, 1); // last week
  const weeks = progressFor(state, NOW).streak.weeks;
  assert.deepEqual(weeks.map(w => w.status), ["perfect", "perfect", "perfect", "perfect", "passed", "perfect", "open"]);
  assert.deepEqual(weeks.map(w => w.earnedPass), [false, false, false, true, false, false, false]);
  assert.equal(weeks.at(-1)!.start, calendarWeek(NOW).start);
  assert.equal(weeks[0].start, calendarWeek(at(6, 0)).start);
});

test("a missed week with no pass shows as missed, and a counted open week shows as perfect", () => {
  const state = longBlock();
  fullWeek(state, 1, 3); // 3 weeks ago
  // 2 weeks ago: missed, no pass held
  fullWeek(state, 2, 0); // this week
  const weeks = progressFor(state, NOW).streak.weeks;
  assert.deepEqual(weeks.map(w => w.status), ["perfect", "missed", "missed", "perfect"]);
});

test("the calendar is empty before any Session, and counts perfect weeks toward the next pass", () => {
  assert.deepEqual(progressFor(fixtureSnapshot(), NOW).streak.weeks, []);
  const state = longBlock();
  for (let w = 1; w <= 6; w++) fullWeek(state, w, 7 - w);
  const s = progressFor(state, NOW).streak;
  assert.equal(s.passes, 1);
  assert.equal(s.towardPass, 2, "two perfect weeks since the pass was earned");
});
