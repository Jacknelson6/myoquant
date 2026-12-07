// Learned Limit: each muscle's Limit (and, by half as much, its Sweet spot) adapts to how the lifter actually
// recovers, read from finished Sessions, Rest day check-ins and "Recovering well?" answers. Pure: no store, no clock. Derived from history every time, so it syncs,
// backs up and is wiped with the history itself, and the app and the AI connector always agree.
import {
  ALL_MUSCLE_GROUPS, type CompletedWorkoutRecord, type Exercise, type Mesocycle, type MuscleGroup, type RestCheckin,
  type Soreness, type VolumeLandmarks,
} from "../types.ts";
import { getRIRForWeek, isDeloadWeek } from "../../rir.ts";
import { isBlockComplete } from "../weeks.ts";
import { recoveredWell } from "../over-limit.ts";
import { isLoggedSet } from "../metrics.ts";
import { daysBetween, localDay } from "../recovery.ts";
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
  /** Rest day check-in: Sore this many calendar days or more after the muscle's last Session is lingering soreness. */
  lingeringDays: 2,
  /** Rest day check-in: Fresh within this many calendar days of the muscle's last Session is quick recovery. */
  quickDays: 2,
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
 * Down: still sore at the next session, Sore on a rest day two or more days after it (`lingering`), falling
 * performance, a week one check saying far too much, or an accepted lighter day.
 * Up: healed early (at the next session, or Fresh on a rest day within two days: `quick`) and on or beating targets
 * while training at or above the Sweet spot; or the lifter answered "Recovering well?" with Yes for that week.
 */
export function weekSignal(input: {
  actualSets: number; limits: VolumeLandmarks; soreness?: Soreness; performance?: MusclePerformance; stimulus?: number; recovery?: boolean;
  lingering?: boolean; quick?: boolean; recoveredWell?: boolean;
}): WeekSignal {
  const { soreness, performance } = input;
  if (soreness === 2 || input.lingering || performance === 3 || (input.stimulus ?? 0) >= ADAPT.tooMuchStimulus || input.recovery) return "down";
  if (input.recoveredWell) return "up";
  if ((soreness === 0 || input.quick) && (performance === 0 || performance === 1) && input.actualSets >= input.limits.mav) return "up";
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


type RestMark = "lingering" | "quick";

/**
 * What the Rest day check-ins say about each trained week, keyed `mesocycleId:week:muscle`. A rating belongs to the
 * muscle's last Session before that day. Lingering wins over quick for the same week. Check-ins on or after
 * `cutoffDay` are ignored (a decision could not have known them).
 */
function restMarks(blocks: Mesocycle[], checkins: readonly RestCheckin[], lookup: Lookup, cutoff?: { mesocycleId: string; week: number }): Map<string, RestMark> {
  const marks = new Map<string, RestMark>();
  if (!checkins.length) return marks;
  const sessions = blocks.flatMap(meso => (meso.completedWorkouts ?? [])
    .filter(r => !(cutoff && meso.id === cutoff.mesocycleId && r.week >= cutoff.week))
    .map(r => ({ meso: meso.id, week: r.week, at: r.completedAt, day: localDay(r.completedAt),
      muscles: new Set(r.exercises.filter(e => e.sets.some(isLoggedSet)).map(e => lookup(e.exerciseId)?.primaryMuscle).filter(Boolean)) })))
    .sort((a, b) => b.at - a.at);
  const cutoffAt = cutoff ? blocks.find(m => m.id === cutoff.mesocycleId)?.completedWorkouts?.filter(r => r.week >= cutoff.week)
    .reduce((t, r) => Math.min(t, r.completedAt), Infinity) : undefined;
  const cutoffDay = cutoffAt !== undefined && cutoffAt !== Infinity ? localDay(cutoffAt) : undefined;
  for (const c of checkins) {
    if (cutoffDay && c.day >= cutoffDay) continue;
    for (const [muscle, soreness] of Object.entries(c.soreness) as [MuscleGroup, Soreness][]) {
      const last = sessions.find(s => s.day < c.day && s.muscles.has(muscle));
      if (!last) continue;
      const days = daysBetween(last.day, c.day);
      const mark: RestMark | undefined = soreness === 2 && days >= ADAPT.lingeringDays ? "lingering"
        : soreness === 0 && days <= ADAPT.quickDays ? "quick" : undefined;
      const key = `${last.meso}:${last.week}:${muscle}`;
      if (mark && marks.get(key) !== "lingering") marks.set(key, mark);
    }
  }
  return marks;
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
  /** Rest day check-ins: their soreness ratings count for the week of the muscle's last Session. */
  restCheckins?: readonly RestCheckin[];
}): Record<MuscleGroup, LearnedLimit> {
  const { lookup, defaults, until } = input;
  const ordered = [...input.mesocycles].sort((a, b) => a.createdAt - b.createdAt);
  const stopAt = until ? ordered.findIndex(m => m.id === until.mesocycleId) : -1;
  const blocks = stopAt >= 0 ? ordered.slice(0, stopAt + 1) : ordered;
  const rest = restMarks(blocks, input.restCheckins ?? [], lookup, until);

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
        const mark = rest.get(`${meso.id}:${w}:${muscle}`);
        const signal = weekSignal({ actualSets: sets, limits, soreness, performance, stimulus, recovery,
          lingering: mark === "lingering", quick: mark === "quick", recoveredWell: recoveredWell(meso, muscle, w) });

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
