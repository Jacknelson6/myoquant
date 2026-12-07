import assert from "node:assert/strict";
import test from "node:test";
import { celebrationChain, dayKey, PENDING_WINDOW_MS, pendingCelebrations } from "../src/lib/progress/celebrations.ts";
import { EMPTY_PROGRESS_SEEN, mergeProgressSeen, progressSeenFrom } from "../src/lib/progress/seen.ts";
import { progressDelta, progressFor } from "../src/lib/progress/engine.ts";
import type { Progress, ProgressDelta } from "../src/lib/progress/engine.ts";
import { completeSlot, fixtureSnapshot, NOW } from "./fixtures.ts";

const noXp = { session: 0, hardSet: 0, personalBest: 0, perfectWeek: 0, finishedDeload: 0, finishedMesocycle: 0, lesson: 0, restCheckin: 0 };
const WEEK = Date.UTC(2026, 10, 30);

function after(streakCurrent: number): Progress {
  return {
    streak: { current: streakCurrent, longest: streakCurrent, passes: 0, towardPass: streakCurrent, weekDots: [], lastTrained: WEEK, toExplain: null,
      weeks: [{ start: WEEK - 7 * 864e5, status: "perfect", earnedPass: false }, { start: WEEK, status: "perfect", earnedPass: false }] },
    xp: { total: 400, level: 2, intoLevel: 100, toNextLevel: 300, bySource: noXp },
    lessonsDue: [],
    badges: [], records: { heaviestLift: null },
  };
}

function delta(over: Partial<ProgressDelta> = {}): ProgressDelta {
  return {
    xp: { gained: 85, bySource: { ...noXp, session: 50, hardSet: 10, personalBest: 25 } },
    level: null,
    streak: { from: 2, to: 2, extended: false, passesEarned: 0 },
    badges: [],
    ...over,
  };
}

test("a plain session gives one summary screen with XP, sets and personal bests", () => {
  const chain = celebrationChain({ sessionId: "s1", delta: delta(), after: after(2), sets: 12 }, EMPTY_PROGRESS_SEEN);
  assert.deepEqual(chain.map(c => c.kind), ["summary"]);
  const [summary] = chain;
  assert.ok(summary.kind === "summary");
  assert.deepEqual({ id: summary.id, xp: summary.xp, sets: summary.sets, personalBests: summary.personalBests },
    { id: "session:s1", xp: 85, sets: 12, personalBests: 1 });
  assert.equal(summary.xpBefore, 400 - 85);
});

test("a grown streak and a crossed level follow the summary, in that order", () => {
  const chain = celebrationChain({ sessionId: "s1", sets: 8, after: after(3),
    delta: delta({ level: { from: 1, to: 2 }, streak: { from: 2, to: 3, extended: true, passesEarned: 0 } }) }, EMPTY_PROGRESS_SEEN);
  assert.deepEqual(chain.map(c => `${c.kind}:${c.id}`), ["summary:session:s1", `streak:streak:${dayKey(WEEK)}`, "level:level:2"]);
});

test("celebrations already claimed, on this device or another, are left out", () => {
  const seen = { ...EMPTY_PROGRESS_SEEN, claimed: ["level:2", `streak:${dayKey(WEEK)}`] };
  const chain = celebrationChain({ sessionId: "s1", sets: 8, after: after(3),
    delta: delta({ level: { from: 1, to: 2 }, streak: { from: 2, to: 3, extended: true, passesEarned: 0 } }) }, seen);
  assert.deepEqual(chain.map(c => c.kind), ["summary"]);
});

test("the chain is built from a real before and after", () => {
  const state = fixtureSnapshot();
  const before = progressFor(state, NOW);
  completeSlot(state, 1, 0);
  const now = progressFor(state, NOW);
  const chain = celebrationChain({ sessionId: "x", sets: 4, delta: progressDelta(before, now), after: now }, EMPTY_PROGRESS_SEEN);
  assert.equal(chain[0].kind, "summary");
  assert.ok(chain[0].kind === "summary" && chain[0].xp > 0);
});

