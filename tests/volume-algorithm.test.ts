import assert from "node:assert/strict";
import test from "node:test";
import {
  applyWeekDecisions, decideNextWeek, decideWeeklySets, landmarksFor, musclePerformance, proposalsFor,
  stimulusScore, week1SetChange,
} from "../src/lib/training/engine/volume.ts";
import { suggestEarlyDeload } from "../src/lib/training/engine/deload.ts";
import type {
  CompletedWorkoutRecord, Exercise, Mesocycle, MuscleGroup, Soreness, TrainingProposal, VolumeLandmarks, WorkoutExercise,
} from "../src/lib/training/types.ts";
import { fixtureMesocycle } from "./fixtures.ts";

type Diet = "hypercaloric" | "hypocaloric" | "maintenance";
const CHEST: VolumeLandmarks = { mv: 4, mev: 8, mav: 16, mrv: 20 };
const LANDMARKS = { Chest: CHEST } as Record<MuscleGroup, VolumeLandmarks>;

const LOOKUP: Record<string, MuscleGroup> = { "bb-squat": "Quads", "leg-ext": "Quads", rdl: "Hamstrings", bench: "Chest", row: "Back" };
const lookup = (id: string) => (LOOKUP[id] ? ({ id, primaryMuscle: LOOKUP[id], secondaryMuscles: [] } as unknown as Exercise) : undefined);

const JARGON = /\b(RIR|MEV|MAV|MRV|MV|DOMS|SFR|1RM|autoregulation)\b|volume landmark/i;
function assertPlain(text: string) {
  assert.doesNotMatch(text, JARGON, text);
  assert.ok(!text.includes("—"), `em dash in: ${text}`);
}

// ---- landmarks by diet phase -------------------------------------------------------------

test("maintenance keeps landmarks as they are", () => {
  assert.deepEqual(landmarksFor(CHEST, "maintenance"), CHEST);
});

test("cutting raises the lower landmark and maintenance, and lowers the upper one by about 15% and 10%", () => {
  const cut = landmarksFor(CHEST, "hypocaloric");
  assert.equal(cut.mev, 9);
  assert.equal(cut.mv, 5);
  assert.equal(cut.mrv, 18);
  assert.ok(cut.mav <= cut.mrv && cut.mav >= cut.mev);
});

test("the documented example: 12 to 14 at the start and 20 to 18 at the end when cutting", () => {
  const cut = landmarksFor({ mv: 6, mev: 12, mav: 16, mrv: 20 }, "hypocaloric");
  assert.equal(cut.mev, 14);
  assert.equal(cut.mrv, 18);
});

test("gaining widens the window slightly", () => {
  const gain = landmarksFor(CHEST, "hypercaloric");
  assert.ok(gain.mev < CHEST.mev);
  assert.ok(gain.mrv > CHEST.mrv);
  assert.ok(gain.mv <= gain.mev && gain.mev <= gain.mav && gain.mav <= gain.mrv);
});

test("shifted landmarks stay in order for every small window", () => {
  for (const diet of ["hypercaloric", "hypocaloric", "maintenance"] as Diet[]) {
    const l = landmarksFor({ mv: 2, mev: 4, mav: 10, mrv: 14 }, diet);
    assert.ok(l.mv <= l.mev && l.mev <= l.mav && l.mav <= l.mrv, `${diet}: ${JSON.stringify(l)}`);
  }
});

// ---- week 1 stimulus check (Table 2.2) ---------------------------------------------------

test("stimulusScore adds challenge, pump and disruption to 0-9", () => {
  assert.equal(stimulusScore({ challenge: 0, pump: 0 }, 0), 0);
  assert.equal(stimulusScore({ challenge: 2, pump: 1 }, 3), 6);
  assert.equal(stimulusScore({ challenge: 3, pump: 3 }, 3), 9);
});

test("Table 2.2 band 0-3: add 2 to 4 sets, low end when cutting", () => {
  for (const score of [0, 1, 2, 3]) {
    assert.equal(week1SetChange(score, "hypocaloric"), 2, `cut ${score}`);
    assert.equal(week1SetChange(score, "hypercaloric"), 4, `gain ${score}`);
    assert.equal(week1SetChange(score, "maintenance"), 3, `maintain ${score}`);
  }
});

