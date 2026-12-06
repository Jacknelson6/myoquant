import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, statSync } from "node:fs";
import { join } from "node:path";
import { CONCEPT_ICON, conceptIcon, ICON_NAMES, iconSrc, LESSON_ICON, lessonIcon, UNIT_ICON, unitIcon } from "../src/lib/progress/icons.ts";
import { LEARN_UNITS, LESSONS } from "../src/lib/progress/learn.ts";
import { CURRICULUM } from "../src/lib/progress/curriculum.ts";

test("every ember icon has a small webp in public/art/icons", () => {
  for (const name of ICON_NAMES) {
    const file = join("public", iconSrc(name));
    assert.ok(existsSync(file), `${file} is missing`);
    assert.ok(statSync(file).size < 60 * 1024, `${file} is over 60KB`);
  }
});

test("every Learn unit and lesson has its own icon", () => {
  for (const u of LEARN_UNITS) assert.ok(u.id in UNIT_ICON, `unit ${u.id} has no icon`);
  for (const l of LESSONS) assert.ok(l.id in LESSON_ICON, `lesson ${l.id} has no icon`);
  assert.equal(Object.keys(LESSON_ICON).length, LESSONS.length, "no icons for lessons that do not exist");
});

test("unknown units and lessons fall back to the Learn book", () => {
  assert.equal(unitIcon("nope"), "learn");
  assert.equal(lessonIcon("nope"), "learn");
  assert.equal(lessonIcon("deload"), "deload");
});

test("every pop-up tip concept has its own icon", () => {
  for (const c of CURRICULUM) assert.ok(c.id in CONCEPT_ICON, `concept ${c.id} has no icon`);
  assert.equal(conceptIcon("nope"), "learn");
});
