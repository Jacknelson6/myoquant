// Effective volume landmarks: experience defaults, then what the lifter's training taught us (learned limit),
// then any manual override (wins), then the eating phase. One function, read by the app and the AI connector.
import assert from "node:assert/strict";
import test from "node:test";
import { ADAPT, learnLimits, shiftLandmarks } from "../src/lib/training/engine/adapt.ts";
import { PHASE_EFFECTS, landmarksFor } from "../src/lib/training/engine/phase.ts";
import { baseLandmarks, effectiveLandmarks, lifterOverrides, limitChangeLine, limitChanges, limitLineFor } from "../src/lib/training/landmarks.ts";
import { decideWeek, explainWeek } from "../src/lib/training/lifecycle.ts";
import { buildReviewInput } from "../src/lib/review/input.ts";
import { prepareChange } from "../src/lib/agents/domain.ts";
import { calculateAllVolumeProgressions } from "../src/lib/volume-calc.ts";
import type {
  CompletedWorkoutRecord, Exercise, Mesocycle, MuscleGroup, RestCheckin, Soreness, UserProfile, VolumeLandmarks,
} from "../src/lib/training/types.ts";
import { VOLUME_DEFAULTS } from "../src/lib/volume-defaults.ts";
import { getExerciseById } from "../src/lib/exercises.ts";
import { applyPatch, fixtureSnapshot, NOW } from "./fixtures.ts";
import { progressFor } from "../src/lib/progress/engine.ts";
import { musclesForRestCheckin } from "../src/lib/training/rest-checkin.ts";

const lookup = (id: string) => (id.startsWith("bench") ? ({ id, primaryMuscle: "Chest", secondaryMuscles: [] } as unknown as Exercise) : undefined);
const JARGON = /\b(RIR|MEV|MAV|MRV|MV)\b|\u2014/;

function profile(over: Partial<UserProfile> = {}): UserProfile {
  return { name: "Lifter", trainingAge: "intermediate", goal: "hypertrophy", availableDays: 4, dietPhase: "maintenance",
    weightUnit: "kg", volumeLandmarks: structuredClone(VOLUME_DEFAULTS.intermediate), ...over };
}

interface WeekLog { sets: number; reps: number; target: number; soreness?: Soreness }

/** One Chest workout per week. `soreness` is the check-in carried by that week's session (how last week healed). */
function block(id: string, weeks: WeekLog[], opts: { createdAt?: number; durationWeeks?: number; active?: boolean } = {}): Mesocycle {
  const durationWeeks = opts.durationWeeks ?? 6;
  const createdAt = opts.createdAt ?? NOW;
  const records: CompletedWorkoutRecord[] = weeks.map((w, i) => ({
    workoutId: "w-a", week: i + 1, completedAt: createdAt + (i + 1) * 1000,
    checkIn: w.soreness === undefined ? undefined : { Chest: w.soreness },
    exercises: [{ exerciseId: "bench", targetSets: w.sets, targetReps: w.target,
      sets: Array.from({ length: w.sets }, () => ({ weight: 100, reps: w.reps, completed: true, target: { weight: 100, reps: w.target } })) }],
  }));
  return {
    id, name: id, split: "Custom", durationWeeks, startWeek: 0, createdAt, active: opts.active ?? false,
    workouts: [{ id: "w-a", name: "Push", dayOfWeek: 1, completed: false, exercises: [{ exerciseId: "bench", targetSets: 12, targetReps: 10, sets: [] }] }],
    volumeProgression: { Chest: [12, 14, 16, 18, 20, 6] } as Mesocycle["volumeProgression"],
    completedWorkouts: records,
  };
}

/** Five hard weeks at `sets`, beating targets with fresh muscles, then a deload: "recovers fast". */
const fastBlock = (id: string, sets = 18, createdAt = NOW) => block(id, [
  { sets, reps: 12, target: 10 }, { sets, reps: 13, target: 11, soreness: 0 }, { sets, reps: 14, target: 12, soreness: 0 },
  { sets, reps: 15, target: 13, soreness: 0 }, { sets, reps: 16, target: 14, soreness: 0 }, { sets: 6, reps: 10, target: 10, soreness: 0 },
], { createdAt });

/** Reps falling week on week and still sore at the next session: "struggles to recover". */
const slowBlock = (id: string, sets = 14, createdAt = NOW) => block(id, [
  { sets, reps: 12, target: 12 }, { sets, reps: 11, target: 12, soreness: 2 }, { sets, reps: 10, target: 12, soreness: 2 },
  { sets, reps: 9, target: 12, soreness: 2 }, { sets, reps: 8, target: 12, soreness: 2 }, { sets: 6, reps: 8, target: 8, soreness: 2 },
], { createdAt });

