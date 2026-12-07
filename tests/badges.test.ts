import assert from "node:assert/strict";
import test from "node:test";
import { progressDelta, progressFor } from "../src/lib/progress/engine.ts";
import { celebrationChain, dayKey } from "../src/lib/progress/celebrations.ts";
import { EMPTY_PROGRESS_SEEN } from "../src/lib/progress/seen.ts";
import { BADGES, badgeDef, type BadgeId } from "../src/lib/progress/badges.ts";
import { calendarWeek } from "../src/lib/home-summary.ts";
import type { Snapshot } from "../src/lib/agents/types.ts";
import { ALL_MUSCLE_GROUPS } from "../src/lib/training/types.ts";
import { EXERCISE_DATABASE } from "../src/lib/exercises.ts";
import { completeSlot, fixtureSnapshot, NOW } from "./fixtures.ts";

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

const badge = (state: Snapshot, id: BadgeId, now = NOW, options = {}) => progressFor(state, now, [], options).badges.find(b => b.id === id)!;
/** The streak rule before DAILY_STREAK_FROM (NOW is after it): rest days keep the streak without a check-in. */
const BEFORE_DAILY = { dailyStreakFrom: Infinity };

test("before any Session every badge is locked with nothing toward it", () => {
  const badges = progressFor(fixtureSnapshot(), NOW).badges;
  assert.ok(badges.length >= 9);
  assert.ok(badges.every(b => b.tier === 0 && b.value === 0 && b.toNext === 0));
});

test("the first finished Session earns the first session badge", () => {
  const state = fixtureSnapshot();
  finish(state, 1, 0, at(0, 0));
  assert.deepEqual(badge(state, "first-session"), { id: "first-session", tier: 1, tiers: 1, value: 1, next: null, toNext: 1, earnedAt: at(0, 0) });
});

/** Both Sessions of block week `week`, `weeksAgo` calendar weeks before NOW (Tuesday and Thursday). */
function fullWeek(state: Snapshot, week: number, weeksAgo: number): void {
  finish(state, week, 0, at(weeksAgo, 1)); finish(state, week, 1, at(weeksAgo, 3));
}

function longBlock(weeks = 30): Snapshot {
  const state = fixtureSnapshot();
  state.mesocycles[0].durationWeeks = weeks;
  return state;
}

/** Give the last finished Session's first Exercise one logged set at `weight`. */
function lift(state: Snapshot, weight: number, reps = 10): void {
  state.mesocycles[0].completedWorkouts!.at(-1)!.exercises[0].sets = [{ weight, reps, completed: true }];
}

test("sessions completed: tier 1 at 10 Sessions, tier 2 at 25, with progress toward the next", () => {
  const state = longBlock();
  for (let i = 0; i < 9; i++) finish(state, Math.floor(i / 2) + 1, i % 2, at(20 - i, 0));
  assert.deepEqual(badge(state, "sessions"), { id: "sessions", tier: 0, tiers: 4, value: 9, next: 10, toNext: 0.9, earnedAt: null });
  finish(state, 5, 1, at(10, 0));
  assert.equal(badge(state, "sessions").tier, 1);
  for (let i = 10; i < 24; i++) finish(state, Math.floor(i / 2) + 1, i % 2, at(20, 0) + i * 1000);
  const b = badge(state, "sessions");
  assert.deepEqual({ tier: b.tier, value: b.value, next: b.next, toNext: Math.round(b.toNext * 100) }, { tier: 1, value: 24, next: 25, toNext: 93 });
  finish(state, 13, 0, at(20, 0) + 99_000);
  assert.equal(badge(state, "sessions").tier, 2);
});

test("a Session saved with every set skipped earns no session badge progress", () => {
  const state = fixtureSnapshot();
  finish(state, 1, 0, at(0, 0)); lift(state, 60, 0);
  assert.equal(badge(state, "first-session").tier, 0);
});

