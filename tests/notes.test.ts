import assert from "node:assert/strict";
import test from "node:test";
import {
  NOTE_LOCATION_MIN_CONFIDENCE, NOTE_MAX_CHARS, NOTE_PAIN_THRESHOLD,
  buildNoteCheckRequest, parseNoteCheckResponse, shouldCheckNote,
} from "../src/lib/notes/flags.ts";
import { ALL_MUSCLE_GROUPS } from "../src/lib/training/types.ts";

const answers = (noul: number, choice: string, confidence = 0.9) => ({
  answers: { pain: { type: "noul", noul }, where: { type: "choice", choice, confidence, probabilities: { [choice]: confidence } } },
});

test("shouldCheckNote needs 3 non-space characters", () => {
  assert.equal(shouldCheckNote(undefined), false);
  assert.equal(shouldCheckNote(""), false);
  assert.equal(shouldCheckNote("   ab   "), false);
  assert.equal(shouldCheckNote(" abc "), true);
  assert.equal(shouldCheckNote("knee hurt"), true);
});

test("request has the documented shape", () => {
  const req = buildNoteCheckRequest("  left knee hurt on squats  ", ["Quads", "Hamstrings"]);
  assert.equal(req.model, "jev-latest");
  assert.equal(req.state, "left knee hurt on squats");
  assert.deepEqual(Object.keys(req.questions), ["pain", "where"]);
  assert.equal(req.questions.pain.type, "noul");
  assert.equal(req.questions.where.type, "choice");
  assert.deepEqual(Object.keys(req.questions.where.criteria), ["Quads", "Hamstrings", "unclear"]);
  assert.match(req.questions.where.criteria.Quads, /^Quads:/);
  assert.equal(buildNoteCheckRequest("x y z", ["Chest"], "other").model, "other");
});

test("request truncates long notes and describes every muscle", () => {
  const req = buildNoteCheckRequest("a".repeat(NOTE_MAX_CHARS + 500), ALL_MUSCLE_GROUPS);
  assert.equal(req.state.length, NOTE_MAX_CHARS);
  assert.equal(Object.keys(req.questions.where.criteria).length, 11);
  for (const m of ALL_MUSCLE_GROUPS) assert.ok(req.questions.where.criteria[m].length > m.length);
});

test("parse returns a flag for high pain in a known muscle", () => {
  assert.deepEqual(parseNoteCheckResponse(answers(0.9, "Quads"), ["Quads", "Chest"]), [{ muscle: "Quads", kind: "pain", probability: 0.9 }]);
  assert.equal(parseNoteCheckResponse(answers(NOTE_PAIN_THRESHOLD, "Quads", NOTE_LOCATION_MIN_CONFIDENCE), ["Quads"]).length, 1);
});

test("parse returns nothing for low pain, unclear, low confidence, or unlisted muscle", () => {
  assert.deepEqual(parseNoteCheckResponse(answers(0.3, "Quads"), ["Quads"]), []);
  assert.deepEqual(parseNoteCheckResponse(answers(0.95, "unclear"), ["Quads"]), []);
  assert.deepEqual(parseNoteCheckResponse(answers(0.95, "Quads", 0.4), ["Quads"]), []);
  assert.deepEqual(parseNoteCheckResponse(answers(0.95, "Chest"), ["Quads"]), []);
});

test("parse never throws on garbage", () => {
  for (const raw of [undefined, null, 5, "x", [], {}, { answers: null }, { answers: {} }, { answers: { pain: { noul: "high" } } },
    { answers: { pain: { type: "noul", noul: 2 }, where: { choice: "Quads", confidence: 1 } } }]) {
    assert.deepEqual(parseNoteCheckResponse(raw, ["Quads"]), []);
  }
});
