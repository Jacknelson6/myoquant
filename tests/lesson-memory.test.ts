import assert from "node:assert/strict";
import test from "node:test";
import { clearLessonMemory, lessonMemory } from "../src/lib/progress/lesson-memory.ts";

/** A sessionStorage stand-in that outlives one "page": a reload reads the same map. */
function fakeStorage() {
  const map = new Map<string, string>();
  return { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v), removeItem: (k: string) => void map.delete(k), map };
}

test("the Lesson a Session showed survives a reload, so the Session never gets a second one", () => {
  const store = fakeStorage();
  lessonMemory(store).remember("workout-a:1", "reps-left");
  const afterReload = lessonMemory(store);
  assert.equal(afterReload.shown("workout-a:1"), "reps-left");
  assert.equal(afterReload.shown("workout-b:1"), undefined);
});

test("a dismissed bubble stays dismissed after a reload", () => {
  const store = fakeStorage();
  lessonMemory(store).dismiss("workout-a:1");
  assert.equal(lessonMemory(store).dismissed("workout-a:1"), true);
  assert.equal(lessonMemory(store).dismissed("workout-b:1"), false);
});

test("malformed or missing storage reads as nothing shown", () => {
  const store = fakeStorage();
  store.setItem("myoquant-trainer-lessons", "{not json");
  assert.equal(lessonMemory(store).shown("workout-a:1"), undefined);
  assert.equal(lessonMemory(null).shown("workout-a:1"), undefined);
  lessonMemory(null).remember("x", "deload");
});

test("clearing forgets every Session's Lesson", () => {
  const store = fakeStorage();
  lessonMemory(store).remember("workout-a:1", "reps-left");
  clearLessonMemory(store);
  assert.equal(lessonMemory(store).shown("workout-a:1"), undefined);
});
