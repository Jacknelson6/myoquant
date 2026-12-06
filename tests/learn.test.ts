import assert from "node:assert/strict";
import test from "node:test";
import {
  BLOCK_EXAMPLE, EXAMPLE_LANDMARKS, LEARN_UNITS, LESSONS, exampleMuscle, isCheck, isCorrect, learnPath, lessonById,
  lessonForConcept, orderShuffle, playerReducer, startPlayer, zoneFor, type Screen,
} from "../src/lib/progress/learn.ts";
import { CURRICULUM } from "../src/lib/progress/curriculum.ts";
import { POP_STEPS } from "../src/lib/progress/learn.ts";
import { progressFor, XP_TABLE } from "../src/lib/progress/engine.ts";
import { accumulationRIR, BEGINNER_RIR_FLOOR, getRIRForWeek } from "../src/lib/rir.ts";
import { calculateVolumeProgression } from "../src/lib/volume-calc.ts";
import { repsAtWeight } from "../src/lib/training/engine/progression.ts";
import { week1SetChange } from "../src/lib/training/engine/volume.ts";
import { VOLUME_DEFAULTS } from "../src/lib/volume-defaults.ts";
import { fixtureMesocycle, fixtureSnapshot, NOW } from "./fixtures.ts";

const ALL_SCREENS = LESSONS.flatMap(l => l.screens.map(s => ({ lesson: l, screen: s })));
const textOf = (s: Screen): string[] => {
  switch (s.kind) {
    case "explain": return [s.title, s.body];
    case "choice": return [s.prompt, s.why, ...s.options];
    case "tap": return [s.prompt, s.why];
    case "order": return [s.prompt, s.why, ...s.items];
  }
};

// ---- Shape -------------------------------------------------------------------------------------------------------

test("the path has 5 or 6 units of 3 to 5 lessons, each 4 to 7 screens with at least one check", () => {
  assert.ok(LEARN_UNITS.length >= 5 && LEARN_UNITS.length <= 6, `${LEARN_UNITS.length} units`);
  for (const unit of LEARN_UNITS) {
    assert.ok(unit.lessons.length >= 3 && unit.lessons.length <= 5, `${unit.id} has ${unit.lessons.length} lessons`);
    for (const lesson of unit.lessons) {
      assert.ok(lesson.screens.length >= 4 && lesson.screens.length <= 7, `${lesson.id} has ${lesson.screens.length} screens`);
      assert.ok(lesson.screens.some(isCheck), `${lesson.id} needs a check`);
      assert.ok(lesson.screens.some(s => s.kind === "explain"), `${lesson.id} needs an explain screen`);
      assert.equal(lesson.screens[0].kind, "explain", `${lesson.id} opens by explaining`);
    }
  }
});

