import assert from "node:assert/strict";
import test from "node:test";
import {
  dropOffTargets, loadStepFor, nextSetTargets, nudgeNextSet, reasonFor, repBandFor, repRangeFor, formatWeight,
  type PastSession, type ProgressionInput,
} from "../src/lib/training/engine/progression.ts";
import { accumulationRIR, getMesocycleRIRProgression, getRIRForWeek } from "../src/lib/rir.ts";
import type { Exercise } from "../src/lib/training/types.ts";
import { getExerciseById } from "../src/lib/exercises.ts";

const lib = (id: string): Exercise => { const e = getExerciseById(id); assert.ok(e, id); return e; };
const session = (week: number, sets: [number, number][], targetRIR: number, repsInReserve?: number): PastSession =>
  ({ week, targetRIR, repsInReserve, sets: sets.map(([weight, reps]) => ({ weight, reps })) });
const input = (over: Partial<ProgressionInput>): ProgressionInput =>
  ({ history: [], range: { min: 10, max: 20 }, weekRIR: 3, unit: "kg", step: 2.5, sets: 3, ...over });
const JARGON = /\bRIR\b|\bMEV\b|\bMRV\b|\bMAV\b|rep max|1RM|autoregulat/i;

// --- Rep range ---

test("rep bands: library ranges map to the nearest RP band", () => {
  assert.equal(repBandFor(lib("bb-flat-bench")), "heavy", "bench 6-10 is heavy");
  assert.equal(repBandFor({ ...lib("bb-flat-bench"), recommendedRepRange: { min: 5, max: 8 } }), "heavy");
  assert.equal(repBandFor({ ...lib("bb-flat-bench"), recommendedRepRange: { min: 8, max: 12 } }), "moderate", "8-12 is moderate");
  assert.equal(repBandFor({ ...lib("bb-flat-bench"), recommendedRepRange: { min: 10, max: 15 } }), "moderate", "10-15 is moderate");
  assert.equal(repBandFor({ ...lib("bb-flat-bench"), recommendedRepRange: { min: 12, max: 20 } }), "moderate");
  assert.equal(repBandFor({ ...lib("bb-flat-bench"), recommendedRepRange: { min: 20, max: 30 } }), "light");
});

test("rep bands: hinges never go light, lateral raises and flyes never go heavy", () => {
  assert.equal(repBandFor({ ...lib("bb-rdl"), recommendedRepRange: { min: 20, max: 30 } }), "moderate");
  assert.equal(repBandFor({ ...lib("db-lateral-raise"), recommendedRepRange: { min: 6, max: 10 } }), "moderate");
  assert.equal(repBandFor({ ...lib("cable-fly-mid"), recommendedRepRange: { min: 5, max: 8 } }), "moderate");
});

test("rep range: the band, unless the block overrides it", () => {
  assert.deepEqual(repRangeFor(undefined, lib("bb-flat-bench")), { min: 5, max: 10 });
  assert.deepEqual(repRangeFor({ repRange: { min: 8, max: 12 } }, lib("bb-flat-bench")), { min: 8, max: 12 });
  assert.deepEqual(repRangeFor({}, undefined), { min: 10, max: 20 }, "unknown exercise defaults to moderate");
});

// --- (a) RP's 17/13/10 example ---

test("(a) per-set targets keep the drop-off and add a rep to each set, no identical sets", () => {
  const p = nextSetTargets(input({ history: [session(1, [[60, 17], [60, 13], [60, 10]], 4)], weekRIR: 3 }));
  assert.deepEqual(p.targets.map(t => [t.weight, t.reps]), [[60, 18], [60, 14], [60, 11]]);
  assert.equal(new Set(p.targets.map(t => t.reps)).size, 3, "no identical sets");
  assert.equal(p.kind, "reps");
  assert.equal(p.reason, "Same weight, one more rep than last time on each set.");
});

test("(a) the logged reps-left anchors the gain: 2 extra in the tank means 2 more reps", () => {
  const p = nextSetTargets(input({ history: [session(1, [[60, 15], [60, 12]], 4, 5)], weekRIR: 3, sets: 2 }));
  assert.deepEqual(p.targets.map(t => t.reps), [17, 14]);
});

