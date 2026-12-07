import assert from "node:assert/strict";
import test from "node:test";
import { filterLifts, liftSummaries, type LiftSession } from "../src/lib/lifts/summary.ts";
import {
  BANDS, bandFor, comparisonFor, comparisonState, expectedBands, liftKeyOf, percentileOf, toKg,
  type StandardsTable,
} from "../src/lib/lifts/standards.ts";
import { NOW } from "./fixtures.ts";

const DAY = 86_400_000;
const lookup = (id: string) => ({
  "bb-flat-bench": { name: "Barbell Bench Press", primaryMuscle: "Chest" },
  "bb-close-grip-bench": { name: "Close-Grip Bench Press", primaryMuscle: "Chest" },
  "lat-pulldown": { name: "Lat Pulldown", primaryMuscle: "Back" },
  "pull-up": { name: "Pull-Up", primaryMuscle: "Back" },
  "crème": { name: "Crème Curl", primaryMuscle: "Biceps" },
}[id]);

const set = (weight: number, reps: number, completed = true) => ({ weight, reps, completed });
const session = (daysAgo: number, exerciseId: string, sets: ReturnType<typeof set>[]): LiftSession =>
  ({ completedAt: NOW - daysAgo * DAY, exercises: [{ exerciseId, sets, targetSets: sets.length, targetReps: 10 }] });

test("lifts are summarized per exercise, newest first, with best estimated max and top set", () => {
  const lifts = liftSummaries([
    session(40, "bb-flat-bench", [set(100, 5), set(90, 8)]),
    session(10, "lat-pulldown", [set(60, 10)]),
    session(3, "bb-flat-bench", [set(102.5, 5), set(105, 1)]),
    session(1, "unknown-lift", [set(50, 5)]),
  ], lookup, NOW);
  assert.deepEqual(lifts.map(l => l.id), ["bb-flat-bench", "lat-pulldown"], "most recently trained first, unknown ids skipped");
  const bench = lifts[0];
  assert.equal(bench.sessions, 2);
  assert.equal(bench.muscle, "Chest");
  assert.equal(bench.history[1].topWeight, 105, "top set is the heaviest weight that session");
  assert.equal(bench.history[1].weight, 102.5, "session best is the set with the highest estimated max");
  assert.equal(bench.best.e1rm, 117.4, "102.5 x 5 by the app's Epley and Brzycki average");
  assert.deepEqual(bench.history.map(h => h.isBest), [true, true]);
});

test("skipped and unlogged sets never count", () => {
  const lifts = liftSummaries([session(2, "bb-flat-bench", [set(200, 0), set(80, 5, false)])], lookup, NOW);
  assert.equal(lifts.length, 0);
});

test("change over the last 4 weeks compares the best estimated max with the 4 weeks before", () => {
  const [bench] = liftSummaries([
    session(50, "bb-flat-bench", [set(100, 5)]),
    session(35, "bb-flat-bench", [set(100, 6)]),
    session(20, "bb-flat-bench", [set(105, 5)]),
    session(5, "bb-flat-bench", [set(102.5, 5)]),
  ], lookup, NOW);
  // Best in the last 28 days is 105x5 (120.3), best in the 28 days before is 100x6 (118.1).
  assert.equal(bench.change4w, 2.2);
  assert.deepEqual(bench.spark.length, 4);
});

test("change is null when either window is empty, and new lifts are marked", () => {
  const [fresh] = liftSummaries([session(3, "bb-flat-bench", [set(100, 5)])], lookup, NOW);
  assert.equal(fresh.change4w, null);
  assert.equal(fresh.isNew, true);
  const [stale] = liftSummaries([session(60, "bb-flat-bench", [set(100, 5)])], lookup, NOW);
  assert.equal(stale.change4w, null);
  assert.equal(stale.isNew, false);
});

test("bodyweight lifts track reps instead of an estimated max", () => {
  const [pull] = liftSummaries([
    session(40, "pull-up", [set(0, 8)]),
    session(5, "pull-up", [set(0, 11)]),
  ], lookup, NOW);
  assert.equal(pull.bodyweightOnly, true);
  assert.equal(pull.best.reps, 11);
  assert.equal(pull.change4w, 3);
  assert.deepEqual(pull.spark, [8, 11]);
});