/** Neither direction: on target, healed just in time. */
const quietBlock = (id: string, createdAt = NOW) => block(id, [
  { sets: 12, reps: 10, target: 10 }, { sets: 12, reps: 11, target: 11, soreness: 1 }, { sets: 12, reps: 12, target: 12, soreness: 1 },
  { sets: 12, reps: 13, target: 13, soreness: 1 }, { sets: 12, reps: 14, target: 14, soreness: 1 }, { sets: 6, reps: 10, target: 10, soreness: 1 },
], { createdAt });

const chestBase = (p: UserProfile, mesocycles: Mesocycle[] = []) => baseLandmarks({ profile: p, mesocycles, lookup }).Chest;
const chest = (p: UserProfile, mesocycles: Mesocycle[] = []) => effectiveLandmarks({ profile: p, mesocycles, lookup }).Chest;

// ---- Eating phase ---------------------------------------------------------------------------

test("the eating phase table is the one documented place for the numbers", () => {
  assert.deepEqual(Object.keys(PHASE_EFFECTS).sort(), ["hypercaloric", "hypocaloric", "maintenance"]);
  for (const k of ["mv", "mev"] as const) for (const phase of Object.values(PHASE_EFFECTS)) assert.equal(phase[k], 1, "Keep and Grow do not move");
  assert.ok(PHASE_EFFECTS.hypocaloric.mrv >= 0.8 && PHASE_EFFECTS.hypocaloric.mrv <= 0.85, "cutting lowers the limit 15 to 20 percent");
  assert.ok(PHASE_EFFECTS.hypocaloric.mav < 1);
  assert.equal(PHASE_EFFECTS.hypercaloric.mrv, 1.1, "gaining raises the limit about 10 percent");
  assert.deepEqual(PHASE_EFFECTS.maintenance, { mv: 1, mev: 1, mav: 1, mrv: 1, setStep: "middle", loadRepBuffer: 0 });
});

test("maintaining is the baseline for every experience level", () => {
  for (const age of ["beginner", "intermediate", "advanced"] as const) {
    assert.deepEqual(effectiveLandmarks({ profile: profile({ trainingAge: age, volumeLandmarks: structuredClone(VOLUME_DEFAULTS[age]) }) }), VOLUME_DEFAULTS[age]);
  }
});

test("cutting lowers Sweet spot and Limit, keeps Keep and Grow", () => {
  const cut = chest(profile({ dietPhase: "hypocaloric" }));
  assert.deepEqual(cut, { mv: 4, mev: 8, mav: 14, mrv: 17 });
});

test("gaining raises the Limit about 10 percent, keeps Keep and Grow", () => {
  const gain = chest(profile({ dietPhase: "hypercaloric" }));
  assert.equal(gain.mrv, 22);
  assert.equal(gain.mev, 8);
  assert.equal(gain.mv, 4);
  assert.ok(gain.mav >= 16 && gain.mav <= gain.mrv);
});

test("phase-shifted landmarks stay in order for every small window", () => {
  for (const phase of ["hypocaloric", "maintenance", "hypercaloric"] as const) {
    for (const base of [{ mv: 0, mev: 2, mav: 4, mrv: 5 }, { mv: 2, mev: 4, mav: 5, mrv: 6 }, { mv: 6, mev: 10, mav: 22, mrv: 26 }]) {
      const l = landmarksFor(base, phase);
      assert.ok(l.mv <= l.mev && l.mev <= l.mav && l.mav <= l.mrv, `${phase} ${JSON.stringify(l)}`);
    }
  }
});

// ---- Experience and overrides --------------------------------------------------------------------

test("landmarks follow experience live, even when the stored copy is an older experience's defaults", () => {
  const p = profile({ trainingAge: "advanced", volumeLandmarks: structuredClone(VOLUME_DEFAULTS.intermediate) });
  assert.deepEqual(chest(p), VOLUME_DEFAULTS.advanced.Chest);
  assert.deepEqual(lifterOverrides(p), {});
});

test("a lifter-edited muscle is an override: it survives an experience change and the phase still applies", () => {
  const edited: VolumeLandmarks = { mv: 5, mev: 9, mav: 17, mrv: 21 };
  const p = profile({ volumeLandmarks: { ...structuredClone(VOLUME_DEFAULTS.intermediate), Chest: edited } });
  assert.deepEqual(lifterOverrides(p), { Chest: edited });
  const advanced = { ...p, trainingAge: "advanced" as const };
  assert.deepEqual(chest(advanced), edited, "the override wins over the new defaults");
  assert.deepEqual(effectiveLandmarks({ profile: advanced }).Back, VOLUME_DEFAULTS.advanced.Back, "other muscles follow experience");
  assert.deepEqual(chest({ ...advanced, dietPhase: "hypocaloric" }), landmarksFor(edited, "hypocaloric"));
});