// --- (b) 15, 16, 17 example ---

test("(b) 15 at 4 left, 16 at 4, then 17 at 5 jumps to about 20 reps", () => {
  const p = nextSetTargets(input({ sets: 1, weekRIR: 2, history: [
    session(1, [[20, 15]], 4, 4), session(2, [[20, 16]], 3, 4), session(3, [[20, 17]], 2, 5)] }));
  assert.equal(p.targets[0].weight, 20);
  assert.ok(p.targets[0].reps >= 19 && p.targets[0].reps <= 20, `got ${p.targets[0].reps}`);
  assert.equal(p.kind, "moreInTank");
  assert.match(p.reason, /more left in the tank/);
});

test("reps-left dropping too far too early repeats the same weight and reps", () => {
  const p = nextSetTargets(input({ sets: 2, weekRIR: 1, history: [session(3, [[50, 14], [50, 11]], 2, 0)] }));
  assert.deepEqual(p.targets.map(t => [t.weight, t.reps]), [[50, 14], [50, 11]]);
  assert.equal(p.kind, "repeat");
});

// --- (c) top of range adds load ---

test("(c) cutting holds the load while reps climb up to 2 past the top, then adds it", () => {
  const hist = [session(2, [[60, 10], [60, 9], [60, 8]], 2)];
  const cut = nextSetTargets(input({ range: { min: 5, max: 10 }, weekRIR: 1, history: hist, loadRepBuffer: 2 }));
  assert.equal(cut.kind, "cutReps");
  assert.ok(cut.targets.every(t => t.weight === 60), JSON.stringify(cut.targets));
  assert.equal(cut.targets[0].reps, 11);
  assert.doesNotMatch(cut.reason, JARGON);
  assert.ok(!cut.reason.includes("\u2014"));
  assert.match(cut.reason, /cutting/i);
  const past = nextSetTargets(input({ range: { min: 5, max: 10 }, weekRIR: 1, history: [session(2, [[60, 12], [60, 11], [60, 10]], 2)], loadRepBuffer: 2 }));
  assert.equal(past.kind, "load", "13 reps is past the buffer, so the load goes up");
  const maintain = nextSetTargets(input({ range: { min: 5, max: 10 }, weekRIR: 1, history: hist }));
  assert.equal(maintain.kind, "load", "maintaining adds load as soon as reps pass the top");
});

test("(c) passing the top of the range adds one load step, reps land in range, reason names the weight", () => {
  const p = nextSetTargets(input({ range: { min: 5, max: 10 }, weekRIR: 1, history: [session(2, [[60, 10], [60, 9], [60, 8]], 2)] }));
  assert.equal(p.kind, "load");
  assert.ok(p.targets.every(t => t.weight === 62.5));
  assert.ok(p.targets.every(t => t.reps >= 5 && t.reps <= 10), JSON.stringify(p.targets));
  assert.ok(p.targets[0].reps >= p.targets[1].reps && p.targets[1].reps >= p.targets[2].reps);
  assert.match(p.reason, /^You hit the top of the range last time\. Try 62\.5 kg for \d+ to \d+ reps\.$/);
});

test("(c) the same in pounds formats cleanly", () => {
  const p = nextSetTargets(input({ unit: "lbs", step: 5, sets: 1, range: { min: 5, max: 10 }, weekRIR: 1, history: [session(2, [[135, 10]], 2)] }));
  assert.equal(p.targets[0].weight, 140);
  assert.match(p.reason, /140 lb/);
  assert.equal(formatWeight(62.5, "kg"), "62.5 kg");
  assert.equal(formatWeight(135, "lbs"), "135 lb");
  assert.equal(formatWeight(61.25000001, "kg"), "61.25 kg");
});

// --- (d) big jump ---

test("(d) a dumbbell step too big for the weight keeps adding reps past the top first", () => {
  const p = nextSetTargets(input({ unit: "lbs", step: 5, sets: 1, isolation: true, dumbbell: true, weekRIR: 2,
    history: [session(2, [[15, 20]], 3)] }));
  assert.equal(p.kind, "bigJump");
  assert.equal(p.targets[0].weight, 15);
  assert.ok(p.targets[0].reps > 20, `got ${p.targets[0].reps}`);
  assert.match(p.reason, /big jump/);
});

