import assert from "node:assert/strict";
import test from "node:test";
import { EXERCISE_DATABASE } from "../src/lib/exercises.ts";
import { ALL_MUSCLE_GROUPS, type Exercise, type MuscleGroup } from "../src/lib/training/types.ts";
import {
  PATTERNS,
  PATTERN_IDS,
  VARIANT_DEMOS,
  VARIANT_DEMO_IDS,
  demoFor,
  demoFrames,
  exerciseRecord,
  filterLibrary,
  musclesFor,
  patternFor,
  type MovementPattern,
} from "../src/lib/exercise-library.ts";
import { MUSCLE_MAP_REGIONS } from "../src/lib/muscle-map.ts";
import { formCues } from "../src/lib/progress/myo-voice.ts";

const byId = (id: string) => {
  const ex = EXERCISE_DATABASE.find((e) => e.id === id);
  assert.ok(ex, `missing ${id}`);
  return ex;
};

const custom = (primaryMuscle: MuscleGroup, name = "My move", secondaryMuscles: MuscleGroup[] = []): Exercise => ({
  ...byId("machine-chest-press"),
  id: "custom-1",
  name,
  primaryMuscle,
  secondaryMuscles,
});

// ---- Patterns ----------------------------------------------------------------------------------------------------

test("there are a dozen or so patterns, each with a label and unique id", () => {
  assert.ok(PATTERNS.length >= 10 && PATTERNS.length <= 18, `${PATTERNS.length} patterns`);
  assert.equal(new Set(PATTERN_IDS).size, PATTERNS.length);
  for (const p of PATTERNS) {
    assert.ok(p.label.length > 0 && p.label.length <= 20, p.id);
    assert.equal(p.label[0], p.label[0].toUpperCase(), `${p.id} label is sentence case`);
    assert.equal(p.label.slice(1), p.label.slice(1).toLowerCase(), `${p.id} label is sentence case`);
  }
});

test("every built-in exercise maps to a pattern explicitly, and every pattern has exercises", () => {
  const used = new Set<MovementPattern>();
  for (const ex of EXERCISE_DATABASE) {
    const p = patternFor(ex);
    assert.ok(PATTERN_IDS.includes(p), `${ex.id} -> ${p}`);
    used.add(p);
  }
  assert.deepEqual([...used].sort(), [...PATTERN_IDS].sort(), "no empty patterns");
});

test("spot checks: the real movement wins over the listed muscle", () => {
  const cases: [string, MovementPattern][] = [
    ["bb-flat-bench", "horizontal-push"],
    ["dips-chest", "horizontal-push"],
    ["cable-fly-mid", "chest-fly"],
    ["db-ohp", "vertical-push"],
    ["db-lateral-raise", "lateral-raise"],
    ["face-pull", "horizontal-pull"],
    ["cable-seated-row", "horizontal-pull"],
    ["lat-pulldown", "vertical-pull"],
    ["pull-up", "vertical-pull"],
    ["bb-shrug", "shrug"],
    ["bb-back-squat", "squat"],
    ["leg-press", "squat"],
    ["db-bulgarian-split-squat", "lunge"],
    ["bb-rdl", "hinge"],
    ["bb-conventional-deadlift", "hinge"],
    ["back-extension", "hinge"],
    ["bb-hip-thrust", "hip-thrust"],
    ["lying-leg-curl", "leg-curl"],
    ["nordic-curl", "leg-curl"],
    ["leg-extension", "leg-extension"],
    ["db-hammer-curl", "curl"],
    ["cable-pushdown", "triceps"],
    ["bb-close-grip-bench", "horizontal-push"],
    ["machine-seated-calf-raise", "calf-raise"],
    ["cable-crunch", "core"],
  ];
  for (const [id, pattern] of cases) assert.equal(patternFor(byId(id)), pattern, id);
});

test("a custom exercise gets its pattern from its name first, then its muscle group", () => {
  assert.equal(patternFor(custom("Chest", "Smith incline press")), "horizontal-push");
  assert.equal(patternFor(custom("Back", "Kelso shrug")), "shrug");
  assert.equal(patternFor(custom("Biceps", "Cable preacher curl")), "curl");
  assert.equal(patternFor(custom("Hamstrings", "Banded leg curl")), "leg-curl");
  assert.equal(patternFor(custom("Back", "Wide pulldown")), "vertical-pull");
  // No useful words: the muscle decides.
  const byMuscle: Record<MuscleGroup, MovementPattern> = {
    Chest: "horizontal-push", Back: "horizontal-pull", Shoulders: "lateral-raise", Quads: "squat",
    Hamstrings: "hinge", Glutes: "hip-thrust", Biceps: "curl", Triceps: "triceps", Calves: "calf-raise", Abs: "core",
  };
  for (const m of ALL_MUSCLE_GROUPS) assert.equal(patternFor(custom(m, "Thing")), byMuscle[m], m);
});

