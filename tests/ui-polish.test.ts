import test from "node:test";
import assert from "node:assert/strict";
import { toastDuration, showOneToast, localDayKey, createHoldRepeater } from "../src/lib/ui-polish";

test("toastDuration: errors linger about 6s, undo 10s, success 3s, explicit wins", () => {
  assert.equal(toastDuration("error"), 6000);
  assert.equal(toastDuration("undo"), 10000);
  assert.equal(toastDuration("success"), 3000);
  assert.equal(toastDuration("error", 1234), 1234);
});

test("localDayKey changes when the local date rolls over", () => {
  assert.equal(localDayKey(new Date(2026, 11, 5, 23, 59)), "2026-12-05");
  assert.equal(localDayKey(new Date(2026, 11, 6, 0, 1)), "2026-12-06");
});

test("hold repeater steps once on press, then repeats after the delay until released", () => {
  const timers = new Map<number, { fn: () => void; ms: number }>();
  let next = 1;
  const setT = (fn: () => void, ms: number) => { const id = next++; timers.set(id, { fn: () => { timers.delete(id); fn(); }, ms }); return id; };
  const clearT = (id: number) => { timers.delete(id); };
  let steps = 0;
  const hold = createHoldRepeater(() => { steps++; }, { delayMs: 400, intervalMs: 100, setTimer: setT, clearTimer: clearT });

  hold.start();
  assert.equal(steps, 1);
  const first = [...timers.values()][0];
  assert.equal(first.ms, 400);
  first.fn();
  assert.equal(steps, 2);
  const second = [...timers.values()].at(-1)!;
  assert.equal(second.ms, 100);
  second.fn();
  assert.equal(steps, 3);
  hold.stop();
  assert.equal(timers.size, 0);
});

test("only one toast shows at a time: the newest replaces the rest", () => {
  const a = { id: "a" }, b = { id: "b" };
  assert.deepEqual(showOneToast([], a), [a]);
  assert.deepEqual(showOneToast([a], b), [b]);
});