test("the sparkline keeps the last 12 sessions", () => {
  const sessions = Array.from({ length: 20 }, (_, i) => session(60 - i, "bb-flat-bench", [set(80 + i, 5)]));
  const [bench] = liftSummaries(sessions, lookup, NOW);
  assert.equal(bench.spark.length, 12);
  assert.equal(bench.history.length, 20);
});

test("search matches name and muscle, ignores case, accents, hyphens and word order", () => {
  const lifts = liftSummaries([
    session(1, "bb-flat-bench", [set(100, 5)]),
    session(2, "bb-close-grip-bench", [set(80, 8)]),
    session(3, "lat-pulldown", [set(60, 10)]),
    session(4, "crème", [set(20, 10)]),
  ], lookup, NOW);
  const ids = (q: string) => filterLifts(lifts, q).map(l => l.id);
  assert.deepEqual(ids(""), ["bb-flat-bench", "bb-close-grip-bench", "lat-pulldown", "crème"]);
  assert.deepEqual(ids("  "), ids(""));
  assert.deepEqual(ids("BENCH"), ["bb-flat-bench", "bb-close-grip-bench"]);
  assert.deepEqual(ids("close grip"), ["bb-close-grip-bench"]);
  assert.deepEqual(ids("press bench"), ["bb-flat-bench", "bb-close-grip-bench"]);
  assert.deepEqual(ids("back"), ["lat-pulldown"], "muscle matches");
  assert.deepEqual(ids("creme"), ["crème"]);
  assert.deepEqual(ids("squat"), []);
});

// A tiny table: percentiles 5..95 for one cell, plus an all-ages fallback.
const P = [5, 10, 20, 30, 40, 50, 60, 70, 80, 90, 95];
const curve = (base: number) => P.map((_, i) => base + i * 10);
const table: StandardsTable = {
  source: "test", snapshot: "test", percentiles: P, minSample: 50,
  classes: { male: [74, 83, 93], female: [57, 63] },
  ageBands: [{ key: "u24", max: 23 }, { key: "24-39", max: 39 }, { key: "40-49", max: 49 }, { key: "50+", max: 200 }],
  cells: {
    bench: {
      male: { "83": { "24-39": { n: 500, p: curve(80) }, "40-49": { n: 10, p: curve(60) }, all: { n: 900, p: curve(70) } } },
      female: {},
    },
    squat: { male: {}, female: {} },
    deadlift: { male: {}, female: {} },
  },
};

test("only the competition lifts map to a standard", () => {
  assert.equal(liftKeyOf("bb-flat-bench"), "bench");
  assert.equal(liftKeyOf("bb-back-squat"), "squat");
  assert.equal(liftKeyOf("bb-conventional-deadlift"), "deadlift");
  assert.equal(liftKeyOf("bb-sumo-deadlift"), "deadlift");
  assert.equal(liftKeyOf("bb-close-grip-bench"), null);
  assert.equal(liftKeyOf("lat-pulldown"), null);
});

test("percentile interpolates between table points and clamps at the ends", () => {
  const p = curve(80); // 80, 90, ... 180
  assert.deepEqual(percentileOf(130, p, P), { value: 50, below: false, above: false });
  assert.deepEqual(percentileOf(135, p, P), { value: 55, below: false, above: false });
  assert.deepEqual(percentileOf(70, p, P), { value: 5, below: true, above: false });
  assert.deepEqual(percentileOf(200, p, P), { value: 95, below: false, above: true });
});

test("bands follow fixed percentile floors", () => {
  assert.deepEqual(BANDS.map(b => b.name), ["Beginner", "Novice", "Intermediate", "Advanced", "Elite"]);
  assert.equal(bandFor(2), "Beginner");
  assert.equal(bandFor(5), "Novice");
  assert.equal(bandFor(19.9), "Novice");
  assert.equal(bandFor(20), "Intermediate");
  assert.equal(bandFor(50), "Advanced");
  assert.equal(bandFor(80), "Elite");
  assert.equal(bandFor(99), "Elite");
});