test("Table 2.2 band 4-6: normal progression", () => {
  for (const score of [4, 5, 6]) for (const diet of ["hypercaloric", "hypocaloric", "maintenance"] as Diet[]) {
    assert.equal(week1SetChange(score, diet), 0);
  }
});

test("Table 2.2 band 7-9: drop 1 to 2 sets, low end when cutting", () => {
  for (const score of [7, 8, 9]) {
    assert.equal(week1SetChange(score, "hypocaloric"), -2, `cut ${score}`);
    assert.equal(week1SetChange(score, "hypercaloric"), -1, `gain ${score}`);
    assert.equal(week1SetChange(score, "maintenance"), -1, `maintain ${score}`);
  }
});

// ---- performance score -------------------------------------------------------------------

const wex = (id: string, sets: { target?: number; reps: number; completed?: boolean }[], rir: number | undefined, targetRIR = 2): WorkoutExercise => ({
  exerciseId: id, targetSets: sets.length, targetReps: 10, targetRIR, repsInReserve: rir,
  sets: sets.map(s => ({ weight: 100, reps: s.reps, completed: s.completed ?? true, ...(s.target !== undefined ? { target: { weight: 100, reps: s.target } } : {}) })),
});
const rec = (workoutId: string, week: number, completedAt: number, exercises: WorkoutExercise[], checkIn = {}): CompletedWorkoutRecord =>
  ({ workoutId, week, completedAt, exercises, checkIn });
const base = (id: string, reps = 10, weight = 100) =>
  rec("base", 1, 0, [{ ...wex(id, same(3, { reps }), 2), sets: same(3, { reps }).map(x => ({ weight, reps: x.reps, completed: true })) }]);
const perf = (records: CompletedWorkoutRecord[], muscle: MuscleGroup = "Quads") => musclePerformance({ records, muscle, lookup, repsLeftTarget: 2 });
const same = (n: number, set: { target?: number; reps: number }) => Array.from({ length: n }, () => set);

test("performance 1: reps match the target with the planned reps left", () => {
  assert.equal(perf([rec("a", 2, 1, [wex("bb-squat", same(3, { target: 10, reps: 10 }), 2)])]), 1);
  assert.equal(perf([rec("a", 2, 1, [wex("bb-squat", same(3, { target: 10, reps: 11 }), 2)])]), 1, "one extra rep");
  assert.equal(perf([rec("a", 2, 1, [wex("bb-squat", same(3, { target: 10, reps: 10 }), 3)])]), 1, "one rep left over");
});

test("performance 0: beat the target by 2 or more reps, or hit it 2 or more reps early", () => {
  assert.equal(perf([rec("a", 2, 1, [wex("bb-squat", same(3, { target: 10, reps: 12 }), 2)])]), 0);
  assert.equal(perf([rec("a", 2, 1, [wex("bb-squat", same(3, { target: 10, reps: 10 }), 4)])]), 0);
});

test("performance 2: hit the target only by going past the planned reps left", () => {
  assert.equal(perf([rec("a", 2, 1, [wex("bb-squat", same(3, { target: 10, reps: 10 }), 0)])]), 2);
});

test("performance 3: could not match the target reps", () => {
  assert.equal(perf([base("bb-squat"), rec("a", 2, 1, [wex("bb-squat", same(3, { target: 10, reps: 8 }), 0)])]), 3);
});

test("missing the target by 1 rep while matching last time scores 2, not 3", () => {
  assert.equal(perf([base("bb-squat", 9), rec("a", 2, 1, [wex("bb-squat", same(3, { target: 10, reps: 9 }), 2)])]), 2);
  assert.equal(perf([rec("a", 2, 1, [wex("bb-squat", same(3, { target: 10, reps: 9 }), 2)])]), 2, "no earlier session: a miss alone is not a drop");
});