test("merging two devices' seen state unions every id list and keeps the later tips choice", () => {
  const a = { claimed: ["level:2", "session:a"], lessons: ["reps-left"], opened: [], insights: ["pb:bench:1"], learned: ["keep-grow"], tips: { on: false, at: 10 } };
  const b = { claimed: ["session:b", "level:2"], lessons: ["deload"], opened: ["guidebook"], insights: ["deload:m:w4", "pb:bench:1"], learned: ["deload", "keep-grow"], tips: { on: true, at: 5 } };
  assert.deepEqual(mergeProgressSeen(a, b), {
    claimed: ["level:2", "session:a", "session:b"], lessons: ["reps-left", "deload"], opened: ["guidebook"],
    insights: ["pb:bench:1", "deload:m:w4"], learned: ["keep-grow", "deload"], tips: { on: false, at: 10 },
  });
});

test("a missing or malformed cloud value reads as nothing seen, tips on", () => {
  for (const raw of [null, undefined, "x", [], { claimed: "nope", lessons: [1, "ok"], tips: { on: "yes" } }]) {
    const seen = progressSeenFrom(raw);
    assert.deepEqual(seen.claimed, []);
    assert.deepEqual(seen.insights, []);
    assert.deepEqual(seen.learned, []);
    assert.equal(seen.tips.on, true);
  }
  assert.deepEqual(progressSeenFrom({ lessons: [1, "ok"] }).lessons, ["ok"]);
});

/** Finish slot `slot` of week `week` at `t` and return its history id. */
function finishAt(state: ReturnType<typeof fixtureSnapshot>, week: number, slot: number, t: number): string {
  completeSlot(state, week, slot);
  const record = state.mesocycles[0].completedWorkouts!.at(-1)!;
  record.completedAt = t;
  return `${record.workoutId}-${t}`;
}

test("on app open, the latest Session's unclaimed celebrations come back, built from a real before and after", () => {
  const state = fixtureSnapshot();
  const id = finishAt(state, 1, 0, NOW - 3600_000);
  const chain = pendingCelebrations(state, NOW, EMPTY_PROGRESS_SEEN);
  assert.equal(chain[0].id, `session:${id}`);
  assert.ok(chain[0].kind === "summary" && chain[0].xp > 0 && chain[0].sets === 1);
  assert.ok(chain.some(c => c.id === "badge:first-session:1"));
});

test("claimed steps stay claimed on reopen; only the unclaimed rest shows", () => {
  const state = fixtureSnapshot();
  const id = finishAt(state, 1, 0, NOW - 3600_000);
  const seen = { ...EMPTY_PROGRESS_SEEN, claimed: [`session:${id}`] };
  const chain = pendingCelebrations(state, NOW, seen);
  assert.deepEqual(chain.map(c => c.kind), ["streak", "badge"], "a first training day starts a 1 day streak");
  const all = { ...EMPTY_PROGRESS_SEEN, claimed: [`session:${id}`, `streak:${dayKey(NOW - 3600_000)}`, "badge:first-session:1"] };
  assert.deepEqual(pendingCelebrations(state, NOW, all), []);
});

test("old history never floods: only the latest Session counts, and only inside the pending window", () => {
  const state = fixtureSnapshot();
  finishAt(state, 1, 0, NOW - 10 * 864e5);
  finishAt(state, 1, 1, NOW - PENDING_WINDOW_MS - 1000);
  assert.deepEqual(pendingCelebrations(state, NOW, EMPTY_PROGRESS_SEEN), [], "nothing for a Session older than the window");
  const id = finishAt(state, 2, 0, NOW - 1000);
  const chain = pendingCelebrations(state, NOW, EMPTY_PROGRESS_SEEN);
  assert.equal(chain[0].id, `session:${id}`);
  assert.ok(chain.every(c => c.kind !== "badge" || c.id !== "badge:first-session:1"), "earlier Sessions' badges are not replayed");
});

test("nothing pending with no history, or while a Workout is in progress", () => {
  assert.deepEqual(pendingCelebrations(fixtureSnapshot(), NOW, EMPTY_PROGRESS_SEEN), []);
  const state = fixtureSnapshot();
  finishAt(state, 1, 0, NOW - 1000);
  state.preferences.activeWorkout = structuredClone(state.mesocycles[0].workouts[1]);
  assert.deepEqual(pendingCelebrations(state, NOW, EMPTY_PROGRESS_SEEN), []);
});