test("experience sets the expected band, never the percentile", () => {
  assert.deepEqual(expectedBands("beginner"), ["Beginner", "Novice"]);
  assert.deepEqual(expectedBands("intermediate"), ["Novice", "Intermediate"]);
  assert.deepEqual(expectedBands("advanced"), ["Intermediate", "Advanced"]);
  const profile = { sex: "male" as const, bodyweight: 80, birthYear: 1996, weightUnit: "kg" as const };
  const a = comparisonFor(130, "bench", { ...profile, trainingAge: "beginner" }, 2026, table)!;
  const b = comparisonFor(130, "bench", { ...profile, trainingAge: "advanced" }, 2026, table)!;
  assert.equal(a.percentile.value, b.percentile.value);
  assert.equal(a.band, b.band);
  assert.equal(a.versusExpected, "ahead");
  assert.equal(b.versusExpected, "on track");
});

test("comparison state asks for missing fields, hides on prefer not to say, and says when no data exists", () => {
  const full = { sex: "female" as const, bodyweight: 60, birthYear: 1990 };
  assert.deepEqual(comparisonState("lat-pulldown", full), { kind: "no-data" });
  assert.deepEqual(comparisonState("bb-flat-bench", {}), { kind: "needs-profile", missing: ["bodyweight", "sex", "birthYear"] });
  assert.deepEqual(comparisonState("bb-flat-bench", { sex: "male" }), { kind: "needs-profile", missing: ["bodyweight", "birthYear"] });
  assert.deepEqual(comparisonState("bb-flat-bench", { ...full, sex: "unspecified" }), { kind: "hidden" });
  assert.deepEqual(comparisonState("bb-flat-bench", full), { kind: "ready", lift: "bench" });
  assert.deepEqual(comparisonState("bb-flat-bench", null), { kind: "needs-profile", missing: ["bodyweight", "sex", "birthYear"] });
});

test("comparison finds the bodyweight class and age band, with an all-ages fallback for thin cells", () => {
  const profile = { sex: "male" as const, bodyweight: 80, trainingAge: "intermediate" as const, weightUnit: "kg" as const };
  const open = comparisonFor(130, "bench", { ...profile, birthYear: 1996 }, 2026, table)!;
  assert.equal(open.weightClass, "83");
  assert.equal(open.ageBand, "24-39");
  assert.equal(open.ageFallback, false);
  assert.equal(open.percentile.value, 50);
  assert.equal(open.band, "Advanced");
  assert.equal(open.next?.band, "Elite");
  assert.equal(open.next?.weight, 160, "the 80th percentile weight, in the lifter's unit");
  const masters = comparisonFor(130, "bench", { ...profile, birthYear: 1981 }, 2026, table)!;
  assert.equal(masters.ageBand, "all");
  assert.equal(masters.ageFallback, true);
  assert.equal(comparisonFor(130, "bench", { ...profile, sex: "female", birthYear: 1996, bodyweight: 60 }, 2026, table), null,
    "no cell, no comparison: never invent numbers");
});

test("pounds convert to kilograms for the lookup and back for the target", () => {
  assert.ok(Math.abs(toKg(220.462, "lbs") - 100) < 0.01);
  const lbs = comparisonFor(130 / 0.45359237, "bench",
    { sex: "male", bodyweight: 80 / 0.45359237, birthYear: 1996, trainingAge: "intermediate", weightUnit: "lbs" }, 2026, table)!;
  assert.equal(lbs.weightClass, "83");
  assert.equal(Math.round(lbs.percentile.value), 50);
  assert.equal(lbs.next?.weight, 355, "160 kg is about 352.7 lb, rounded up to the next 5 lb");
});

test("the elite band has no next target", () => {
  const c = comparisonFor(175, "bench", { sex: "male", bodyweight: 80, birthYear: 1996, trainingAge: "advanced", weightUnit: "kg" }, 2026, table)!;
  assert.equal(c.band, "Elite");
  assert.equal(c.next, null);
});