test("a heavier load allows a rep or two fewer than last time", () => {
  const heavier = (reps: number) => rec("a", 2, 1, [{ ...wex("bb-squat", same(3, { target: 10, reps }), 2), sets: same(3, { target: 10, reps }).map(x => ({ weight: 102.5, reps: x.reps, completed: true, target: { weight: 102.5, reps: 10 } })) }]);
  assert.equal(perf([base("bb-squat"), heavier(9)]), 2, "one rep fewer at 2.5% more load still matches");
  assert.equal(perf([base("bb-squat"), heavier(8)]), 3, "two fewer at 2.5% more load is a drop");
  const lighter = rec("a", 2, 1, [{ ...wex("bb-squat", same(3, { target: 10, reps: 9 }), 2), sets: same(3, { target: 10, reps: 9 }).map(x => ({ weight: 95, reps: x.reps, completed: true, target: { weight: 95, reps: 10 } })) }]);
  assert.equal(perf([base("bb-squat"), lighter]), 3, "fewer reps at a lower load is a drop");
});

test("performance averages the muscle's sets across exercises and rounds", () => {
  const mixed = [wex("bb-squat", [{ target: 10, reps: 8 }, { target: 10, reps: 8 }], 2), wex("leg-ext", [{ target: 12, reps: 15 }], 2)];
  assert.equal(perf([base("bb-squat"), rec("a", 2, 1, mixed)]), 2, "(3 + 3 + 0) / 3 = 2");
  const half = [wex("bb-squat", [{ target: 10, reps: 10 }, { target: 10, reps: 8 }], 2)];
  assert.equal(perf([base("bb-squat"), rec("a", 2, 1, half)]), 2, "(1 + 3) / 2 = 2");
});

test("performance ignores other muscles and sets that were not completed", () => {
  const records = [rec("a", 2, 1, [
    wex("bb-squat", [{ target: 10, reps: 10 }, { target: 10, reps: 3, completed: false }], 2),
    wex("bench", same(3, { target: 10, reps: 5 }), 2),
  ])];
  assert.equal(perf(records), 1);
  assert.equal(perf([base("bench"), ...records], "Chest"), 3);
});

test("old records with no target have no performance score", () => {
  assert.equal(perf([rec("a", 2, 1, [wex("bb-squat", same(3, { reps: 8 }), 2)])]), undefined);
  assert.equal(perf([]), undefined);
});

// ---- weekly set decisions (Table 2.3) ----------------------------------------------------

function meso(adaptive?: Partial<Record<MuscleGroup, number[]>>): Mesocycle {
  const m = fixtureMesocycle();
  m.volumeProgression = { ...m.volumeProgression, Chest: [8, 10, 12, 4] };
  if (adaptive) m.adaptiveSets = adaptive;
  return m;
}
const decide = (soreness: Soreness | undefined, performance: 0 | 1 | 2 | 3 | undefined, dietPhase: Diet, m = meso(), week = 3, extra = {}) =>
  decideWeeklySets({ meso: m, muscle: "Chest", week, soreness, performance, dietPhase, landmarks: CHEST, ...extra });

// [soreness, performance, cutting, maintenance, gaining] set changes; "recovery" cells hold the sets.
const TABLE_2_3: [Soreness, 0 | 1 | 2 | 3, number, number, number, string][] = [
  [0, 0, 1, 2, 3, "add"],
  [0, 1, 0, 1, 2, "add"],
  [0, 2, 0, 0, 0, "hold"],
  [0, 3, 0, 0, 0, "recovery"],
  [1, 0, 0, 0, 0, "hold"],
  [1, 1, 0, 0, 0, "hold"],
  [1, 2, 0, 0, 0, "hold"],
  [1, 3, 0, 0, 0, "recovery"],
  [2, 0, 0, 0, 0, "hold"],
  [2, 1, 0, 0, 0, "hold"],
  [2, 2, 0, 0, 0, "hold"],
  [2, 3, 0, 0, 0, "recovery"],
];

