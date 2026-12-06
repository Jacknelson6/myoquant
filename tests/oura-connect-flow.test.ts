// The Oura connect sheet can always be left: every exit path ends with the sheet closed and nothing changed, and
// only a finished connect or an Oura error is worth telling the lifter about.
import assert from "node:assert/strict";
import { test } from "node:test";
import { CONNECT_IDLE, connectReducer, readConnectReturn, type ConnectEvent, type ConnectState } from "../src/lib/wearables/connect-flow.ts";

const run = (...events: ConnectEvent[]): ConnectState => events.reduce(connectReducer, CONNECT_IDLE);

test("the sheet closes from every state, including mid-start", () => {
  assert.deepEqual(run({ type: "open" }, { type: "close" }), CONNECT_IDLE, "close before continuing");
  assert.deepEqual(run({ type: "open" }, { type: "start" }, { type: "close" }), CONNECT_IDLE, "close while waiting for Oura's address");
  assert.deepEqual(run({ type: "open" }, { type: "start" }, { type: "failed", error: "x" }, { type: "close" }), CONNECT_IDLE, "close after a failed start");
});

test("back from Oura's page with the browser's Back button unlocks the restored sheet", () => {
  // This was the lock: the restored page kept the sheet open and busy, with Cancel and close disabled.
  assert.deepEqual(run({ type: "open" }, { type: "start" }, { type: "returned" }), CONNECT_IDLE);
});

test("being shown again only resets a sheet that was leaving, never an idle one", () => {
  assert.deepEqual(run({ type: "open" }, { type: "returned" }), { open: true, busy: false, error: null });
  assert.deepEqual(run({ type: "returned" }), CONNECT_IDLE);
});

test("a failed start keeps the sheet open with the error, and a retry clears it", () => {
  const failed = run({ type: "open" }, { type: "start" }, { type: "failed", error: "Couldn't reach Oura." });
  assert.deepEqual(failed, { open: true, busy: false, error: "Couldn't reach Oura." });
  assert.deepEqual(connectReducer(failed, { type: "start" }), { open: true, busy: true, error: null });
});

test("stray events change nothing", () => {
  assert.deepEqual(run({ type: "start" }), CONNECT_IDLE, "start with the sheet closed");
  assert.deepEqual(run({ type: "failed", error: "late" }), CONNECT_IDLE, "a failure after the lifter closed the sheet");
  assert.deepEqual(run({ type: "open" }, { type: "start" }, { type: "start" }), { open: true, busy: true, error: null }, "double tap");
  assert.deepEqual(run({ type: "open" }, { type: "close" }, { type: "failed", error: "late" }), CONNECT_IDLE);
});

test("reading Oura's return: complete, cancel, error or nothing", () => {
  const read = (q: string) => readConnectReturn(new URLSearchParams(q));
  assert.deepEqual(read("oura_code=abc&oura_state=s1"), { kind: "complete", code: "abc", state: "s1" });
  assert.deepEqual(read("oura=cancelled"), { kind: "cancelled" });
  assert.deepEqual(read("oura=error"), { kind: "error" });
  assert.deepEqual(read("oura_code=abc"), { kind: "cancelled" }, "a code without its state is a quiet cancel");
  assert.deepEqual(read("oura=whatever"), { kind: "cancelled" });
  assert.deepEqual(read(""), { kind: "none" });
  assert.deepEqual(read("tab=look"), { kind: "none" });
});