test("comparison profile fields round-trip through the cloud row and drop invalid values", async () => {
  const { comparisonFields, comparisonFromRow } = await import("../src/lib/cloud-rows.ts");
  const row = comparisonFields({ bodyweight: 82.5, sex: "male", birthYear: 1994 });
  assert.deepEqual(row, { bodyweight: 82.5, sex: "male", birth_year: 1994 });
  assert.deepEqual(comparisonFromRow(row), { bodyweight: 82.5, sex: "male", birthYear: 1994 });
  assert.deepEqual(comparisonFields({}), { bodyweight: null, sex: null, birth_year: null }, "cleared fields clear in the cloud too");
  assert.deepEqual(comparisonFromRow({ bodyweight: null, sex: "other", birth_year: null }), {});
  assert.deepEqual(comparisonFromRow({ bodyweight: "80.5", sex: "unspecified", birth_year: 1990 }),
    { bodyweight: 80.5, sex: "unspecified", birthYear: 1990 }, "numeric columns can arrive as strings");
});

test("a whole-profile write sends only the comparison fields the lifter gave", async () => {
  const { profileFields } = await import("../src/lib/cloud-rows.ts");
  const base = { name: "A", trainingAge: "intermediate", goal: "hypertrophy", availableDays: 4, volumeLandmarks: {}, dietPhase: "maintenance", weightUnit: "kg" } as const;
  const bare = profileFields(base as never);
  for (const key of ["bodyweight", "sex", "birth_year"]) assert.equal(key in bare, false, `${key} is left out until given`);
  const full = profileFields({ ...base, bodyweight: 80, sex: "female", birthYear: 1990 } as never);
  assert.deepEqual([full.bodyweight, full.sex, full.birth_year], [80, "female", 1990]);
});

test("bodyweight and birth year inputs are checked before saving", async () => {
  const { bodyweightSaveResult, birthYearSaveResult } = await import("../src/lib/settings-logic.ts");
  assert.deepEqual(bodyweightSaveResult(" 82.5 ", "kg"), { ok: true, value: 82.5 });
  assert.deepEqual(bodyweightSaveResult("82,5", "kg"), { ok: true, value: 82.5 }, "a comma decimal works");
  assert.deepEqual(bodyweightSaveResult("", "kg"), { ok: true, value: undefined }, "empty clears it");
  assert.equal(bodyweightSaveResult("abc", "kg").ok, false);
  assert.equal(bodyweightSaveResult("15", "kg").ok, false);
  assert.equal(bodyweightSaveResult("180", "lbs").ok, true);
  assert.equal(bodyweightSaveResult("900", "lbs").ok, false);
  assert.deepEqual(birthYearSaveResult("1994", 2026), { ok: true, value: 1994 });
  assert.deepEqual(birthYearSaveResult("", 2026), { ok: true, value: undefined });
  assert.equal(birthYearSaveResult("2020", 2026).ok, false, "younger than 13");
  assert.equal(birthYearSaveResult("1900", 2026).ok, false);
  assert.equal(birthYearSaveResult("19.5", 2026).ok, false);
});

test("own ranking places the latest session among the lifter's own history", async () => {
  const { ownRank } = await import("../src/lib/lifts/summary.ts");
  const [bench] = liftSummaries([
    session(30, "bb-flat-bench", [set(100, 5)]),
    session(20, "bb-flat-bench", [set(110, 5)]),
    session(10, "bb-flat-bench", [set(95, 5)]),
    session(2, "bb-flat-bench", [set(105, 5)]),
  ], lookup, NOW);
  assert.deepEqual(ownRank(bench), { rank: 2, of: 4 });
  const [one] = liftSummaries([session(2, "bb-flat-bench", [set(100, 5)])], lookup, NOW);
  assert.deepEqual(ownRank(one), { rank: 1, of: 1 });
});

test("the 4-week change reads plainly", async () => {
  const { changeLabel } = await import("../src/lib/lifts/summary.ts");
  const base = { isNew: false, bodyweightOnly: false };
  assert.equal(changeLabel({ ...base, change4w: 2.5 }, "kg"), "+2.5 kg");
  assert.equal(changeLabel({ ...base, change4w: -5 }, "lbs"), "−5 lbs");
  assert.equal(changeLabel({ ...base, change4w: 0 }, "kg"), "No change");
  assert.equal(changeLabel({ ...base, change4w: null }, "kg"), null);
  assert.equal(changeLabel({ ...base, change4w: null, isNew: true }, "kg"), "New");
  assert.equal(changeLabel({ isNew: false, bodyweightOnly: true, change4w: 1 }, "kg"), "+1 rep");
});