for (const [soreness, performance, cut, maintain, gain, action] of TABLE_2_3) {
  test(`Table 2.3 cell soreness ${soreness} x performance ${performance}`, () => {
    const cases: [Diet, number][] = [["hypocaloric", cut], ["maintenance", maintain], ["hypercaloric", gain]];
    for (const [diet, delta] of cases) {
      const d = decide(soreness, performance, diet);
      assert.equal(d.setDelta, delta, `${diet} delta`);
      assert.equal(d.weeklySets, 12 + delta, `${diet} sets (base 12)`);
      assert.equal(d.muscle, "Chest");
      assert.equal(d.week, 3);
      assert.equal(d.action, delta > 0 ? "add" : action === "recovery" ? "recovery" : "hold", `${diet} action`);
      assertPlain(d.reason);
    }
  });
}

test("the reason says it in plain English", () => {
  const add = decide(0, 0, "hypercaloric", meso(), 3);
  assert.equal(add.reason, "Chest recovered early and you beat your targets, so 3 more sets next week.");
  const hold = decide(2, 1, "maintenance");
  assert.equal(hold.reason, "Chest was still sore, so sets stay the same.");
  const one = decide(0, 0, "hypocaloric");
  assert.equal(one.reason, "Chest recovered early and you beat your targets, so 1 more set next week.");
});

test("the base is the adaptive plan when present, else the planned ramp", () => {
  assert.equal(decide(0, 1, "maintenance").weeklySets, 13, "ramp week 3 = 12, +1");
  assert.equal(decide(0, 1, "maintenance", meso({ Chest: [8, 10, 14, 4] })).weeklySets, 15, "adaptive week 3 = 14, +1");
});

test("clamps to the upper limit, diet adjusted", () => {
  const high = meso({ Chest: [8, 10, 19, 4] });
  assert.equal(decide(0, 0, "maintenance", high).weeklySets, 20, "maintenance cap is 20");
  assert.equal(decide(0, 0, "hypercaloric", high).weeklySets, 22, "gaining cap is 22");
  const atTop = meso({ Chest: [8, 10, 18, 4] });
  const cut = decide(0, 0, "hypocaloric", atTop);
  assert.equal(cut.weeklySets, 18, "cutting cap is 18");
  assert.equal(cut.setDelta, 0, "delta reflects the clamp");
  assert.equal(cut.action, "hold");
  assert.match(cut.reason, /most you can recover from/);
  assertPlain(cut.reason);
});

test("the cut shift lifts a plan that sits below the raised lower limit", () => {
  const low = meso({ Chest: [8, 8, 8, 4] });
  const cut = decide(2, 1, "hypocaloric", low);
  assert.equal(cut.weeklySets, 9, "cutting floor is 9");
  assert.equal(cut.setDelta, 1);
  assert.match(cut.reason, /least that still builds muscle/);
  assertPlain(cut.reason);
  assert.equal(decide(2, 1, "maintenance", low).weeklySets, 8);
});

test("missing performance falls back to the planned ramp", () => {
  const d = decide(0, undefined, "hypercaloric");
  assert.equal(d.weeklySets, 12);
  assert.equal(d.setDelta, 0);
  assert.equal(d.action, "hold");
  assert.match(d.reason, /plan/);
  assertPlain(d.reason);
});

test("missing soreness falls back to the planned ramp", () => {
  assert.equal(decide(undefined, 0, "hypercaloric").weeklySets, 12);
});

test("the deload week is never changed", () => {
  const d = decide(0, 0, "hypercaloric", meso(), 4);
  assert.equal(d.weeklySets, 4);
  assert.equal(d.action, "hold");
});

test("week 1 stimulus decides the next week instead of Table 2.3", () => {
  const low = decide(undefined, undefined, "maintenance", meso(), 2, { stimulus: 2 });
  assert.equal(low.setDelta, 3);
  assert.equal(low.weeklySets, 13, "week 2 ramp 10 + 3");
  assert.match(low.reason, /Chest/);
  const good = decide(undefined, undefined, "maintenance", meso(), 2, { stimulus: 5 });
  assert.equal(good.setDelta, 0);
  const high = decide(undefined, undefined, "hypocaloric", meso(), 2, { stimulus: 8 });
  assert.equal(high.setDelta, -1, "the clamp softens the drop");
  assert.equal(high.weeklySets, 9, "10 - 2 = 8, lifted to the cutting floor of 9");
  for (const d of [low, good, high]) assertPlain(d.reason);
});