test("malformed stored landmarks fall back to the defaults", () => {
  const p = profile({ volumeLandmarks: { Chest: { mv: 1 } } as unknown as UserProfile["volumeLandmarks"] });
  assert.deepEqual(chest(p), VOLUME_DEFAULTS.intermediate.Chest);
});

// ---- Learned limit: each signal moves it the right way ------------------------------------------

test("no history, or a quiet block, leaves the limit where experience puts it", () => {
  assert.deepEqual(chestBase(profile()), VOLUME_DEFAULTS.intermediate.Chest);
  assert.deepEqual(chestBase(profile(), [quietBlock("q")]), VOLUME_DEFAULTS.intermediate.Chest);
});

test("progressing at the top of the range with low soreness for weeks raises the limit", () => {
  const l = chestBase(profile(), [fastBlock("f")]);
  assert.ok(l.mrv > 20, `limit went up: ${l.mrv}`);
  assert.equal(l.mev, 8, "Grow does not move");
  assert.equal(l.mv, 4, "Keep does not move");
  assert.ok(l.mav >= 16 && l.mav <= l.mrv);
});

test("training well below the top of the range is not evidence of a higher limit", () => {
  assert.equal(chestBase(profile(), [fastBlock("f", 10)]).mrv, 20);
});

test("repeated soreness and falling reps lower the limit", () => {
  const l = chestBase(profile(), [slowBlock("s")]);
  assert.ok(l.mrv < 20, `limit came down: ${l.mrv}`);
  assert.ok(l.mrv >= l.mav && l.mav >= l.mev);
});

test("still sore at the next session lowers the limit on its own", () => {
  const sore = block("s", [12, 12, 12, 12, 12].map((sets, i) => ({ sets, reps: 10 + i, target: 10 + i, soreness: i ? 2 as const : undefined }))
    .concat([{ sets: 6, reps: 10, target: 10, soreness: 2 }]));
  assert.ok(chestBase(profile(), [sore]).mrv < 20);
});

test("falling reps lower the limit on their own", () => {
  const falling = block("s", [12, 11, 10, 9, 8].map((reps, i) => ({ sets: 12, reps, target: 12, soreness: i ? 1 as const : undefined }))
    .concat([{ sets: 6, reps: 8, target: 8, soreness: 1 }]));
  assert.ok(chestBase(profile(), [falling]).mrv < 20);
});

test("a week one check that says far too much counts against the limit", () => {
  const meso = slowBlock("s");
  meso.completedWorkouts![0].exercises[0].stimulus = { challenge: 3, pump: 3 };
  const withCheck = learnLimits({ mesocycles: [meso], lookup, defaults: VOLUME_DEFAULTS.intermediate }).Chest.shift;
  assert.ok(withCheck < 0);
});

test("accepted lighter days count against the limit", () => {
  const meso = quietBlock("q");
  meso.recoveryWeeks = [{ muscle: "Chest", week: 2 }, { muscle: "Chest", week: 3 }];
  assert.ok(chestBase(profile(), [meso]).mrv < 20);
});

test("the reference is the sets actually trained, not the plan", () => {
  // The plan says 20 a week, but the lifter only ever did 10 and was fine: no evidence for more.
  const meso = fastBlock("f", 10);
  meso.volumeProgression = { Chest: [20, 20, 20, 20, 20, 6] } as Mesocycle["volumeProgression"];
  assert.equal(chestBase(profile(), [meso]).mrv, 20);
});

// ---- Bounded steps and hysteresis --------------------------------------------------------------------

test("each change is 1 or 2 sets, and the total stays within the bounds", () => {
  const blocks = Array.from({ length: 8 }, (_, i) => fastBlock(`f${i}`, 26, NOW + i * 100_000));
  const learned = learnLimits({ mesocycles: blocks, lookup, defaults: VOLUME_DEFAULTS.intermediate }).Chest;
  for (const c of learned.changes) assert.ok(Math.abs(c.delta) >= 1 && Math.abs(c.delta) <= ADAPT.maxStep, `step ${c.delta}`);
  assert.equal(learned.shift, ADAPT.maxUp);
  assert.equal(chestBase(profile(), blocks).mrv, 20 + ADAPT.maxUp);

  const bad = Array.from({ length: 8 }, (_, i) => slowBlock(`s${i}`, 12, NOW + i * 100_000));
  const down = learnLimits({ mesocycles: bad, lookup, defaults: VOLUME_DEFAULTS.intermediate }).Chest;
  assert.ok(down.shift >= -ADAPT.maxDown, `never below the floor: ${down.shift}`);
  const l = chestBase(profile(), bad);
  assert.ok(l.mrv >= l.mev + ADAPT.minHeadroom, "Limit stays above Grow");
});