test("(d) once enough reps are banked, the big jump happens and lands in range", () => {
  const p = nextSetTargets(input({ unit: "lbs", step: 5, sets: 1, isolation: true, dumbbell: true, weekRIR: 2,
    history: [session(3, [[15, 26]], 3)] }));
  assert.equal(p.kind, "load");
  assert.equal(p.targets[0].weight, 20);
  assert.ok(p.targets[0].reps >= 10 && p.targets[0].reps <= 20, `got ${p.targets[0].reps}`);
});

// --- (e) down set ---

test("(e) a set projected below the range minimum becomes a lighter down set back in range", () => {
  const p = nextSetTargets(input({ sets: 4, step: 5, weekRIR: 2, history: [session(1, [[40, 17], [40, 13], [40, 10], [40, 8]], 3)] }));
  assert.deepEqual(p.targets.slice(0, 3).map(t => [t.weight, t.reps, !!t.downSet]), [[40, 18, false], [40, 14, false], [40, 11, false]]);
  const down = p.targets[3];
  assert.equal(down.downSet, true);
  assert.ok(down.weight < 40);
  assert.ok(down.reps >= 10 && down.reps <= 20, `got ${down.reps}`);
  assert.match(p.reason, /lighter/);
});

test("extra sets beyond last time extend the drop-off", () => {
  const p = nextSetTargets(input({ sets: 4, weekRIR: 2, history: [session(1, [[60, 18], [60, 15]], 3)] }));
  assert.equal(p.targets.length, 4);
  assert.deepEqual(p.targets.slice(0, 2).map(t => t.reps), [19, 16]);
  assert.ok(p.targets[2].reps < 16 || p.targets[2].downSet);
});

// --- (f) RIR schedules ---

test("(f) reps-left schedules for 4, 5 and 6 week blocks end at 0, then deload", () => {
  assert.deepEqual(getMesocycleRIRProgression(6), [4, 3, 2, 1, 0, 8]);
  assert.deepEqual(getMesocycleRIRProgression(5), [4, 3, 1, 0, 8]);
  assert.deepEqual(getMesocycleRIRProgression(4), [3, 1, 0, 8]);
  assert.equal(getRIRForWeek(2, 5), 3, "two-argument callers default to intermediate");
  for (const n of [1, 2, 3, 4, 5, 6, 7, 8]) assert.equal(accumulationRIR(n).at(-1), 0, `${n} weeks end at 0`);
});

test("(f) beginners never go below 2 left", () => {
  assert.deepEqual(getMesocycleRIRProgression(6, "beginner"), [4, 3, 2, 2, 2, 8]);
  assert.deepEqual(getMesocycleRIRProgression(4, "beginner"), [3, 2, 2, 8]);
  assert.equal(getRIRForWeek(4, 5, "beginner"), 2);
  assert.equal(getRIRForWeek(4, 5, "advanced"), 0);
});

// --- (g) equipment steps ---

test("(g) load steps per equipment in kg and lb", () => {
  const cases: [string, number, number][] = [
    ["bb-flat-bench", 2.5, 5], ["db-flat-bench", 2, 5], ["leg-press", 2.5, 5], ["cable-fly-mid", 5, 10], ["bodyweight-calf-raise", 0, 0],
  ];
  for (const [id, kg, lb] of cases) {
    assert.equal(loadStepFor(lib(id), "kg", "maintenance"), kg, `${id} kg`);
    assert.equal(loadStepFor(lib(id), "lbs", "maintenance"), lb, `${id} lb`);
  }
  const stack = { ...lib("cable-fly-mid"), id: "machine-chest-press", name: "Machine Chest Press", equipment: "machine" };
  assert.equal(loadStepFor(stack, "kg", "maintenance"), 5, "pin-loaded stack");
});