test("applyWeekDecisions writes adaptiveSets without touching the original", () => {
  const base = meso();
  const d = decide(0, 0, "hypercaloric", base);
  const next = applyWeekDecisions(base, [d]);
  assert.deepEqual(next.adaptiveSets?.Chest, [8, 10, 15, 4]);
  assert.equal(base.adaptiveSets, undefined);
  assert.deepEqual(base.volumeProgression.Chest, [8, 10, 12, 4]);
  const again = applyWeekDecisions(next, [{ ...d, week: 2, weeklySets: 9 }]);
  assert.deepEqual(again.adaptiveSets?.Chest, [8, 9, 15, 4]);
});

// ---- proposals ---------------------------------------------------------------------------

const bad = (id: string, reps = 7) => wex(id, same(3, { target: 10, reps }), 0);
const good = (id: string) => wex(id, same(3, { target: 10, reps: 10 }), 2);

function block(records: CompletedWorkoutRecord[], extra: Partial<Mesocycle> = {}): Mesocycle {
  const earlier = rec("base", 1, -1, ["bb-squat", "rdl", "bench", "row"].map(id => wex(id, same(3, { reps: 10 }), 2)));
  return { ...fixtureMesocycle(), durationWeeks: 5, completedWorkouts: [earlier, ...records], ...extra };
}
const kinds = (ps: TrainingProposal[]) => ps.map(p => p.kind);

test("one bad session gives no recovery proposal", () => {
  const m = block([rec("a", 2, 1, [good("bb-squat")]), rec("a", 3, 2, [bad("bb-squat")])]);
  assert.deepEqual(proposalsFor({ meso: m, week: 3, lookup }), []);
});

test("two bad sessions in a row propose a recovery session for that muscle", () => {
  const m = block([rec("a", 2, 1, [bad("bb-squat"), good("bench"), good("row")]), rec("a", 3, 2, [bad("bb-squat", 5), good("bench"), good("row")])]);
  const ps = proposalsFor({ meso: m, week: 3, lookup });
  assert.deepEqual(kinds(ps), ["recovery_session"]);
  assert.deepEqual(ps[0].muscles, ["Quads"]);
  assert.equal(ps[0].id, "recovery_session:Quads:3");
  assert.equal(ps[0].week, 3);
  assert.match(ps[0].title, /lighter day/i);
  assert.match(ps[0].body, /half/i);
  assertPlain(ps[0].title);
  assertPlain(ps[0].body);
});

test("two sessions of missing the target but matching last time give no recovery proposal", () => {
  const miss = (reps: number) => wex("bb-squat", same(3, { target: 10, reps }), 2);
  const m = block([rec("a", 1, 1, [miss(9)]), rec("a", 2, 2, [miss(9)]), rec("a", 3, 3, [miss(9)])]);
  assert.deepEqual(proposalsFor({ meso: m, week: 3, lookup }), []);
  assert.equal(suggestEarlyDeload(m, 3, lookup).suggest, false);
});

test("a good session between two bad ones breaks the run", () => {
  const m = block([rec("a", 1, 1, [bad("bb-squat")]), rec("a", 2, 2, [good("bb-squat")]), rec("a", 3, 3, [bad("bb-squat", 5)])]);
  assert.deepEqual(proposalsFor({ meso: m, week: 3, lookup }), []);
});

test("sessions without targets are skipped, not counted as bad", () => {
  const old = wex("bb-squat", same(3, { reps: 7 }), 0);
  const m = block([rec("a", 1, 1, [bad("bb-squat")]), rec("a", 2, 2, [old]), rec("a", 3, 3, [bad("bb-squat", 5)])]);
  assert.equal(proposalsFor({ meso: m, week: 3, lookup }).length, 1, "old record is invisible, the two scored sessions are consecutive");
  const onlyOld = block([rec("a", 2, 2, [old]), rec("a", 3, 3, [old])]);
  assert.deepEqual(proposalsFor({ meso: onlyOld, week: 3, lookup }), []);
});