test("hysteresis: after going up, one mixed block does not bring it straight back down", () => {
  const up = fastBlock("f", 18, NOW);
  // Two sore weeks: enough to lower a fresh limit, not enough to reverse one that just went up.
  const mixed = block("m", [
    { sets: 12, reps: 10, target: 10 }, { sets: 12, reps: 11, target: 11, soreness: 2 }, { sets: 12, reps: 12, target: 12, soreness: 2 },
    { sets: 12, reps: 13, target: 13, soreness: 1 }, { sets: 12, reps: 14, target: 14, soreness: 1 }, { sets: 6, reps: 10, target: 10, soreness: 1 },
  ], { createdAt: NOW + 100_000 });
  const afterUp = chestBase(profile(), [up]).mrv;
  assert.equal(chestBase(profile(), [up, mixed]).mrv, afterUp, "held");
  assert.ok(chestBase(profile(), [mixed]).mrv < 20, "the same block alone does lower a fresh limit");
});

test("mid-block, only a strong run of signals moves it, and from the next week on", () => {
  const meso = slowBlock("s");
  meso.active = true;
  meso.completedWorkouts = meso.completedWorkouts!.slice(0, 4); // weeks 1-4 done, block running
  const at = (week: number) => learnLimits({ mesocycles: [meso], lookup, defaults: VOLUME_DEFAULTS.intermediate, until: { mesocycleId: "s", week } }).Chest;
  assert.equal(at(3).shift, 0, "two rough weeks mid-block: wait for the block to end");
  assert.ok(at(4).shift < 0, "three rough weeks in a row: the limit comes down for week 4");
  assert.equal(at(4).changes[0].week, 4);
});

// ---- Wiring: the weekly set decision, history, and the AI connector ---------------------------------

function midBlock(): { meso: Mesocycle; p: UserProfile } {
  const meso = block("live", [
    { sets: 12, reps: 10, target: 10 }, { sets: 14, reps: 11, target: 11, soreness: 0 },
  ], { active: true, durationWeeks: 6 });
  meso.adaptiveSets = { Chest: [12, 14, 16, 18, 20, 6] };
  meso.decidedWeeks = [2];
  meso.volumeProgression = { Chest: [12, 14, 16, 18, 22, 6] } as Mesocycle["volumeProgression"];
  // Week 3 has room for 30 Chest sets, so only the landmarks cap the decision.
  const roomy = (id: string, day: number) => ({ id, name: id, dayOfWeek: day, completed: false,
    exercises: ["bench", "bench-incline", "bench-db"].map(exerciseId => ({ exerciseId, targetSets: 3, targetReps: 10, sets: [] })) });
  meso.weekWorkouts = { "3": [{ ...roomy("w-a", 1) }, roomy("w-b", 3), roomy("w-c", 5)] };
  return { meso, p: profile() };
}

test("changing experience mid-block takes effect from the next decision and leaves decided weeks alone", () => {
  const { meso, p } = midBlock();
  // Week 3 asks for more sets than a beginner's limit allows.
  meso.adaptiveSets = { Chest: [12, 18, 18, 18, 22, 6] };
  const beginner = { ...p, trainingAge: "beginner" as const };
  const decided = decideWeek({ meso, week: 3, profile: beginner, checkIn: { Chest: 0 }, lookup, mesocycles: [meso] });
  assert.equal(decided.adaptiveSets!.Chest![2], VOLUME_DEFAULTS.beginner.Chest.mrv, "week 3 uses the beginner limit");
  assert.equal(decided.adaptiveSets!.Chest![1], 18, "week 2 as decided");
  assert.deepEqual(meso.completedWorkouts, decided.completedWorkouts, "history untouched");
});

test("cutting mid-block caps the next decision at the cut limit", () => {
  const { meso, p } = midBlock();
  meso.adaptiveSets = { Chest: [12, 20, 20, 20, 22, 6] };
  const decided = decideWeek({ meso, week: 3, profile: { ...p, dietPhase: "hypocaloric" }, checkIn: { Chest: 0 }, lookup, mesocycles: [meso] });
  assert.equal(decided.adaptiveSets!.Chest![2], 17);
});

test("the weekly set decision uses the learned limit, and explainWeek replays it", () => {
  const history = fastBlock("old", 18, NOW - 1_000_000);
  const { meso, p } = midBlock();
  meso.adaptiveSets = { Chest: [12, 22, 22, 22, 22, 6] };
  const learnedLimit = chestBase(p, [history]).mrv;
  assert.ok(learnedLimit > 20);
  const decided = decideWeek({ meso, week: 3, profile: p, checkIn: { Chest: 0 }, lookup, mesocycles: [history, meso] });
  assert.equal(decided.adaptiveSets!.Chest![2], Math.min(learnedLimit, 22 + 1));
  const without = decideWeek({ meso, week: 3, profile: p, checkIn: { Chest: 0 }, lookup, mesocycles: [meso] });
  assert.equal(without.adaptiveSets!.Chest![2], 20, "default limit without that history");
  const explained = explainWeek({ meso: decided, week: 3, profile: p, lookup, mesocycles: [history, decided] });
  assert.ok(explained.muscles.find(m => m.muscle === "Chest")!.action, "replay matches the saved decision");
});