test("(g) steps are the same in every diet phase; an override always wins", () => {
  for (const phase of ["hypocaloric", "maintenance", "hypercaloric"] as const) {
    assert.equal(loadStepFor(lib("bb-flat-bench"), "kg", phase), 2.5, phase);
    assert.equal(loadStepFor(lib("bb-flat-bench"), "lbs", phase), 5, phase);
    assert.equal(loadStepFor(lib("db-flat-bench"), "kg", phase), 2, phase);
    assert.equal(loadStepFor(lib("cable-fly-mid"), "lbs", phase), 10, phase);
  }
  assert.equal(loadStepFor(lib("db-flat-bench"), "lbs", "hypocaloric", 2.5), 2.5);
  assert.equal(loadStepFor(undefined, "kg", "maintenance"), 2.5, "unknown equipment uses the barbell step");
});

// --- (h) first exposure ---

test("(h) no usable history is a first exposure with a pick-a-weight reason", () => {
  const p = nextSetTargets(input({ history: [session(1, [[60, 0]], 3)], suggestedWeight: 40 }));
  assert.equal(p.firstExposure, true);
  assert.equal(p.kind, "first");
  assert.equal(p.reason, "New exercise. Pick a weight you could lift about 15 times, and stop when you could do about 3 more.");
  assert.equal(p.targets.length, 3);
  assert.ok(p.targets.every(t => t.weight === 40));
  assert.ok(p.targets[0].reps >= 10 && p.targets[0].reps <= 20);
  assert.ok(p.targets[1].reps < p.targets[0].reps, "expected drop-off");
});

// --- (i) pain ---

test("(i) real pain freezes the load and reps", () => {
  const p = nextSetTargets(input({ freeze: true, range: { min: 5, max: 10 }, weekRIR: 1, history: [session(2, [[60, 10], [60, 9]], 2)], sets: 2 }));
  assert.deepEqual(p.targets.map(t => [t.weight, t.reps]), [[60, 10], [60, 9]], "no load jump even at the top");
  assert.equal(p.kind, "pain");
  assert.match(p.reason, /swap/);
});

test("(i) mild joint discomfort holds the load with a technique note", () => {
  const p = nextSetTargets(input({ holdLoad: "mild", range: { min: 5, max: 10 }, weekRIR: 1, history: [session(2, [[60, 10], [60, 8]], 2)], sets: 2 }));
  assert.ok(p.targets.every(t => t.weight === 60));
  assert.ok(p.targets.every(t => t.reps <= 10));
  assert.equal(p.kind, "holdMild");
  assert.match(p.reason, /controlled/);
});

test("recovery halves the reps at last time's weights", () => {
  const p = nextSetTargets(input({ recovery: true, muscle: "Quads", history: [session(2, [[100, 12], [100, 9]], 3)], sets: 1 }));
  assert.deepEqual(p.targets.map(t => [t.weight, t.reps]), [[100, 6]]);
  assert.match(p.reason, /half the sets and reps/);
  assert.match(p.reason, /quads/);
});

// --- (j) bodyweight ---

test("(j) bodyweight progresses by reps only", () => {
  const p = nextSetTargets(input({ step: 0, bodyweight: true, sets: 2, weekRIR: 2, history: [session(1, [[0, 12], [0, 10]], 3)] }));
  assert.deepEqual(p.targets.map(t => [t.weight, t.reps]), [[0, 13], [0, 11]]);
  assert.equal(p.kind, "bodyweight");
});

test("(j) bodyweight past the top suggests load or a harder version", () => {
  const p = nextSetTargets(input({ step: 0, bodyweight: true, sets: 1, weekRIR: 2, history: [session(1, [[0, 20]], 3)] }));
  assert.deepEqual(p.targets.map(t => [t.weight, t.reps]), [[0, 21]]);
  assert.equal(p.kind, "bodyweightTop");
  assert.match(p.reason, /harder version/);
});

// --- (k) nudge ---

