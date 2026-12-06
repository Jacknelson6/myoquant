// Learned Limit: each muscle's Limit (and, by half as much, its Sweet spot) adapts to how the lifter actually
// recovers, read from finished Sessions. Pure: no store, no clock. Derived from history every time, so it syncs,
// backs up and is wiped with the history itself, and the app and the AI connector always agree.
import {
  ALL_MUSCLE_GROUPS, type CompletedWorkoutRecord, type Exercise, type Mesocycle, type MuscleGroup, type Soreness,
  type VolumeLandmarks,
} from "../types.ts";
import { getRIRForWeek, isDeloadWeek } from "../../rir.ts";
import { isBlockComplete } from "../weeks.ts";
import { disruptionFor, musclePerformance, stimulusCheckFor, stimulusScore, type MusclePerformance } from "./volume.ts";

type Lookup = (exerciseId: string) => Exercise | undefined;

/** Every tuning number for the learned Limit, in one place. */
export const ADAPT = {
  /** Most sets a week one change can move the Limit. */
  maxStep: 2,
  /** Total shift from the experience defaults, in sets a week. */
  maxUp: 4,
  maxDown: 4,
  /** The Limit never comes within this many sets of Grow. */
  minHeadroom: 2,
  /** End of a block: weeks of evidence needed to move. */
  blockDownWeeks: 2,
  blockUpWeeks: 3,
  /** Mid-block, only a run of this many weeks in a row moves it (once per block). */
  midDownRun: 3,
  midUpRun: 4,
  /** Hysteresis: moving against the last change needs this many more weeks of evidence. */
  reverseExtra: 1,
  /** A week one stimulus score (0-9) at or above this says the muscle got more than enough. */
  tooMuchStimulus: 7,
} as const;

export type WeekSignal = "down" | "up" | "neutral";

export interface LimitChange {
  muscle: MuscleGroup;
  /** Sets a week, + up or - down. */
  delta: number;
  mesocycleId: string;
  /** The week of that block the change applies from (a block-end change carries the block's last week). */
  week: number;
}

export interface LearnedLimit { shift: number; changes: LimitChange[] }

/** Landmarks with the learned shift applied: Limit moves by the shift, Sweet spot by half. Keep and Grow stay. */
export function shiftLandmarks(base: VolumeLandmarks, shift: number): VolumeLandmarks {
  if (!shift) return { ...base };
  const mrv = Math.max(base.mev + ADAPT.minHeadroom, base.mrv + shift);
  const mav = Math.min(mrv, Math.max(base.mev, base.mav + Math.trunc(shift / 2)));
  return { ...base, mav, mrv };
}

/**
 * One trained week of one muscle.
 * Down: still sore at the next session, falling performance, a week one check saying far too much, or an accepted
 * lighter day. Up: healed early and on or beating targets while training at or above the Sweet spot.
 */
export function weekSignal(input: {
  actualSets: number; limits: VolumeLandmarks; soreness?: Soreness; performance?: MusclePerformance; stimulus?: number; recovery?: boolean;
}): WeekSignal {
  const { soreness, performance } = input;
  if (soreness === 2 || performance === 3 || (input.stimulus ?? 0) >= ADAPT.tooMuchStimulus || input.recovery) return "down";
  if (soreness === 0 && (performance === 0 || performance === 1) && input.actualSets >= input.limits.mav) return "up";
  return "neutral";
}

/** Completed sets of the muscle's exercises in these records: what was trained, not what was planned. */
function actualSets(records: CompletedWorkoutRecord[], muscle: MuscleGroup, lookup: Lookup): number {
  let n = 0;
  for (const r of records) for (const e of r.exercises) {
    if (lookup(e.exerciseId)?.primaryMuscle === muscle) n += e.sets.filter(s => s.completed).length;
  }
  return n;
}

interface MuscleState {
  shift: number; lastDir: -1 | 0 | 1; changes: LimitChange[];
  down: number; up: number; run: { dir: WeekSignal; len: number }; midMoved: boolean; minDownSets: number; maxUpSets: number;
}

const freshBlock = (s: MuscleState) => {
  s.down = 0; s.up = 0; s.run = { dir: "neutral", len: 0 }; s.minDownSets = Infinity; s.maxUpSets = 0;
};

/**
 * The learned shift per muscle, from every block in order. `until` stops at a week of a block (that week and later
 * are ignored), which is what a decision for that week could have known. Blocks after it are ignored too.
 */