test("the AI connector plans and checks against the same effective landmarks", () => {
  const state = fixtureSnapshot();
  state.profile!.dietPhase = "hypocaloric";
  state.profile!.trainingAge = "advanced";
  const effective = effectiveLandmarks({ profile: state.profile!, mesocycles: state.mesocycles });
  const created = applyPatch(state, prepareChange(state, { action: "create_routine", name: "Cut block", split: "Custom", durationWeeks: 5,
    workouts: [{ name: "Push", dayOfWeek: 1, exercises: [{ exerciseId: "bb-flat-bench", targetSets: 4, targetReps: 10 }] }] }, NOW).patch);
  const meso = created.mesocycles.find(m => m.name === "Cut block")!;
  const priorities = Object.fromEntries(Object.keys(effective).map(m => [m, "normal"])) as Record<MuscleGroup, "normal">;
  assert.deepEqual(meso.volumeProgression, calculateAllVolumeProgressions(effective, 5, priorities));
});

test("the AI connector's weekly decision matches the app's", () => {
  const state = fixtureSnapshot();
  state.profile!.dietPhase = "hypocaloric";
  const meso = state.mesocycles[0];
  meso.adaptiveSets = Object.fromEntries(Object.keys(meso.volumeProgression).map(m => [m, [8, 30, 30, 4]])) as Mesocycle["adaptiveSets"];
  for (const w of meso.workouts) meso.completedWorkouts!.push({ workoutId: w.id, week: 1, completedAt: NOW - 500, exercises: [] });
  const app = decideWeek({ meso, week: 2, profile: state.profile, lookup: getExerciseById, mesocycles: state.mesocycles });
  const after = applyPatch(state, prepareChange(state, { action: "start_workout", mesocycleId: meso.id, workoutId: "workout-a", week: 2 }, NOW).patch);
  assert.deepEqual(after.mesocycles[0].adaptiveSets, app.adaptiveSets);
});

// ---- Telling the lifter, once, in plain words ---------------------------------------------------------

test("a limit change becomes one plain line using glossary words", () => {
  const up = limitChanges({ profile: profile(), mesocycles: [fastBlock("f")], lookup });
  assert.equal(up.length, 1);
  const line = limitChangeLine(up[0]);
  assert.match(line, /^Chest recovers fast, so your limit went up [12] sets?\.$/);
  assert.doesNotMatch(line, JARGON);
  const down = limitChanges({ profile: profile(), mesocycles: [slowBlock("s")], lookup });
  assert.match(limitChangeLine(down[0]), /^Chest needed more time to recover, so your limit came down [12] sets?\.$/);
});

test("an overridden muscle reports no learned changes: the lifter's numbers win", () => {
  const p = profile({ volumeLandmarks: { ...structuredClone(VOLUME_DEFAULTS.intermediate), Chest: { mv: 5, mev: 9, mav: 17, mrv: 21 } } });
  assert.deepEqual(limitChanges({ profile: p, mesocycles: [fastBlock("f")], lookup }), []);
  assert.equal(chestBase(p, [fastBlock("f")]).mrv, 21);
});

test("the coach shows a limit change once: in the week it applies, or when its block is finished", () => {
  const changes = [
    { muscle: "Chest" as const, delta: -1, mesocycleId: "a", week: 4 },
    { muscle: "Back" as const, delta: 2, mesocycleId: "a", week: 6 },
  ];
  assert.equal(limitLineFor(changes, { mesocycleId: "a", week: 4, blockComplete: false }), "Chest needed more time to recover, so your limit came down 1 set.");
  assert.equal(limitLineFor(changes, { mesocycleId: "a", week: 5, blockComplete: false }), null, "gone the week after");
  assert.equal(limitLineFor(changes, { mesocycleId: "a", week: 6, blockComplete: true }), "Back recovers fast, so your limit went up 2 sets.");
  assert.equal(limitLineFor(changes, { mesocycleId: "b", week: 1, blockComplete: false }), null, "not in another block");
});

// ---- Rest day check-ins and "Recovering well?" teach the limit (#85) ------------------------------------

const DAY = 86_400_000;
/** Monday 6 pm local, so whole days later land on the expected local dates. */
const START = new Date(2026, 0, 5, 18).getTime();
const dayKey = (t: number) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