test("a custom exercise with an unknown muscle still gets a pattern", () => {
  const broken = { ...custom("Chest", "Thing"), primaryMuscle: "Neck" as MuscleGroup };
  assert.ok(PATTERN_IDS.includes(patternFor(broken)));
});

test("every pattern has a start and end demo frame path", () => {
  for (const id of PATTERN_IDS) {
    assert.deepEqual(demoFrames(id), { start: `/myo/demo/${id}-start.webp`, end: `/myo/demo/${id}-end.webp` });
  }
});

// ---- Muscles -----------------------------------------------------------------------------------------------------

test("primary is the exercise's own muscle, and it never repeats as secondary", () => {
  for (const ex of EXERCISE_DATABASE) {
    const { primary, secondary } = musclesFor(ex);
    assert.deepEqual(primary, [ex.primaryMuscle], ex.id);
    assert.ok(!secondary.includes(ex.primaryMuscle), `${ex.id} lists its primary as secondary`);
    assert.equal(new Set(secondary).size, secondary.length, `${ex.id} has duplicate secondaries`);
  }
});

test("listed secondary muscles are kept", () => {
  assert.deepEqual(musclesFor(byId("bb-flat-bench")).secondary, ["Triceps", "Shoulders"]);
  assert.deepEqual(musclesFor(byId("bb-back-squat")).secondary, ["Glutes", "Hamstrings"]);
  // The data lists Shoulders under a shoulder press; it drops, Triceps stays.
  assert.deepEqual(musclesFor(byId("bb-ohp")).secondary, ["Triceps"]);
});

test("missing secondary muscles fall back to the pattern default", () => {
  // High-to-low fly lists none: a fly also works the front delts.
  assert.deepEqual(musclesFor(byId("cable-fly-high-to-low")).secondary, ["Shoulders"]);
  // Straight-arm pulldown lists none.
  assert.deepEqual(musclesFor(byId("straight-arm-pulldown")).secondary, ["Biceps"]);
  // A custom row with no secondaries.
  assert.deepEqual(musclesFor(custom("Back", "Machine row")).secondary, ["Biceps", "Shoulders"]);
  // Isolation patterns honestly have none.
  assert.deepEqual(musclesFor(byId("leg-extension")).secondary, []);
  assert.deepEqual(musclesFor(byId("cable-crunch")).secondary, []);
});

test("every compound pattern names at least one secondary muscle for every exercise in it", () => {
  const compound: MovementPattern[] = ["horizontal-push", "vertical-push", "horizontal-pull", "vertical-pull", "squat", "lunge", "hinge", "hip-thrust", "chest-fly"];
  for (const ex of EXERCISE_DATABASE) {
    if (!compound.includes(patternFor(ex))) continue;
    assert.ok(musclesFor(ex).secondary.length > 0, ex.id);
  }
});

test("the muscle map draws every muscle group the app uses", () => {
  const drawn = new Set(MUSCLE_MAP_REGIONS.map((r) => r.muscle));
  for (const m of ALL_MUSCLE_GROUPS) assert.ok(drawn.has(m), `${m} has no region`);
  for (const r of MUSCLE_MAP_REGIONS) assert.ok(r.view === "front" || r.view === "back");
});

// ---- Form cues ---------------------------------------------------------------------------------------------------

test("every pattern has three short form cues in Myo's voice", () => {
  for (const id of PATTERN_IDS) {
    const c = formCues[id];
    assert.ok(c, `${id} has no cues`);
    for (const line of [c.setup, c.rep, c.mistake]) {
      assert.ok(line.length > 10 && line.length <= 90, `${id}: "${line}" length ${line.length}`);
      assert.ok(!/—|–/.test(line), `${id}: no em or en dashes`);
      assert.ok(!/\b(RIR|MEV|MRV|MAV|injur|pain|heal|cure|rehab)/i.test(line), `${id}: "${line}" uses a banned word`);
      assert.equal(line[0], line[0].toUpperCase(), `${id}: sentence case`);
    }
  }
});

// ---- Library filter ----------------------------------------------------------------------------------------------

