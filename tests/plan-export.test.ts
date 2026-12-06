import assert from "node:assert/strict";
import test from "node:test";
import { newShareSlug, parsePlanSnapshot, planFileName, planMarkdown, planPrintHtml, planSnapshot } from "../src/lib/plan-export.ts";
import { getExerciseById } from "../src/lib/exercises.ts";
import { fixtureMesocycle } from "./fixtures.ts";

test("a snapshot names exercises, keeps sets x reps and weekly volume, and survives a JSON round trip", () => {
  const meso = fixtureMesocycle();
  const snap = planSnapshot(meso, getExerciseById);
  assert.equal(snap.name, meso.name);
  assert.equal(snap.workouts.length, meso.workouts.length);
  assert.ok(snap.workouts[0].exercises.every((e) => e.name && e.name !== "Exercise" && e.sets >= 0));
  assert.ok(snap.volume.every((v) => v.sets.length === meso.durationWeeks));
  assert.deepEqual(parsePlanSnapshot(JSON.parse(JSON.stringify(snap))), snap);
  assert.equal(parsePlanSnapshot({ v: 2 }), null);
});

test("markdown and print html carry the plan, and html escapes names", () => {
  const snap = { ...planSnapshot(fixtureMesocycle(), getExerciseById), name: "<b>Block</b>" };
  const md = planMarkdown(snap);
  assert.match(md, /^# <b>Block<\/b>/);
  assert.match(md, /## Weekly sets per muscle/);
  const html = planPrintHtml(snap);
  assert.ok(html.includes("&lt;b&gt;Block&lt;/b&gt;") && !html.includes("<b>Block</b>"));
  assert.equal(planFileName("Four-week block!"), "four-week-block");
  assert.match(newShareSlug(), /^[A-Za-z0-9]{12}$/);
});
