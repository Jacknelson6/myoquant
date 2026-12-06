import assert from "node:assert/strict";
import test from "node:test";
import { levelFor, levelStart, progressDelta, progressFor } from "../src/lib/progress/engine.ts";
import { lookFor, UNLOCKS, unlocksFor } from "../src/lib/progress/unlocks.ts";
import { EMPTY_PROGRESS_SEEN, mergeProgressSeen, progressSeenFrom } from "../src/lib/progress/seen.ts";
import { celebrationChain } from "../src/lib/progress/celebrations.ts";
import { completeSlot, fixtureSnapshot, NOW } from "./fixtures.ts";

test("levelStart is the XP total where a level begins", () => {
  assert.equal(levelStart(1), 0);
  assert.equal(levelStart(2), 300);
  assert.equal(levelStart(3), 700);
  for (const level of [2, 5, 9]) assert.equal(levelFor(levelStart(level)).level, level);
  assert.equal(levelFor(levelStart(4) - 1).level, 3);
});

test("unlocks are cosmetic only: accent themes and trainer outfits, with the defaults at level 1", () => {
  assert.ok(UNLOCKS.every(u => u.kind === "theme" || u.kind === "outfit"));
  assert.ok(UNLOCKS.some(u => u.kind === "theme" && u.level === 1));
  assert.ok(UNLOCKS.some(u => u.kind === "outfit" && u.level === 1));
  assert.ok(UNLOCKS.some(u => u.kind === "theme" && u.level > 1));
  assert.ok(UNLOCKS.some(u => u.kind === "outfit" && u.level > 1));
  assert.equal(new Set(UNLOCKS.map(u => u.id)).size, UNLOCKS.length);
  assert.deepEqual(UNLOCKS.map(u => u.level), [...UNLOCKS.map(u => u.level)].sort((a, b) => a - b), "listed in level order");
});

test("a level unlocks everything at or below it, and nothing above it", () => {
  for (const level of [1, 2, 3, 5, 8, 20]) {
    const { earned } = unlocksFor(levelFor(levelStart(level)));
    assert.deepEqual(earned, UNLOCKS.filter(u => u.level <= level).map(u => u.id), `level ${level}`);
  }
});

test("the next unlock and progress toward it come from the XP total", () => {
  const first = UNLOCKS.find(u => u.level > 1)!;
  const fresh = unlocksFor(levelFor(0));
  assert.equal(fresh.next?.unlock.id, first.id);
  assert.equal(fresh.next?.xpToGo, levelStart(first.level));
  assert.equal(fresh.next?.fraction, 0);

  const halfway = unlocksFor(levelFor(levelStart(first.level) / 2));
  assert.equal(halfway.next?.fraction, 0.5);

  const just = unlocksFor(levelFor(levelStart(first.level)));
  assert.ok(just.earned.includes(first.id));
  const second = UNLOCKS.find(u => u.level > first.level)!;
  assert.equal(just.next?.unlock.id, second.id);
  assert.equal(just.next?.xpToGo, levelStart(second.level) - levelStart(first.level));
  assert.equal(just.next?.fraction, 0);
});

test("past the last unlock there is no next unlock", () => {
  const top = Math.max(...UNLOCKS.map(u => u.level));
  const done = unlocksFor(levelFor(levelStart(top + 3)));
  assert.equal(done.next, null);
  assert.equal(done.earned.length, UNLOCKS.length);
});

test("progressFor carries unlocks and keeps its existing shape", () => {
  const p = progressFor(fixtureSnapshot(), NOW);
  assert.ok(p.streak && p.xp && Array.isArray(p.lessonsDue));
  assert.deepEqual(p.unlocks, unlocksFor(p.xp));
});

test("progressDelta lists the unlocks a Session earned", () => {
  const before = progressFor(fixtureSnapshot(), NOW);
  const after = { ...before, xp: { ...before.xp, ...levelFor(levelStart(3)) } };
  after.unlocks = unlocksFor(after.xp);
  const delta = progressDelta(before, after);
  assert.deepEqual(delta.unlocks, UNLOCKS.filter(u => u.level > 1 && u.level <= 3).map(u => u.id));
  assert.deepEqual(progressDelta(before, before).unlocks, []);
});

test("the level celebration names what it unlocked", () => {
  const before = progressFor(fixtureSnapshot(), NOW);
  const after = { ...before, xp: { ...before.xp, ...levelFor(levelStart(2)) } };
  after.unlocks = unlocksFor(after.xp);
  const chain = celebrationChain({ sessionId: "s1", delta: progressDelta(before, after), after, sets: 3 }, EMPTY_PROGRESS_SEEN);
  const level = chain.find(c => c.kind === "level");
  assert.ok(level && level.kind === "level");
  assert.deepEqual(level.unlocks, UNLOCKS.filter(u => u.level === 2).map(u => u.id));
});

test("the chosen look applies only when unlocked; otherwise the defaults show", () => {
  const theme = UNLOCKS.find(u => u.kind === "theme" && u.level > 1)!;
  const outfit = UNLOCKS.find(u => u.kind === "outfit" && u.level > 1)!;
  const choice = { theme: theme.key, outfit: outfit.key };
  assert.deepEqual(lookFor(choice, 1), { theme: "mono", outfit: "classic" });
  assert.deepEqual(lookFor(choice, 99), { theme: theme.key, outfit: outfit.key });
  assert.deepEqual(lookFor({ theme: "nope", outfit: "nope" }, 99), { theme: "mono", outfit: "classic" });
});

test("no training feature is gated by level: a level 1 lifter can still start and finish a Session", () => {
  const state = fixtureSnapshot();
  assert.equal(progressFor(state, NOW).xp.level, 1);
  completeSlot(state, 1, 0);
  assert.equal(state.mesocycles[0].completedWorkouts!.length, 1);
});

test("the chosen look is stored in progressSeen and the later choice wins across devices", () => {
  assert.deepEqual(EMPTY_PROGRESS_SEEN.look, { theme: "mono", outfit: "classic", at: 0 });
  assert.deepEqual(progressSeenFrom({ look: { theme: "teal", outfit: "belt", at: 5 } }).look, { theme: "teal", outfit: "belt", at: 5 });
  assert.deepEqual(progressSeenFrom({ look: "junk" }).look, EMPTY_PROGRESS_SEEN.look);
  const a = { ...EMPTY_PROGRESS_SEEN, look: { theme: "teal", outfit: "classic", at: 10 } };
  const b = { ...EMPTY_PROGRESS_SEEN, look: { theme: "amber", outfit: "belt", at: 20 } };
  assert.deepEqual(mergeProgressSeen(a, b).look, b.look);
  assert.deepEqual(mergeProgressSeen(b, a).look, b.look);
});