test("perfect weeks: tier 1 at the first, tier 2 at 4", () => {
  const state = longBlock();
  fullWeek(state, 1, 5);
  assert.equal(badge(state, "perfect-weeks").tier, 1);
  fullWeek(state, 2, 4); fullWeek(state, 3, 3);
  assert.deepEqual([badge(state, "perfect-weeks").value, badge(state, "perfect-weeks").tier], [3, 1]);
  fullWeek(state, 4, 1); // a missed week between does not undo perfect weeks
  assert.deepEqual([badge(state, "perfect-weeks").value, badge(state, "perfect-weeks").tier], [4, 2]);
});

test("streak length counts the longest day streak, so a broken streak keeps its badge", () => {
  const state = longBlock();
  fullWeek(state, 1, 6);
  assert.equal(badge(state, "streak", at(5, 0), BEFORE_DAILY).tier, 0, "6 days is not a streak badge yet");
  fullWeek(state, 2, 5);
  assert.equal(badge(state, "streak", NOW, BEFORE_DAILY).tier, 1, "7 days");
  for (let w = 3; w <= 6; w++) fullWeek(state, w, 7 - w);
  assert.equal(badge(state, "streak", NOW, BEFORE_DAILY).tier, 2, "30 days");
  const kept = badge(state, "streak", NOW, BEFORE_DAILY).value;
  assert.ok(kept >= 30);
  // Weeks of nothing after it: the streak breaks once the passes run out, the badge stays.
  assert.equal(badge(state, "streak", at(-4, 0), BEFORE_DAILY).tier, 2);
});

test("personal bests: tier 1 at the first beaten best, tier 2 at 10", () => {
  const state = longBlock();
  for (let w = 1; w <= 10; w++) { finish(state, w, 0, at(12 - w, 0)); lift(state, 50 + w); }
  assert.deepEqual([badge(state, "personal-bests").value, badge(state, "personal-bests").tier], [9, 1]);
  finish(state, 11, 0, at(1, 0)); lift(state, 60); // equal to the best is not a new best
  assert.equal(badge(state, "personal-bests").value, 9);
  finish(state, 12, 0, at(0, 0)); lift(state, 61);
  assert.deepEqual([badge(state, "personal-bests").value, badge(state, "personal-bests").tier], [10, 2]);
});

test("a finished Mesocycle and a finished Deload each earn their badge only once every Session is done", () => {
  const state = fixtureSnapshot(); // 4 weeks, week 4 is the Deload
  fullWeek(state, 1, 4); fullWeek(state, 2, 3); fullWeek(state, 3, 2); finish(state, 4, 0, at(1, 1));
  assert.equal(badge(state, "mesocycles").tier, 0);
  assert.equal(badge(state, "deloads").tier, 0);
  finish(state, 4, 1, at(1, 3));
  assert.deepEqual([badge(state, "mesocycles").tier, badge(state, "deloads").tier], [1, 1]);
  assert.equal(badge(state, "mesocycles").next, 3);
});

test("every muscle trained: a calendar week with a logged set for every muscle group", () => {
  const state = longBlock();
  const muscles = ALL_MUSCLE_GROUPS.map(m => EXERCISE_DATABASE.find(e => e.primaryMuscle === m)!.id);
  finish(state, 1, 0, at(1, 0));
  const record = state.mesocycles[0].completedWorkouts!.at(-1)!;
  record.exercises = muscles.slice(0, -1).map(exerciseId => ({ exerciseId, targetSets: 1, targetReps: 10, sets: [{ weight: 20, reps: 10, completed: true }] }));
  assert.equal(badge(state, "every-muscle").tier, 0, "one muscle short");
  finish(state, 1, 1, at(1, 2)); // same calendar week, a different Session trains the last muscle
  state.mesocycles[0].completedWorkouts!.at(-1)!.exercises = [{ exerciseId: muscles.at(-1)!, targetSets: 1, targetReps: 10, sets: [{ weight: 20, reps: 10, completed: true }] }];
  assert.deepEqual([badge(state, "every-muscle").value, badge(state, "every-muscle").tier], [1, 1]);
});

test("comeback: a Session after a break of 14 days or more, not 13", () => {
  const state = longBlock(), day = 864e5, later = at(0, 0) + 60 * day;
  finish(state, 1, 0, at(6, 0));
  finish(state, 1, 1, at(4, 1)); // 15 days later
  assert.equal(badge(state, "comeback", later).value, 1);
  finish(state, 2, 0, at(4, 1) + 13 * day);
  assert.equal(badge(state, "comeback", later).value, 1, "13 days is not a break");
  finish(state, 2, 1, at(4, 1) + 27 * day); // 14 days after the last
  assert.deepEqual([badge(state, "comeback", later).value, badge(state, "comeback", later).tier], [2, 1]);
});

