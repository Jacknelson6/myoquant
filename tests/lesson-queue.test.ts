import assert from "node:assert/strict";
import test, { beforeEach } from "node:test";
import {
  activeLesson, closeActiveLesson, holdLessons, queuedLessons, queueLesson, resetLessonQueue,
} from "../src/lib/progress/lesson-queue.ts";

const tick = (ms = 5) => new Promise(r => setTimeout(r, ms));

beforeEach(() => resetLessonQueue());

test("a queued lesson opens at once when nothing else is on screen", () => {
  queueLesson("deload", 0);
  assert.equal(activeLesson(), "deload");
  assert.deepEqual(queuedLessons(), []);
});

test("only one drawer at a time: the next waits until the open one closes", async () => {
  queueLesson("deload", 0);
  queueLesson("check-in", 0);
  assert.equal(activeLesson(), "deload");
  assert.deepEqual(queuedLessons(), ["check-in"]);
  closeActiveLesson(1);
  assert.equal(activeLesson(), null);
  await tick();
  assert.equal(activeLesson(), "check-in");
});

test("an open sheet holds lessons back until it closes", async () => {
  const release = holdLessons();
  queueLesson("deload", 0);
  assert.equal(activeLesson(), null);
  release();
  release(); // releasing twice is harmless
  assert.equal(activeLesson(), null, "waits for the sheet to slide out");
  await tick(450);
  assert.equal(activeLesson(), "deload");
});

test("the same lesson is never queued twice", () => {
  const release = holdLessons();
  queueLesson("deload", 0);
  queueLesson("deload", 0);
  assert.deepEqual(queuedLessons(), ["deload"]);
  release();
});