/** One Chest session a week, a week apart, from START. The block ends with its deload. */
function weekly(id: string, weeks: WeekLog[], createdAt = START - DAY): Mesocycle {
  const meso = block(id, weeks, { createdAt });
  meso.completedWorkouts!.forEach((r, i) => { r.completedAt = createdAt + DAY + i * 7 * DAY; });
  return meso;
}
/** A rest day check-in rating Chest `days` calendar days after each of the given weeks' sessions. */
const restAfter = (meso: Mesocycle, weeks: number[], days: number, soreness: Soreness): RestCheckin[] => weeks.map(w => {
  const at = meso.completedWorkouts!.find(r => r.week === w)!.completedAt;
  return { day: dayKey(at + days * DAY), soreness: { Chest: soreness }, updatedAt: at + days * DAY };
});
const shiftLandmarksFor = (shift: number) => shiftLandmarks(VOLUME_DEFAULTS.intermediate.Chest, shift);
const learnedChest = (mesocycles: Mesocycle[], restCheckins?: RestCheckin[]) =>
  learnLimits({ mesocycles, lookup, defaults: VOLUME_DEFAULTS.intermediate, restCheckins }).Chest;

/** On target, healed just in time at each next session: neither direction on its own. */
const steady = (id: string, sets = 12) => weekly(id, [
  { sets, reps: 10, target: 10 }, { sets, reps: 11, target: 11, soreness: 1 }, { sets, reps: 12, target: 12, soreness: 1 },
  { sets, reps: 13, target: 13, soreness: 1 }, { sets, reps: 14, target: 14, soreness: 1 }, { sets: 6, reps: 10, target: 10, soreness: 1 },
]);

test("Sore two or more days after training pulls that muscle's limit down", () => {
  const meso = steady("s");
  assert.equal(learnedChest([meso]).shift, 0, "steady on its own");
  assert.ok(learnedChest([meso], restAfter(meso, [1, 2, 3, 4], 2, 2)).shift < 0, "lingering soreness lowers it");
  assert.ok(learnedChest([meso], restAfter(meso, [1, 2, 3], 3, 2)).shift < 0, "three days later counts too");
});

test("Sore the day after training is normal and does not move the limit", () => {
  const meso = steady("s");
  assert.equal(learnedChest([meso], restAfter(meso, [1, 2, 3, 4], 1, 2)).shift, 0);
});

/** Hard weeks at 18 sets, beating targets, but the pre-workout check-in was skipped every time. */
const skipped = (id: string) => weekly(id, [
  { sets: 18, reps: 12, target: 10 }, { sets: 18, reps: 13, target: 11 }, { sets: 18, reps: 14, target: 12 },
  { sets: 18, reps: 15, target: 13 }, { sets: 18, reps: 16, target: 14 }, { sets: 6, reps: 10, target: 10 },
]);

test("Fresh within two days counts toward up, with the performance and Sweet spot conditions", () => {
  const meso = skipped("f");
  assert.equal(learnedChest([meso]).shift, 0, "no soreness evidence, no move");
  assert.ok(learnedChest([meso], restAfter(meso, [1, 2, 3, 4], 2, 0)).shift > 0, "quick recovery raises it");
  assert.equal(learnedChest([meso], restAfter(meso, [1, 2, 3, 4], 3, 0)).shift, 0, "Fresh three days later is not quick");
  const light = weekly("l", [10, 10, 10, 10, 10, 6].map((sets, i) => ({ sets, reps: 12 + i, target: 10 + i })));
  assert.equal(learnedChest([light], restAfter(light, [1, 2, 3, 4], 1, 0)).shift, 0, "below the Sweet spot is no evidence for more");
});

test("a Yes to Recovering well? counts as an up signal for that muscle and week", () => {
  const meso = steady("y", 18);
  assert.equal(learnedChest([meso]).shift, 0);
  meso.goodRecoveryWeeks = [1, 2, 3].map(week => ({ muscle: "Chest" as const, week }));
  assert.ok(learnedChest([meso]).shift > 0);
  meso.goodRecoveryWeeks = [1, 2, 3].map(week => ({ muscle: "Back" as const, week }));
  assert.equal(learnedChest([meso]).shift, 0, "another muscle's Yes does not count");
});

test("a Yes does not outweigh lingering soreness in the same week", () => {
  const meso = steady("y", 18);
  meso.goodRecoveryWeeks = [1, 2, 3, 4].map(week => ({ muscle: "Chest" as const, week }));
  assert.ok(learnedChest([meso], restAfter(meso, [1, 2, 3, 4], 2, 2)).shift < 0);
});