test("filterLibrary searches names and filters by pattern and muscle", () => {
  const all = EXERCISE_DATABASE;
  assert.equal(filterLibrary(all, {}).length, all.length);
  const curls = filterLibrary(all, { pattern: "curl" });
  assert.ok(curls.length > 5 && curls.every((e) => patternFor(e) === "curl"));
  const glutes = filterLibrary(all, { muscle: "Glutes" });
  assert.ok(glutes.some((e) => e.id === "bb-back-squat"), "secondary muscles count for the muscle filter");
  assert.deepEqual(filterLibrary(all, { query: "  romanian " }).map((e) => e.id).sort(), ["bb-rdl", "db-rdl", "db-single-leg-rdl"]);
  assert.deepEqual(filterLibrary(all, { query: "zzz" }), []);
  // Sorted by name within the result.
  const names = curls.map((e) => e.name);
  assert.deepEqual(names, [...names].sort((a, b) => a.localeCompare(b)));
});

// ---- Lifter record -----------------------------------------------------------------------------------------------

test("exerciseRecord finds the best set and the last session, ignoring skips", () => {
  const sessions = [
    { completedAt: 1000, exercises: [{ exerciseId: "bb-flat-bench", targetSets: 3, targetReps: 8, sets: [
      { weight: 80, reps: 8, completed: true }, { weight: 80, reps: 7, completed: true }, { weight: 0, reps: 0, completed: true },
    ] }] },
    { completedAt: 2000, exercises: [{ exerciseId: "bb-flat-bench", targetSets: 2, targetReps: 8, sets: [
      { weight: 75, reps: 10, completed: true }, { weight: 75, reps: 9, completed: true },
    ] }] },
    { completedAt: 3000, exercises: [{ exerciseId: "bb-flat-bench", targetSets: 2, targetReps: 8, sets: [
      { weight: 0, reps: 0, completed: true }, { weight: 0, reps: 0, completed: true },
    ] }] },
  ];
  const rec = exerciseRecord(sessions, "bb-flat-bench");
  assert.ok(rec);
  // 80 x 8 has the higher estimated max (about 100.3 vs 100).
  assert.deepEqual(rec.best, { weight: 80, reps: 8, completedAt: 1000 });
  assert.equal(rec.last.completedAt, 2000, "a fully skipped session is not the last one");
  assert.deepEqual(rec.last.top, { weight: 75, reps: 10 });
  assert.equal(rec.last.sets, 2);
  assert.equal(exerciseRecord(sessions, "lat-pulldown"), null);
});

test("exerciseRecord handles bodyweight sets by reps", () => {
  const sessions = [{ completedAt: 1, exercises: [{ exerciseId: "push-up", targetSets: 2, targetReps: 10, sets: [
    { weight: 0, reps: 12, completed: true }, { weight: 0, reps: 15, completed: true },
  ] }] }];
  assert.deepEqual(exerciseRecord(sessions, "push-up")?.best, { weight: 0, reps: 15, completedAt: 1 });
});

test("every pattern's demo frames ship in public/, each under 50KB", async () => {
  const { statSync } = await import("node:fs");
  const { fileURLToPath } = await import("node:url");
  const pub = fileURLToPath(new URL("../public", import.meta.url));
  for (const id of PATTERN_IDS) {
    for (const src of Object.values(demoFrames(id))) {
      const size = statSync(pub + src).size;
      assert.ok(size > 2000 && size <= 50_000, `${src} is ${size} bytes`);
    }
  }
});

test("variant demos cover real exercises, and every demo's frames ship in public/", async () => {
  const { statSync } = await import("node:fs");
  const { fileURLToPath } = await import("node:url");
  const pub = fileURLToPath(new URL("../public", import.meta.url));
  for (const key of VARIANT_DEMO_IDS) {
    assert.ok(!PATTERN_IDS.includes(key as MovementPattern), `${key} shadows a pattern`);
    for (const src of Object.values(demoFrames(key))) {
      const size = statSync(pub + src).size;
      assert.ok(size > 2000 && size <= 50_000, `${src} is ${size} bytes`);
    }
  }
  for (const ids of Object.values(VARIANT_DEMOS)) for (const id of ids) byId(id);
  const used = new Set(EXERCISE_DATABASE.map(demoFor));
  for (const key of VARIANT_DEMO_IDS) assert.ok(used.has(key), `${key} is used by no exercise`);
  assert.equal(demoFor(byId("face-pull")), "face-pull");
  assert.equal(demoFor(byId("cable-seated-row")), "horizontal-pull");
  assert.equal(demoFor({ id: "custom-x", name: "Machine Row", primaryMuscle: "Back" }), "horizontal-pull");
});
