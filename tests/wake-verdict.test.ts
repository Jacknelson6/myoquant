import assert from "node:assert/strict";
import test from "node:test";
import { buildWakeCheckRequest, parseWakeVerdict } from "../src/lib/wake/verdict.ts";

const answers = (matches: number, screen: number, why: string) =>
  ({ answers: { matches: { type: "noul", noul: matches, confidence: 0.9 }, screen: { type: "noul", noul: screen, confidence: 0.9 }, why: { type: "choice", choice: why, confidence: 0.9 } } });

test("request carries the target text, the image and three questions", () => {
  const body = buildWakeCheckRequest("a cup of coffee", "data:image/jpeg;base64,AAAA") as { model: string; state: unknown[]; questions: Record<string, { type: string }> };
  assert.equal(body.model, "typesafe/jev-1.14");
  assert.match(String(body.state[0]), /a cup of coffee/);
  assert.deepEqual(body.state[1], { type: "image_url", image_url: { url: "data:image/jpeg;base64,AAAA" } });
  assert.deepEqual(Object.fromEntries(Object.entries(body.questions).map(([k, q]) => [k, q.type])), { matches: "noul", screen: "noul", why: "choice" });
});

test("approves a clear match that is not a screen", () => {
  assert.deepEqual(parseWakeVerdict(answers(0.93, 0.04, "shows_target")), { approved: true, reason: "Got it. You're up.", score: 0.93 });
});

test("rejects with a reason drawn from the why answer", () => {
  assert.equal(parseWakeVerdict(answers(0.2, 0.1, "different_object"))?.reason, "That's not it. Find the real thing.");
  assert.equal(parseWakeVerdict(answers(0.95, 0.8, "screen_or_print"))?.approved, false);
  assert.equal(parseWakeVerdict(answers(0.95, 0.8, "shows_target"))?.reason, "Photos of screens or prints don't count.");
  assert.equal(parseWakeVerdict(answers(0.5, 0.1, "too_dark_or_blurry"))?.reason, "Too dark or blurry. Turn a light on and retry.");
  assert.equal(parseWakeVerdict(answers(0.6, 0.1, "shows_target"))?.reason, "Couldn't make it out. Get closer and retry.");
});

test("refusals, missing answers and junk return null, which means try again", () => {
  assert.equal(parseWakeVerdict({ answers: { matches: { type: "refusal" } } }), null);
  assert.equal(parseWakeVerdict({}), null);
  assert.equal(parseWakeVerdict(null), null);
  assert.equal(parseWakeVerdict({ answers: { matches: { noul: 2 }, screen: { noul: 0 }, why: { choice: "x" } } }), null);
});

test("why is optional: a missing or refused why still decides on matches and screen, with a default reason", () => {
  const two = (matches: number, screen: number, why?: unknown) =>
    ({ answers: { matches: { type: "noul", noul: matches }, screen: { type: "noul", noul: screen }, ...(why === undefined ? {} : { why }) } });
  assert.deepEqual(parseWakeVerdict(two(0.93, 0.04)), { approved: true, reason: "Got it. You're up.", score: 0.93 });
  assert.deepEqual(parseWakeVerdict(two(0.93, 0.04, { type: "refusal" })), { approved: true, reason: "Got it. You're up.", score: 0.93 });
  assert.equal(parseWakeVerdict(two(0.2, 0.04))?.reason, "Couldn't make it out. Get closer and retry.");
  assert.equal(parseWakeVerdict(two(0.2, 0.04, { type: "refusal" }))?.reason, "Couldn't make it out. Get closer and retry.");
  assert.equal(parseWakeVerdict(two(0.93, 0.9))?.reason, "Photos of screens or prints don't count.");
  assert.equal(parseWakeVerdict({ answers: { matches: { noul: 0.9 }, screen: { type: "refusal" } } }), null, "a refused screen is still try again");
});

test("an inherited property name is not a reason key", () => {
  for (const why of ["constructor", "toString", "__proto__", "hasOwnProperty"]) {
    assert.equal(parseWakeVerdict(answers(0.2, 0.1, why))?.reason, "Couldn't make it out. Get closer and retry.", why);
  }
});