test("dismissed proposals stay hidden", () => {
  const m = block([rec("a", 2, 1, [bad("bb-squat"), good("bench")]), rec("a", 3, 2, [bad("bb-squat", 5), good("bench")])],
    { dismissedProposals: ["recovery_session:Quads:3"] });
  assert.deepEqual(proposalsFor({ meso: m, week: 3, lookup }), []);
  const other = proposalsFor({ meso: { ...m, dismissedProposals: ["recovery_session:Quads:2"] }, week: 3, lookup });
  assert.equal(other.length, 1, "a dismissal from another week does not hide this one");
});

test("an accepted recovery session stops the same muscle from being proposed again", () => {
  const m = block([rec("a", 2, 1, [bad("bb-squat"), good("bench")]), rec("a", 3, 2, [bad("bb-squat", 5), good("bench")])],
    { recoveryWeeks: [{ muscle: "Quads", week: 3 }] });
  assert.deepEqual(proposalsFor({ meso: m, week: 3, lookup }), []);
});

test("no proposals on the deload week", () => {
  const m = block([rec("a", 4, 1, [bad("bb-squat"), bad("rdl")]), rec("a", 5, 2, [bad("bb-squat", 5), bad("rdl", 5)])]);
  assert.deepEqual(proposalsFor({ meso: m, week: 5, lookup }), []);
});

const twoBad = (week1: number, week2: number, trained: string[] = ["bench", "row"]) => [
  rec("a", week1, week1 * 10, [bad("bb-squat"), bad("rdl"), ...trained.map(good)]),
  rec("a", week2, week2 * 10, [bad("bb-squat", 5), bad("rdl", 5), ...trained.map(good)]),
];

test("more than half the trained muscles needing recovery proposes an early deload", () => {
  // Quads and Hamstrings are bad; Chest is fine. 2 of 3 is more than half.
  const m = block(twoBad(2, 3, ["bench"]));
  const ps = proposalsFor({ meso: m, week: 3, lookup });
  assert.deepEqual(kinds(ps), ["early_deload"], "deload replaces the individual recovery proposals");
  assert.equal(ps[0].id, "early_deload:all:3");
  assert.deepEqual([...ps[0].muscles].sort(), ["Hamstrings", "Quads"]);
  assertPlain(ps[0].title);
  assertPlain(ps[0].body);
});

test("exactly half is not enough for an early deload", () => {
  // 2 bad of 4 trained.
  const m = block(twoBad(2, 3, ["bench", "row"]));
  assert.deepEqual(kinds(proposalsFor({ meso: m, week: 3, lookup })), ["recovery_session", "recovery_session"]);
});

test("accepted recovery sessions in the last 2 weeks count toward an early deload", () => {
  const records = [rec("a", 2, 1, [good("bb-squat"), good("rdl"), good("bench")]), rec("a", 3, 2, [good("bb-squat"), good("rdl"), good("bench")])];
  const withAccepted = block(records, { recoveryWeeks: [{ muscle: "Quads", week: 2 }, { muscle: "Hamstrings", week: 3 }] });
  assert.deepEqual(kinds(proposalsFor({ meso: withAccepted, week: 3, lookup })), ["early_deload"]);
  const old = block(records, { recoveryWeeks: [{ muscle: "Quads", week: 1 }, { muscle: "Hamstrings", week: 1 }] });
  assert.deepEqual(proposalsFor({ meso: old, week: 3, lookup }), [], "week 1 is outside the last 2 weeks");
});

test("one muscle alone never triggers an early deload", () => {
  const m = block([rec("a", 2, 1, [bad("bb-squat")]), rec("a", 3, 2, [bad("bb-squat", 5)])]);
  assert.deepEqual(kinds(proposalsFor({ meso: m, week: 3, lookup })), ["recovery_session"]);
});

test("a dismissed early deload stays hidden and falls back to nothing louder", () => {
  const m = block(twoBad(2, 3, ["bench"]), { dismissedProposals: ["early_deload:all:3"] });
  const ps = proposalsFor({ meso: m, week: 3, lookup });
  assert.ok(!kinds(ps).includes("early_deload"));
});

