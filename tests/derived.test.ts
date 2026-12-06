import assert from "node:assert/strict";
import test from "node:test";
import { effectiveLandmarksOf, weekStateOf } from "../src/lib/derived.ts";
import { weekState } from "../src/lib/home-summary.ts";
import { completeSlot, fixtureSnapshot, NOW } from "./fixtures.ts";

// Derived values shared by every screen: computed once per change of the data they read, so two components reading
// them in one render (and every re-render that did not touch that data) get the very same object back.

test("effective landmarks are computed once per profile or plan change and shared by every reader", () => {
  const state = fixtureSnapshot();
  const first = effectiveLandmarksOf(state.profile, state.mesocycles);
  assert.ok(first);
  assert.equal(effectiveLandmarksOf(state.profile, state.mesocycles), first, "same data, same object");
  const profile = { ...state.profile!, dietPhase: "hypocaloric" as const };
  const afterCut = effectiveLandmarksOf(profile, state.mesocycles);
  assert.notEqual(afterCut, first, "a new profile recomputes");
  assert.equal(effectiveLandmarksOf(profile, state.mesocycles), afterCut);
  assert.equal(effectiveLandmarksOf(null, state.mesocycles), null, "no profile yet, no landmarks");
});

test("week state is computed once per plan change or day and matches weekState", () => {
  const state = fixtureSnapshot();
  const meso = state.mesocycles[0];
  const a = weekStateOf(meso, "2026-12-06", NOW);
  assert.equal(weekStateOf(meso, "2026-12-06", NOW), a, "same plan and day, same object");
  assert.equal(a.currentWeek, 1);
  assert.notEqual(weekStateOf(meso, "2026-12-07", NOW), a, "a new day recomputes");
  // The store makes a new plan object when a session is logged.
  const logged = structuredClone(meso);
  completeSlot({ ...state, mesocycles: [logged] }, 1, 0);
  const afterLog = weekStateOf(logged, "2026-12-07", NOW);
  assert.notEqual(afterLog, a);
  assert.deepEqual(afterLog, weekState(logged, NOW), "the same answer as the one source of truth");
});