test("check-ins and Yes marks keep every cap: step size, total shift and the gap above Grow", () => {
  const ups = Array.from({ length: 8 }, (_, i) => { const m = skipped(`u${i}`); m.createdAt = START + i * 100 * DAY;
    m.completedWorkouts!.forEach((r, w) => { r.completedAt = m.createdAt + DAY + w * 7 * DAY; }); m.goodRecoveryWeeks = [1, 2, 3, 4].map(week => ({ muscle: "Chest" as const, week })); return m; });
  const up = learnedChest(ups, ups.flatMap(m => restAfter(m, [1, 2, 3, 4], 1, 0)));
  for (const c of up.changes) assert.ok(Math.abs(c.delta) >= 1 && Math.abs(c.delta) <= ADAPT.maxStep);
  assert.equal(up.shift, ADAPT.maxUp);
  const downs = ups.map(m => { const s = structuredClone(m); s.goodRecoveryWeeks = []; return s; });
  const down = learnedChest(downs, downs.flatMap(m => restAfter(m, [1, 2, 3, 4], 2, 2)));
  for (const c of down.changes) assert.ok(Math.abs(c.delta) <= ADAPT.maxStep);
  const l = shiftLandmarksFor(down.shift);
  assert.ok(down.shift >= -ADAPT.maxDown && l.mrv >= l.mev + ADAPT.minHeadroom);
});

test("a decision for a week does not learn from check-ins made after that week began", () => {
  const meso = steady("s");
  meso.active = true;
  meso.completedWorkouts = meso.completedWorkouts!.slice(0, 5);
  const at = (rest: RestCheckin[]) => learnLimits({ mesocycles: [meso], lookup, defaults: VOLUME_DEFAULTS.intermediate, until: { mesocycleId: "s", week: 4 }, restCheckins: rest }).Chest.shift;
  assert.ok(at(restAfter(meso, [1, 2, 3], 2, 2)) < 0, "three lingering weeks in a row move it mid-block");
  // Week 3's rating given only after week 4's Session: a decision for week 4 could not have known it.
  const late = [...restAfter(meso, [1, 2], 2, 2), ...restAfter(meso, [4], 1, 2)];
  assert.equal(at(late), 0, "week 3 rated late is not known yet");
});

test("the landmarks and the Home limit line learn from rest day check-ins", () => {
  const meso = steady("s");
  const rest = restAfter(meso, [1, 2, 3, 4], 2, 2);
  assert.equal(effectiveLandmarks({ profile: profile(), mesocycles: [meso], lookup }).Chest.mrv, 20);
  assert.ok(effectiveLandmarks({ profile: profile(), mesocycles: [meso], lookup, restCheckins: rest }).Chest.mrv < 20);
  const changes = limitChanges({ profile: profile(), mesocycles: [meso], lookup, restCheckins: rest });
  assert.equal(changes.length, 1);
  assert.equal(changes[0].week, 4, "three lingering weeks in a row: down from week 4");
  assert.match(limitLineFor(changes, { mesocycleId: "s", week: 4, blockComplete: false })!, /^Chest needed more time to recover, so your limit came down [12] sets?\.$/);
});

test("the weekly set decision and its replay use the limit the check-ins taught", () => {
  const history = steady("old");
  const rest = restAfter(history, [1, 2, 3, 4], 2, 2);
  const learned = chestBase(profile(), [history]).mrv;
  const lowered = baseLandmarks({ profile: profile(), mesocycles: [history], lookup, restCheckins: rest }).Chest.mrv;
  assert.ok(lowered < learned);
  const { meso, p } = midBlock();
  meso.createdAt = START + 100 * DAY;
  meso.adaptiveSets = { Chest: [12, 22, 22, 22, 22, 6] };
  const decided = decideWeek({ meso, week: 3, profile: p, checkIn: { Chest: 0 }, lookup, mesocycles: [history, meso], restCheckins: rest });
  assert.equal(decided.adaptiveSets!.Chest![2], lowered);
  const explained = explainWeek({ meso: decided, week: 3, profile: p, lookup, mesocycles: [history, decided], restCheckins: rest });
  assert.ok(explained.muscles.find(m => m.muscle === "Chest")!.action, "replay matches the saved decision");
});