test("an early deload is not offered when it would leave a block under 3 weeks", () => {
  const m = block(twoBad(1, 2, ["bench"]));
  assert.ok(!kinds(proposalsFor({ meso: m, week: 2, lookup })).includes("early_deload"));
});

test("suggestEarlyDeload keeps its signature and follows the new rule", () => {
  const m = block(twoBad(2, 3, ["bench"]));
  const yes = suggestEarlyDeload(m, 3, lookup);
  assert.equal(yes.suggest, true);
  assertPlain(yes.reason);
  assert.equal(suggestEarlyDeload({ ...m, dismissedProposals: ["early_deload:all:3"] }, 3, lookup).suggest, false);
  assert.equal(suggestEarlyDeload(m, 5, lookup).suggest, false, "never on the deload week");
  assert.equal(suggestEarlyDeload(block([rec("a", 3, 1, [bad("bb-squat")])]), 3, lookup).suggest, false, "one bad day is not enough");
});

test("every string the engine writes is free of jargon", () => {
  const all: string[] = [];
  for (const diet of ["hypercaloric", "hypocaloric", "maintenance"] as Diet[]) {
    for (const s of [0, 1, 2] as Soreness[]) for (const p of [0, 1, 2, 3] as const) {
      all.push(decide(s, p, diet).reason, decide(s, p, diet, meso({ Chest: [8, 10, 20, 4] })).reason, decide(s, p, diet, meso({ Chest: [8, 8, 8, 4] })).reason);
    }
    for (let stim = 0; stim <= 9; stim++) all.push(decide(undefined, undefined, diet, meso(), 2, { stimulus: stim }).reason);
  }
  assert.ok(all.length > 100);
  for (const text of all) assertPlain(text);
  void LANDMARKS;
});

// ---- decideNextWeek (the call the app makes) ---------------------------------------------

test("decideNextWeek uses last week's performance and the new check-in", () => {
  const m = meso();
  m.completedWorkouts = [rec("a", 2, 1, [wex("bench", same(3, { target: 10, reps: 12 }), 2)])];
  m.volumeProgression = { ...m.volumeProgression, Quads: [0, 0, 0, 0] };
  const all = Object.fromEntries(Object.keys(m.volumeProgression).map(k => [k, CHEST])) as Record<MuscleGroup, VolumeLandmarks>;
  const ds = decideNextWeek({ meso: m, week: 3, lookup, dietPhase: "hypercaloric", landmarks: all, checkIn: { Chest: 0 } });
  const chest = ds.find(d => d.muscle === "Chest")!;
  assert.equal(chest.setDelta, 3);
  assert.equal(chest.weeklySets, 15);
  assert.ok(!ds.some(d => d.muscle === "Quads"), "muscles with no planned sets are skipped");
  const noCheckIn = decideNextWeek({ meso: m, week: 3, lookup, dietPhase: "hypercaloric", landmarks: all, checkIn: {} });
  assert.equal(noCheckIn.find(d => d.muscle === "Chest")!.setDelta, 0, "no check-in, no change");
});

test("decideNextWeek after week 1 uses the stimulus check and soreness", () => {
  const m = meso();
  const bench = { ...wex("bench", same(3, { target: 10, reps: 10 }), 2), stimulus: { challenge: 1, pump: 1 } as const };
  m.completedWorkouts = [rec("a", 1, 1, [bench])];
  const all = Object.fromEntries(Object.keys(m.volumeProgression).map(k => [k, CHEST])) as Record<MuscleGroup, VolumeLandmarks>;
  const chest = decideNextWeek({ meso: m, week: 2, lookup, dietPhase: "maintenance", landmarks: all, checkIn: { Chest: 0 } }).find(d => d.muscle === "Chest")!;
  assert.equal(chest.setDelta, 3, "score 2 is in the 0-3 band");
  const sore = decideNextWeek({ meso: m, week: 2, lookup, dietPhase: "maintenance", landmarks: all, checkIn: { Chest: 2 } }).find(d => d.muscle === "Chest")!;
  assert.equal(sore.setDelta, 0, "score 1+1+3 = 5 progresses normally");
});