test("(k) the nudge fires when a set was 2 or more reps easier than the target", () => {
  const target = { weight: 60, reps: 10 };
  assert.deepEqual(nudgeNextSet(target, { weight: 60, reps: 12 }, 2, 2.5, { targetRIR: 2 }), { weight: 62.5, reps: 10 });
  assert.equal(nudgeNextSet(target, { weight: 60, reps: 11 }, 2, 2.5, { targetRIR: 2 }), undefined, "1 rep easier is noise");
  assert.ok(nudgeNextSet(target, { weight: 60, reps: 10 }, 4, 2.5, { targetRIR: 2 }), "same reps with 2 more left counts");
  assert.equal(nudgeNextSet(target, { weight: 50, reps: 11 }, 2, 2.5, { targetRIR: 2 }), undefined, "lighter weight is not easier");
  assert.deepEqual(nudgeNextSet(target, { weight: 60, reps: 12 }, undefined, 2.5, { next: { weight: 60, reps: 8 } }), { weight: 62.5, reps: 8 },
    "adjusts the next set, assuming the target effort when none was logged");
  assert.deepEqual(nudgeNextSet({ weight: 0, reps: 10 }, { weight: 0, reps: 13 }, undefined, 0), { weight: 0, reps: 12 }, "bodyweight nudges reps");
});

// --- (l) no jargon ---

test("(l) every reason is plain English with no jargon", () => {
  const reasons = [
    nextSetTargets(input({})).reason,
    nextSetTargets(input({ history: [session(1, [[60, 17], [60, 13], [60, 10]], 4)] })).reason,
    nextSetTargets(input({ range: { min: 5, max: 10 }, weekRIR: 1, history: [session(2, [[60, 10]], 2)] })).reason,
    nextSetTargets(input({ step: 5, isolation: true, dumbbell: true, unit: "lbs", history: [session(2, [[15, 20]], 3)] })).reason,
    nextSetTargets(input({ weekRIR: 1, history: [session(3, [[50, 14]], 2, 0)] })).reason,
    nextSetTargets(input({ weekRIR: 2, history: [session(2, [[20, 16]], 3, 4), session(3, [[20, 17]], 2, 5)] })).reason,
    nextSetTargets(input({ freeze: true, history: [session(1, [[60, 12]], 3)] })).reason,
    nextSetTargets(input({ holdLoad: "mild", history: [session(1, [[60, 12]], 3)] })).reason,
    nextSetTargets(input({ holdLoad: "note", history: [session(1, [[60, 12]], 3)] })).reason,
    nextSetTargets(input({ step: 0, bodyweight: true, history: [session(1, [[0, 25]], 3)] })).reason,
    reasonFor("recovery", { unit: "kg", muscle: "Chest" }),
  ];
  for (const r of reasons) {
    assert.doesNotMatch(r, JARGON, r);
    assert.ok(r.length > 0 && r.length < 140, r);
    assert.doesNotMatch(r, /—/, "no em dashes");
  }
});

// --- Drop-off model ---

test("first exposure fill never targets below the range minimum across 10 sets", () => {
  for (const range of [{ min: 10, max: 20 }, { min: 5, max: 10 }, { min: 20, max: 30 }]) {
    const first = { weight: 100, reps: Math.floor((range.min + range.max) / 2) };
    for (const step of [0, 2.5]) {
      const t = dropOffTargets(first, 10, range, step);
      assert.equal(t.length, 10);
      assert.ok(t.every(x => x.reps >= range.min), JSON.stringify(t));
    }
  }
  const p = nextSetTargets(input({ sets: 10, suggestedWeight: 100 }));
  assert.ok(p.targets.every(x => x.reps >= 10), JSON.stringify(p.targets));
});

test("drop-off flattens after 3 sets", () => {
  const t = dropOffTargets({ weight: 100, reps: 40 }, 10, { min: 10, max: 50 });
  const drops = t.slice(1).map((x, i) => t[i].reps - x.reps);
  assert.ok(drops.slice(0, 2).every(d => d >= 1 && d <= 2), `early drops ${drops}`);
  assert.ok(drops.slice(2).every(d => d >= 0 && d <= 1), `late drops ${drops}`);
});

test("sets below range become down sets", () => {
  const t = dropOffTargets({ weight: 100, reps: 11 }, 6, { min: 10, max: 20 }, 2.5);
  assert.equal(t[0].downSet, undefined);
  const downs = t.filter(x => x.downSet);
  assert.ok(downs.length > 0, JSON.stringify(t));
  assert.ok(downs.every(x => x.weight < 100 && x.reps >= 10 && x.reps <= 20), JSON.stringify(t));
  assert.ok(t.every(x => x.reps >= 10));
});