test("the AI connector plans against the limits the check-ins taught, like the app", () => {
  const state = fixtureSnapshot();
  const blocks = [0, 1, 2].map(i => { const m = steady(`old${i}`); m.createdAt = START + i * 100 * DAY;
    m.completedWorkouts!.forEach((r, w) => { r.completedAt = m.createdAt + DAY + w * 7 * DAY; for (const e of r.exercises) e.exerciseId = "bb-flat-bench"; }); return m; });
  state.mesocycles.push(...blocks);
  state.restCheckins = blocks.flatMap(m => restAfter(m, [1, 2, 3, 4], 2, 2));
  const effective = effectiveLandmarks({ profile: state.profile!, mesocycles: state.mesocycles, restCheckins: state.restCheckins });
  const without = effectiveLandmarks({ profile: state.profile!, mesocycles: state.mesocycles });
  const priorities0 = Object.fromEntries(Object.keys(effective).map(m => [m, "normal"])) as Record<MuscleGroup, "normal">;
  assert.notDeepEqual(calculateAllVolumeProgressions(effective, 5, priorities0).Chest, calculateAllVolumeProgressions(without, 5, priorities0).Chest, "the check-ins change the plan");
  const created = applyPatch(state, prepareChange(state, { action: "create_routine", name: "Next block", split: "Custom", durationWeeks: 5,
    workouts: [{ name: "Push", dayOfWeek: 1, exercises: [{ exerciseId: "bb-flat-bench", targetSets: 4, targetReps: 10 }] }] }, NOW).patch);
  const meso = created.mesocycles.find(m => m.name === "Next block")!;
  const priorities = Object.fromEntries(Object.keys(effective).map(m => [m, "normal"])) as Record<MuscleGroup, "normal">;
  assert.deepEqual(meso.volumeProgression, calculateAllVolumeProgressions(effective, 5, priorities));
});

test("the weekly review explains the week with the limit the check-ins taught", () => {
  const history = steady("old");
  const rest = restAfter(history, [1, 2, 3, 4], 2, 2);
  const { meso, p } = midBlock();
  meso.createdAt = START + 100 * DAY;
  meso.adaptiveSets = { Chest: [12, 22, 22, 22, 22, 6] };
  const decided = decideWeek({ meso, week: 3, profile: p, checkIn: { Chest: 0 }, lookup, mesocycles: [history, meso], restCheckins: rest });
  const engine = explainWeek({ meso: decided, week: 3, profile: p, lookup, mesocycles: [history, decided], restCheckins: rest })
    .muscles.find(m => m.muscle === "Chest")!.reason;
  const review = buildReviewInput(decided, 3, lookup, null, p, [history, decided], rest).muscles.find(m => m.muscle === "Chest")!;
  assert.equal(review.decision?.reason, engine, "the review and the app give the same reason");
});

test("the Limit lesson cites the same check-in-taught Limit the app plans with", () => {
  // The lesson's catalog knows the barbell bench as a Chest lift; the rest of the block is the steady one above.
  const meso = steady("s");
  for (const r of meso.completedWorkouts!) for (const e of r.exercises) e.exerciseId = "bb-flat-bench";
  meso.workouts[0].exercises[0].exerciseId = "bb-flat-bench";
  const restCheckins = restAfter(meso, [1, 2, 3, 4], 2, 2);
  const learnt = effectiveLandmarks({ profile: profile(), mesocycles: [meso], restCheckins }).Chest;
  assert.ok(learnt.mrv < effectiveLandmarks({ profile: profile(), mesocycles: [meso] }).Chest.mrv, "lingering soreness lowered the Limit");
  meso.decidedWeeks = [3];
  meso.adaptiveSets = { Chest: [8, 10, learnt.mrv] } as Mesocycle["adaptiveSets"];
  const state = { ...fixtureSnapshot(), profile: profile(), mesocycles: [meso] };
  const limitDue = (checkins?: RestCheckin[]) => progressFor({ ...state, restCheckins: checkins }, NOW, [], { dailyStreakFrom: Infinity }).lessonsDue.includes("limit");
  assert.equal(limitDue(restCheckins), true, "with the check-ins, the decision landed on the Limit");
  assert.equal(limitDue(), false, "without them, the same sets are under the Limit");
});

test("a Session whose sets were all skipped is not training, for the learned Limit and for the check-in alike", () => {
  // One rule for "this muscle was trained": a logged set (completed with reps), as the Rest day check-in asks.
  const meso = steady("s");
  const lingering = restAfter(meso, [1, 2, 3, 4], 2, 2);
  const skipped = (at: number, week: number): CompletedWorkoutRecord => ({ workoutId: "w-a", week, completedAt: at,
    exercises: [{ exerciseId: "bench", targetSets: 3, targetReps: 10, sets: [0, 1, 2].map(() => ({ weight: 0, reps: 0, completed: true })) }] });
  const withSkips = structuredClone(meso);
  for (const r of meso.completedWorkouts!.filter(r => r.week <= 4)) withSkips.completedWorkouts!.push(skipped(r.completedAt + DAY, r.week));
  withSkips.completedWorkouts!.sort((a, b) => a.completedAt - b.completedAt);
  assert.equal(learnedChest([withSkips], lingering).shift, learnedChest([meso], lingering).shift, "Sore two days after the real Session still lingers");
  const dayAfterSkip = meso.completedWorkouts![0].completedAt + DAY + 3_600_000;
  assert.deepEqual(musclesForRestCheckin([{ ...withSkips, completedWorkouts: [skipped(meso.completedWorkouts![0].completedAt + DAY, 1)] }], dayAfterSkip, lookup), [],
    "the check-in does not ask about a muscle whose only Session was skipped");
});