test("records: the heaviest logged weight with its lift and reps", () => {
  const state = longBlock();
  assert.equal(progressFor(state, NOW).records.heaviestLift, null);
  finish(state, 1, 0, at(1, 0)); lift(state, 100, 5);
  finish(state, 1, 1, at(1, 2)); lift(state, 80, 8);
  assert.deepEqual(progressFor(state, NOW).records.heaviestLift, { exerciseId: "bb-flat-bench", weight: 100, reps: 5 });
});

test("progressDelta lists each badge that reached a new tier, once, at its highest new tier", () => {
  const state = fixtureSnapshot();
  const before = progressFor(state, NOW);
  fullWeek(state, 1, 0);
  const after = progressFor(state, NOW);
  assert.deepEqual(progressDelta(before, after).badges, [{ id: "first-session", tier: 1 }, { id: "perfect-weeks", tier: 1 }]);
  assert.deepEqual(progressDelta(after, after).badges, []);
});

test("badge unlocks join the celebration chain after the streak, keyed badge:<id>:<tier>, and never twice", () => {
  const state = fixtureSnapshot();
  const before = progressFor(state, NOW);
  fullWeek(state, 1, 0);
  const after = progressFor(state, NOW);
  const input = { sessionId: "s1", sets: 2, delta: progressDelta(before, after), after };
  const chain = celebrationChain(input, EMPTY_PROGRESS_SEEN);
  assert.deepEqual(chain.map(c => c.id), ["session:s1", `streak:${dayKey(at(0, 3))}`, "badge:first-session:1", "badge:perfect-weeks:1"]);
  const badgeStep = chain[2];
  assert.ok(badgeStep.kind === "badge" && badgeStep.badge === "first-session" && badgeStep.tier === 1);
  const seen = { ...EMPTY_PROGRESS_SEEN, claimed: ["badge:first-session:1"] };
  assert.deepEqual(celebrationChain(input, seen).filter(c => c.kind === "badge").map(c => c.id), ["badge:perfect-weeks:1"]);
});

test("each earned badge knows when it was earned: the Session that crossed its current tier", () => {
  const state = longBlock();
  for (let i = 0; i < 12; i++) finish(state, Math.floor(i / 2) + 1, i % 2, at(20 - i, 0));
  const sessions = badge(state, "sessions");
  assert.equal(sessions.tier, 1);
  assert.equal(sessions.earnedAt, at(11, 0), "the tenth Session");
  assert.equal(badge(state, "first-session").earnedAt, at(20, 0));
  assert.equal(badge(state, "mesocycles").earnedAt, null, "locked badges have no date");
});

test("the streak badge date is the Session on which the streak reached its tier, not a later one", () => {
  const state = longBlock();
  fullWeek(state, 1, 6); fullWeek(state, 2, 5);
  fullWeek(state, 3, 0);
  assert.equal(badge(state, "streak").earnedAt, at(5, 1), "day 8, the first Session after 7 days");
});

test("every badge has a line about what the lifter did, never an instruction", () => {
  assert.equal(badgeDef("sessions").earnedLine(10), "You finished 10 sessions.");
  assert.equal(badgeDef("first-session").earnedLine(1), "You finished your first session.");
  for (const def of BADGES) for (const n of def.thresholds) assert.match(def.earnedLine(n), /^You /);
});

test("a badge celebration carries the date it was earned", () => {
  const state = fixtureSnapshot();
  const before = progressFor(state, NOW);
  finish(state, 1, 0, at(0, 0));
  const after = progressFor(state, NOW);
  const step = celebrationChain({ sessionId: "s1", sets: 1, delta: progressDelta(before, after), after }, EMPTY_PROGRESS_SEEN)
    .find(c => c.kind === "badge");
  assert.ok(step && step.kind === "badge");
  assert.equal(step.earnedAt, at(0, 0));
});