export function learnLimits(input: {
  mesocycles: Mesocycle[]; lookup: Lookup; defaults: Record<MuscleGroup, VolumeLandmarks>;
  until?: { mesocycleId: string; week: number };
}): Record<MuscleGroup, LearnedLimit> {
  const { lookup, defaults, until } = input;
  const ordered = [...input.mesocycles].sort((a, b) => a.createdAt - b.createdAt);
  const stopAt = until ? ordered.findIndex(m => m.id === until.mesocycleId) : -1;
  const blocks = stopAt >= 0 ? ordered.slice(0, stopAt + 1) : ordered;

  const state = Object.fromEntries(ALL_MUSCLE_GROUPS.map(m => {
    const s: MuscleState = { shift: 0, lastDir: 0, changes: [], down: 0, up: 0, run: { dir: "neutral", len: 0 }, midMoved: false, minDownSets: Infinity, maxUpSets: 0 };
    return [m, s];
  })) as Record<MuscleGroup, MuscleState>;

  const move = (muscle: MuscleGroup, step: number, meso: Mesocycle, week: number) => {
    const s = state[muscle], base = defaults[muscle];
    const floor = Math.max(-ADAPT.maxDown, base.mev + ADAPT.minHeadroom - base.mrv);
    const next = Math.max(floor, Math.min(ADAPT.maxUp, s.shift + step));
    const delta = next - s.shift;
    if (!delta) return;
    s.shift = next; s.lastDir = delta > 0 ? 1 : -1;
    s.changes.push({ muscle, delta, mesocycleId: meso.id, week });
  };

  for (const meso of blocks) {
    const cut = until && meso.id === until.mesocycleId ? until.week : Infinity;
    const records = (meso.completedWorkouts ?? []).filter(r => r.week < cut).sort((a, b) => a.completedAt - b.completedAt);
    if (!records.length) continue;
    const finished = cut === Infinity && (isBlockComplete(meso) || !meso.active);
    const weeks = [...new Set(records.map(r => r.week))].filter(w => !isDeloadWeek(w, meso.durationWeeks)).sort((a, b) => a - b);

    for (const muscle of ALL_MUSCLE_GROUPS) {
      const s = state[muscle];
      if (!defaults[muscle]) continue;
      freshBlock(s); s.midMoved = false;
      for (const w of weeks) {
        const recs = records.filter(r => r.week === w);
        const sets = actualSets(recs, muscle, lookup);
        if (!sets) continue;
        const nextSession = records.find(r => r.week === w + 1);
        const soreness = nextSession?.checkIn?.[muscle];
        const performance = musclePerformance({ records: recs, history: records, muscle, lookup, repsLeftTarget: getRIRForWeek(w, meso.durationWeeks) });
        const check = w === 1 ? stimulusCheckFor(recs, muscle, lookup) : undefined;
        const stimulus = check ? stimulusScore(check, soreness === undefined ? 0 : disruptionFor(soreness)) : undefined;
        const recovery = !!meso.recoveryWeeks?.some(r => r.muscle === muscle && r.week === w);
        const limits = shiftLandmarks(defaults[muscle], s.shift);
        const signal = weekSignal({ actualSets: sets, limits, soreness, performance, stimulus, recovery });

        if (signal === "down") { s.down++; s.minDownSets = Math.min(s.minDownSets, sets); }
        if (signal === "up") { s.up++; s.maxUpSets = Math.max(s.maxUpSets, sets); }
        s.run = signal === s.run.dir ? { dir: signal, len: s.run.len + 1 } : { dir: signal, len: 1 };

        if (s.midMoved) continue;
        const downRun = ADAPT.midDownRun + (s.lastDir === 1 ? ADAPT.reverseExtra : 0);
        const upRun = ADAPT.midUpRun + (s.lastDir === -1 ? ADAPT.reverseExtra : 0);
        if (s.run.dir === "down" && s.run.len >= downRun) { move(muscle, -1, meso, w + 1); s.midMoved = true; freshBlock(s); }
        else if (s.run.dir === "up" && s.run.len >= upRun) { move(muscle, 1, meso, w + 1); s.midMoved = true; freshBlock(s); }
      }
      if (!finished) continue;
      const limits = shiftLandmarks(defaults[muscle], s.shift);
      const needDown = ADAPT.blockDownWeeks + (s.lastDir === 1 ? ADAPT.reverseExtra : 0);
      const needUp = ADAPT.blockUpWeeks + (s.lastDir === -1 ? ADAPT.reverseExtra : 0);
      // Size from the sets actually trained: trouble well under the Limit, or thriving right at it, moves 2.
      if (s.down >= needDown && s.down > s.up) move(muscle, s.minDownSets <= limits.mrv - 3 ? -ADAPT.maxStep : -1, meso, meso.durationWeeks);
      else if (s.up >= needUp && s.down === 0) move(muscle, s.maxUpSets >= limits.mrv - 1 ? ADAPT.maxStep : 1, meso, meso.durationWeeks);
    }
  }
  return Object.fromEntries(ALL_MUSCLE_GROUPS.map(m => [m, { shift: state[m].shift, changes: state[m].changes }])) as Record<MuscleGroup, LearnedLimit>;
}