test("lesson and screen ids are unique, and lessons read in unit order", () => {
  const ids = LESSONS.map(l => l.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.deepEqual(ids, LEARN_UNITS.flatMap(u => u.lessons.map(l => l.id)));
  for (const l of LESSONS) {
    const sids = l.screens.map(s => s.id);
    assert.equal(new Set(sids).size, sids.length, `${l.id} screen ids`);
    assert.equal(lessonById(l.id), l);
  }
});

test("the units cover landmarks, the mesocycle, week over week progress, recovery, weights and your data", () => {
  assert.deepEqual(LEARN_UNITS.map(u => u.id), ["landmarks", "mesocycle", "progression", "recovery", "weights", "data"]);
});

test("every check has a valid answer", () => {
  for (const { lesson, screen } of ALL_SCREENS) {
    const where = `${lesson.id}/${screen.id}`;
    if (screen.kind === "choice") {
      assert.ok(screen.options.length >= 2 && screen.options.length <= 4, where);
      assert.ok(screen.answer >= 0 && screen.answer < screen.options.length, where);
      assert.equal(new Set(screen.options).size, screen.options.length, `${where} options repeat`);
    }
    if (screen.kind === "tap") {
      const count = screen.target === "zone" ? 5 : BLOCK_EXAMPLE.length;
      assert.ok(screen.answer >= 0 && screen.answer < count, where);
    }
    if (screen.kind === "order") {
      assert.ok(screen.items.length >= 3 && screen.items.length <= 5, where);
      assert.equal(new Set(screen.items).size, screen.items.length, `${where} items repeat`);
    }
  }
});

test("copy is short, sentence case and uses glossary words only", () => {
  for (const { lesson, screen } of ALL_SCREENS) {
    for (const t of [lesson.title, ...textOf(screen)]) {
      const where = `${lesson.id}/${screen.id}: ${t}`;
      assert.ok(!/[—–]/.test(t), `${where} has a dash`);
      assert.ok(!/\b(MEV|MRV|MAV|MV|RIR)\b|reps in reserve/i.test(t), `${where} uses a banned term`);
      assert.ok(!/[a-z]{2,}[A-Z]/.test(t.replace(/\b[A-Z][a-z]+[A-Z]\w*/g, "")), `${where} looks like code`);
      assert.match(t, /^[^a-z]/, `${where} starts lowercase`);
    }
    if (screen.kind === "explain") assert.ok(screen.body.length <= 170, `${lesson.id}/${screen.id} body is too long (${screen.body.length})`);
    if (screen.kind !== "explain") assert.ok(screen.why.length <= 150, `${lesson.id}/${screen.id} why is too long`);
    if (screen.kind === "choice") for (const o of screen.options) assert.ok(o.length <= 48, `${lesson.id}/${screen.id} option too long: ${o}`);
  }
});

test("every event tip maps to one path lesson", () => {
  for (const c of CURRICULUM) {
    const lesson = lessonForConcept(c.id);
    assert.ok(lesson, `${c.id} has no lesson`);
    assert.ok(lesson.concepts.includes(c.id));
  }
});

// ---- Facts match the engine ----------------------------------------------------------------------------------------

test("the example block follows the app's own ramp, reps left and load rules", () => {
  assert.equal(BLOCK_EXAMPLE.length, 5);
  const sets = calculateVolumeProgression(EXAMPLE_LANDMARKS, 5, "normal");
  assert.deepEqual(BLOCK_EXAMPLE.map(w => w.sets), sets);
  assert.deepEqual(BLOCK_EXAMPLE.slice(0, 4).map(w => w.repsLeft), accumulationRIR(4));
  assert.ok(BLOCK_EXAMPLE[4].deload);
  // Reps climb by the drop in reps left (at least one), and the weight steps up once reps pass the top of 5 to 10.
  const [w1, w2, w3, w4] = BLOCK_EXAMPLE;
  assert.equal(w2.weight, w1.weight);
  assert.equal(w2.reps, w1.reps + Math.max(1, w1.repsLeft - w2.repsLeft));
  const projected = w2.reps + Math.max(1, w2.repsLeft - w3.repsLeft);
  assert.ok(projected > 10 && w3.weight > w2.weight);
  assert.equal(w3.reps, repsAtWeight(w2.weight, projected, w3.weight));
  assert.equal(w4.weight, w3.weight);
  assert.equal(w4.reps, w3.reps + Math.max(1, w3.repsLeft - w4.repsLeft));
});

test("the example landmarks are the app's intermediate chest defaults", () => {
  assert.deepEqual(EXAMPLE_LANDMARKS, VOLUME_DEFAULTS.intermediate.Chest);
});

test("facts quoted in lessons agree with the engine", () => {
  assert.deepEqual(accumulationRIR(5), [4, 3, 2, 1, 0], "6-week block counts down 4, 3, 2, 1, 0");
  assert.equal(getRIRForWeek(5, 6, "beginner"), BEGINNER_RIR_FLOOR);
  assert.ok(week1SetChange(2, "maintenance") > 0 && week1SetChange(5, "maintenance") === 0 && week1SetChange(8, "maintenance") < 0);
});

test("zones split weekly sets at Keep, Grow, Sweet spot and Limit", () => {
  const lm = EXAMPLE_LANDMARKS; // 4, 8, 16, 20
  assert.equal(zoneFor(2, lm), "below");
  assert.equal(zoneFor(4, lm), "keep");
  assert.equal(zoneFor(8, lm), "grow");
  assert.equal(zoneFor(15, lm), "grow");
  assert.equal(zoneFor(16, lm), "sweet-spot");
  assert.equal(zoneFor(20, lm), "limit");
  assert.equal(zoneFor(30, lm), "limit");
});

test("the example muscle uses the lifter's own plan when there is one", () => {
  const snap = fixtureSnapshot();
  const own = exampleMuscle(snap.profile, snap.mesocycles);
  assert.equal(own.real, true);
  assert.equal(own.ramp.length, fixtureMesocycle().durationWeeks);
  assert.ok(own.ramp[0] > 0);
  assert.ok(own.landmarks.mev <= own.landmarks.mav);
  const fallback = exampleMuscle(null, []);
  assert.equal(fallback.real, false);
  assert.equal(fallback.muscle, "Chest");
  assert.deepEqual(fallback.ramp, BLOCK_EXAMPLE.map(w => w.sets));
});

// ---- Answers ---------------------------------------------------------------------------------------------------------

test("answers are checked by kind", () => {
  const choice = ALL_SCREENS.find(x => x.screen.kind === "choice")!.screen as Extract<Screen, { kind: "choice" }>;
  assert.equal(isCorrect(choice, choice.answer), true);
  assert.equal(isCorrect(choice, (choice.answer + 1) % choice.options.length), false);
  const order = ALL_SCREENS.find(x => x.screen.kind === "order")!.screen as Extract<Screen, { kind: "order" }>;
  assert.equal(isCorrect(order, order.items.map((_, i) => i)), true);
  assert.equal(isCorrect(order, order.items.map((_, i) => i).reverse()), false);
  assert.equal(isCorrect(order, [0]), false, "a half-built order is wrong");
  const explain = ALL_SCREENS.find(x => x.screen.kind === "explain")!.screen;
  assert.equal(isCheck(explain), false);
});

test("an order check never starts solved and shuffles the same way every time", () => {
  for (const { screen } of ALL_SCREENS) {
    if (screen.kind !== "order") continue;
    const a = orderShuffle(screen);
    assert.deepEqual(a, orderShuffle(screen));
    assert.deepEqual([...a].sort(), screen.items.map((_, i) => i));
    assert.notDeepEqual(a, screen.items.map((_, i) => i));
  }
});

// ---- Path progression ------------------------------------------------------------------------------------------------

test("a new lifter has the first lesson open and everything else locked", () => {
  const path = learnPath([], []);
  assert.equal(path.current?.id, LESSONS[0].id);
  assert.equal(path.done, 0);
  assert.equal(path.total, LESSONS.length);
  const nodes = path.units.flatMap(u => u.nodes);
  assert.equal(nodes[0].state, "current");
  assert.ok(nodes.slice(1).every(n => n.state === "locked"));
  assert.equal(path.currentUnit?.unit.id, "landmarks");
});

test("finishing a lesson unlocks the next one and counts toward its unit", () => {
  const path = learnPath([LESSONS[0].id], []);
  const nodes = path.units.flatMap(u => u.nodes);
  assert.equal(nodes[0].state, "done");
  assert.equal(nodes[1].state, "current");
  assert.equal(path.units[0].done, 1);
  assert.equal(path.units[0].total, LEARN_UNITS[0].lessons.length);
});

test("finishing a whole unit moves current into the next unit", () => {
  const first = LEARN_UNITS[0].lessons.map(l => l.id);
  const path = learnPath(first, []);
  assert.equal(path.currentUnit?.unit.id, LEARN_UNITS[1].id);
  assert.equal(path.current?.id, LEARN_UNITS[1].lessons[0].id);
});

test("a tip Myo already showed opens its lesson early and marks it recommended", () => {
  const target = lessonForConcept("deload")!;
  const path = learnPath([], ["deload"]);
  const node = path.units.flatMap(u => u.nodes).find(n => n.lesson.id === target.id)!;
  assert.equal(node.state, "open");
  assert.equal(node.recommended, true);
  assert.equal(path.current?.id, LESSONS[0].id, "the path itself still starts at the beginning");
  const after = learnPath([target.id], ["deload"]).units.flatMap(u => u.nodes).find(n => n.lesson.id === target.id)!;
  assert.equal(after.state, "done");
  assert.equal(after.recommended, false);
});

test("unknown ids in the stored lists are ignored", () => {
  const path = learnPath(["nope", LESSONS[0].id, LESSONS[0].id], ["not-a-concept"]);
  assert.equal(path.done, 1);
});

test("with every lesson done there is no current lesson", () => {
  const path = learnPath(LESSONS.map(l => l.id), []);
  assert.equal(path.current, null);
  assert.equal(path.done, path.total);
});

// ---- Lesson player -------------------------------------------------------------------------------------------------

/** Plays a lesson, answering each check right unless its screen id is in `miss`. */
function play(lessonId: string, miss: Set<string>) {
  const lesson = lessonById(lessonId)!;
  let s = startPlayer(lesson);
  let guard = 0;
  while (s.phase !== "done" && guard++ < 50) {
    if (s.phase === "retry-offer") { s = playerReducer(lesson, s, { type: "retry" }); continue; }
    const screen = lesson.screens[s.queue[s.pos]];
    if (isCheck(screen)) {
      const wrong = miss.has(screen.id) && s.round === 1;
      s = playerReducer(lesson, s, { type: "check", answer: answerFor(screen, !wrong) });
      assert.equal(s.feedback, wrong ? "wrong" : "right");
    }
    s = playerReducer(lesson, s, { type: "continue" });
  }
  return { lesson, state: s };
}

function answerFor(screen: Screen, right: boolean): number | number[] {
  if (screen.kind === "choice") return right ? screen.answer : (screen.answer + 1) % screen.options.length;
  if (screen.kind === "tap") return right ? screen.answer : (screen.answer + 1) % (screen.target === "zone" ? 5 : BLOCK_EXAMPLE.length);
  if (screen.kind === "order") return right ? screen.items.map((_, i) => i) : screen.items.map((_, i) => i).reverse();
  return 0;
}

test("a clean run goes straight to the finish with every check right", () => {
  const { lesson, state } = play(LESSONS[0].id, new Set());
  assert.equal(state.phase, "done");
  assert.equal(state.right, lesson.screens.filter(isCheck).length);
  assert.equal(state.checks, lesson.screens.filter(isCheck).length);
});

test("progress runs from 0 to 1 across the screens", () => {
  const lesson = LESSONS[0];
  let s = startPlayer(lesson);
  assert.equal(s.progress, 0);
  for (let i = 0; i < lesson.screens.length; i++) {
    const screen = lesson.screens[s.queue[s.pos]];
    if (isCheck(screen)) s = playerReducer(lesson, s, { type: "check", answer: answerFor(screen, true) });
    s = playerReducer(lesson, s, { type: "continue" });
  }
  assert.equal(s.progress, 1);
});

test("wrong answers are offered for a retry at the end, and the retry replays only those", () => {
  const lesson = LESSONS.find(l => l.screens.filter(isCheck).length >= 2)!;
  const checks = lesson.screens.filter(isCheck);
  const { state } = play(lesson.id, new Set([checks[0].id]));
  // play() continues through the retry round answering right, so it ends done.
  assert.equal(state.phase, "done");
  // Step through by hand to see the offer.
  let s = startPlayer(lesson);
  while (s.phase === "screens") {
    const screen = lesson.screens[s.queue[s.pos]];
    if (isCheck(screen)) s = playerReducer(lesson, s, { type: "check", answer: answerFor(screen, screen.id !== checks[0].id) });
    s = playerReducer(lesson, s, { type: "continue" });
  }
  assert.equal(s.phase, "retry-offer");
  assert.deepEqual(s.wrong, [lesson.screens.indexOf(checks[0])]);
  const retry = playerReducer(lesson, s, { type: "retry" });
  assert.equal(retry.phase, "screens");
  assert.equal(retry.round, 2);
  assert.deepEqual(retry.queue, [lesson.screens.indexOf(checks[0])]);
  const skipped = playerReducer(lesson, s, { type: "finish" });
  assert.equal(skipped.phase, "done");
});

test("continue does nothing on an unchecked check", () => {
  const lesson = LESSONS[0];
  const at = lesson.screens.findIndex(isCheck);
  let s = startPlayer(lesson);
  for (let i = 0; i < at; i++) s = playerReducer(lesson, s, { type: "continue" });
  assert.equal(s.pos, at);
  const same = playerReducer(lesson, s, { type: "continue" });
  assert.equal(same.pos, at, "a check must be answered first");
});

// ---- XP ----------------------------------------------------------------------------------------------------------

test("each finished lesson earns lesson XP once, and unknown ids earn nothing", () => {
  assert.ok(XP_TABLE.lesson > 0 && XP_TABLE.lesson < XP_TABLE.session);
  const snap = fixtureSnapshot();
  const none = progressFor(snap, NOW).xp;
  assert.equal(none.bySource.lesson, 0);
  const two = progressFor(snap, NOW, [LESSONS[0].id, LESSONS[1].id, LESSONS[0].id, "nope"]).xp;
  assert.equal(two.bySource.lesson, 2 * XP_TABLE.lesson);
  assert.equal(two.total, none.total + 2 * XP_TABLE.lesson);
});

test("every tip has a pop-up lesson of 2 or 3 short steps in plain words", () => {
  for (const c of CURRICULUM) {
    const steps = POP_STEPS[c.id];
    assert.ok(steps && steps.length >= 2 && steps.length <= 3, `${c.id} has ${steps?.length} steps`);
    for (const t of steps) {
      assert.ok(t.length <= 70, `${c.id}: "${t}" is too long`);
      assert.ok(!/[\u2014\u2013]/.test(t) && !/\b(MEV|MRV|MAV|RIR|mesocycle|Myo)\b/i.test(t), `${c.id}: "${t}"`);
      assert.match(t, /^[^a-z]/);
    }
  }
});
