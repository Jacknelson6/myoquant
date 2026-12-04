// Weekly set algorithm and training proposals: sets per muscle, per week, plus recovery and deloads.
// Pure functions: no store, no clock, no random.
import {
  autoProgressionOn, type CompletedWorkoutRecord, type Exercise, type Mesocycle, type MuscleGroup, type MuscleWeekDecision,
  type RecoveryCheckIn, type Soreness, type StimulusCheck, type TrainingProposal, type UserProfile, type VolumeLandmarks,
  type WorkoutExercise,
} from "../types.ts";
import { getRIRForWeek, isDeloadWeek } from "../../rir.ts";
import { canDeloadAt, workoutsForWeek } from "../weeks.ts";
import { weeklyCapacity } from "./caps.ts";

export type DietPhase = UserProfile["dietPhase"];
export type MusclePerformance = 0 | 1 | 2 | 3;
type Lookup = (exerciseId: string) => Exercise | undefined;

/**
 * Diet-phase shifts (VL 75-79). The book gives direction, not numbers, so these are modest and fixed:
 * - Cutting: lower limit and maintenance +15%, upper limit and sweet spot -10% (12 to 14 and 20 to 18).
 * - Gaining: lower limit -10%, upper limit +10%. Maintenance volume and the sweet spot stay.
 * - Maintaining: unchanged.
 * Results stay in order: mv <= mev <= mav <= mrv.
 */
export const CUT_RAISE = 1.15;
export const CUT_LOWER = 0.9;
export const GAIN_LOWER = 0.9;
export const GAIN_RAISE = 1.1;

export function landmarksFor(base: VolumeLandmarks, dietPhase: DietPhase): VolumeLandmarks {
  if (dietPhase === "maintenance") return { ...base };
  let { mv, mev, mav, mrv } = base;
  if (dietPhase === "hypocaloric") {
    mv = Math.round(mv * CUT_RAISE); mev = Math.round(mev * CUT_RAISE);
    mav = Math.round(mav * CUT_LOWER); mrv = Math.round(mrv * CUT_LOWER);
  } else {
    mev = Math.max(mv, Math.round(mev * GAIN_LOWER)); mrv = Math.round(mrv * GAIN_RAISE);
  }
  mev = Math.min(mev, mav);
  mav = Math.max(mav, mev);
  mrv = Math.max(mrv, mav);
  mv = Math.min(mv, mev);
  return { mv, mev, mav, mrv };
}

// ---- Week 1: stimulus check (SoHT Table 2.2) ---------------------------------------------

/** Challenge + pump + disruption, each 0-3, total 0-9. */
export function stimulusScore(check: StimulusCheck, disruption: 0 | 1 | 2 | 3): number {
  return check.challenge + check.pump + disruption;
}

/** Disruption (0-3) from the muscle's next check-in: healed a while ago 0, just in time 2, still sore 3. */
export function disruptionFor(soreness: Soreness): 0 | 2 | 3 {
  return soreness === 0 ? 0 : soreness === 1 ? 2 : 3;
}

/**
 * Table 2.2: 0-3 adds 2 to 4 sets (the low end when cutting), 4-6 progresses normally,
 * 7-9 drops 1 to 2 (the low end, 2, when cutting). Maintaining takes the middle of an add range.
 */
export function week1SetChange(score: number, dietPhase: DietPhase): number {
  if (score <= 3) return dietPhase === "hypocaloric" ? 2 : dietPhase === "hypercaloric" ? 4 : 3;
  if (score <= 6) return 0;
  return dietPhase === "hypocaloric" ? -2 : -1;
}

// ---- MusclePerformance per muscle per week -----------------------------------------------------

/** Reps short of last time that still count as matching when the load went up (about 1 per 5%, at most 2). */
function loadAllowance(weight: number, previousWeight: number): number {
  if (weight <= previousWeight || previousWeight <= 0) return 0;
  return Math.min(2, Math.ceil((weight / previousWeight - 1) / 0.05));
}

interface Previous { weight: number; reps: number }

function setScore(
  set: { reps: number; weight: number }, targetReps: number, repsLeft: number, repsLeftTarget: number, previous: Previous | undefined,
): MusclePerformance {
  const extraReps = set.reps - targetReps;
  const spare = repsLeft - repsLeftTarget; // more left in the tank than planned
  // 3 is a real drop: fewer reps than the same set last time, allowing for a heavier load.
  if (previous && set.reps < previous.reps - loadAllowance(set.weight, previous.weight)) return 3;
  // Missing a target while matching last time is ordinary (targets add reps every week).
  if (extraReps < 0) return 2;
  if (spare < 0 && extraReps < 2) return 2; // hit it only by going past the planned effort
  if (extraReps >= 2 || spare >= 2) return 0; // beat it, or hit it early
  return 1;
}

function previousSet(history: CompletedWorkoutRecord[], before: CompletedWorkoutRecord, exerciseId: string, index: number): Previous | undefined {
  const earlier = history.filter(r => r.completedAt < before.completedAt).sort((a, b) => b.completedAt - a.completedAt);
  for (const r of earlier) for (const e of r.exercises) {
    const set = e.exerciseId === exerciseId ? e.sets[index] : undefined;
    if (set?.completed) return { weight: set.weight, reps: set.reps };
  }
  return undefined;
}

/**
 * 0-3 for a muscle across the given records. Each completed set with a planned target is scored:
 * 3 = fewer reps than the same set last time (allowing for a heavier load), 2 = missed the target but matched
 * last time, or hit it only by going past the planned reps left, 1 = on target, 0 = beat it or hit it early.
 * The scores are averaged over the muscle's sets. Records without targets (logged before the RP engine)
 * give undefined, and the decision falls back to the planned ramp.
 * `history` is where "last time" comes from; it defaults to `records`.
 */
export function musclePerformance(input: {
  records: CompletedWorkoutRecord[]; muscle: MuscleGroup; lookup: Lookup; repsLeftTarget: number;
  history?: CompletedWorkoutRecord[];
}): MusclePerformance | undefined {
  const history = input.history ?? input.records;
  const scores: number[] = [];
  for (const record of input.records) for (const ex of record.exercises) {
    if (input.lookup(ex.exerciseId)?.primaryMuscle !== input.muscle) continue;
    const planned = ex.targetRIR ?? input.repsLeftTarget;
    const left = ex.repsInReserve ?? planned;
    ex.sets.forEach((set, i) => {
      if (!set.completed || !set.target) return;
      scores.push(setScore(set, set.target.reps, left, planned, previousSet(history, record, ex.exerciseId, i)));
    });
  }
  if (!scores.length) return undefined;
  return Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) as MusclePerformance;
}

/** The muscle's soreness from the most recent check-in that mentions it. */
export function latestSoreness(records: CompletedWorkoutRecord[], muscle: MuscleGroup): Soreness | undefined {
  const sorted = [...records].sort((a, b) => b.completedAt - a.completedAt);
  return sorted.find(r => r.checkIn?.[muscle] !== undefined)?.checkIn?.[muscle];
}

// ---- Weekly set decision (SoHT Table 2.3) ------------------------------------------------

/** Set change range per cell. Row = soreness (0 healed early, 1 just in time, 2 still sore), column = performance. */
const ADD_RANGES: Record<Soreness, ([number, number] | "recovery")[]> = {
  0: [[1, 3], [0, 2], [0, 0], "recovery"],
  1: [[0, 0], [0, 0], [0, 0], "recovery"],
  2: [[0, 0], [0, 0], [0, 0], "recovery"],
};

/** High end when gaining, low end when cutting, middle (rounded down) when maintaining. */
function pick([lo, hi]: [number, number], dietPhase: DietPhase): number {
  return dietPhase === "hypercaloric" ? hi : dietPhase === "hypocaloric" ? lo : Math.floor((lo + hi) / 2);
}

export function plannedSetsFor(meso: Mesocycle, muscle: MuscleGroup, week: number): number {
  return meso.adaptiveSets?.[muscle]?.[week - 1] ?? meso.volumeProgression[muscle]?.[week - 1] ?? 0;
}

const effect = (delta: number) => delta > 0 ? `${delta} more ${delta === 1 ? "set" : "sets"} next week` : delta < 0 ? `${-delta} fewer ${delta === -1 ? "set" : "sets"} next week` : "sets stay the same";

function causeFor(soreness: Soreness, performance: MusclePerformance): string {
  if (performance === 3) return "could not match its reps from last week";
  if (soreness === 2) return "was still sore";
  if (soreness === 1) return "healed just in time";
  if (performance === 0) return "recovered early and you beat your targets";
  if (performance === 1) return "recovered early and you hit your targets";
  return "hit its targets only by pushing harder than planned";
}

export interface DecideInput {
  meso: Mesocycle;
  muscle: MuscleGroup;
  /** The week the decision applies to (the coming week). */
  week: number;
  soreness: Soreness | undefined;
  performance: MusclePerformance | undefined;
  dietPhase: DietPhase;
  /** The lifter's own landmarks, before the diet shift. */
  landmarks: VolumeLandmarks;
  /** Week 1 stimulus score (0-9). When present it decides the coming week instead of Table 2.3. */
  stimulus?: number;
  /** Most weekly sets the coming week's exercises can hold for this muscle (see caps.ts). */
  capacity?: number;
}

/** Without feedback the plan is followed, but never more than this many sets above last week. */
export const FALLBACK_MAX_ADD = 1;

/**
 * Table 2.2 and 2.3 changes are relative to the sets the muscle did last week (SoHT 96-99): "hold" means the
 * same sets again. The planned ramp is only the default when there is no feedback to go on.
 */
export function decideWeeklySets(input: DecideInput): MuscleWeekDecision {
  const { meso, muscle, week, soreness, performance, dietPhase } = input;
  const planned = plannedSetsFor(meso, muscle, week);
  const hold = (reason: string): MuscleWeekDecision => ({ muscle, week, setDelta: 0, weeklySets: planned, action: "hold", reason });
  if (isDeloadWeek(week, meso.durationWeeks)) return hold(`${muscle} has an easy week, so sets stay as planned.`);
  if (planned <= 0) return hold(`${muscle} is not in your plan, so sets stay the same.`);
  const previous = week > 1 ? plannedSetsFor(meso, muscle, week - 1) : 0;
  const base = previous > 0 ? previous : planned;

  let want = 0;
  let recovery = false;
  let lead: string | undefined; // sentence start up to "so"
  let fallback = false;
  if (input.stimulus !== undefined) {
    want = week1SetChange(input.stimulus, dietPhase);
    lead = input.stimulus <= 3 ? `Week one barely challenged ${muscle}` : input.stimulus <= 6 ? `${muscle} got a good start` : `${muscle} got more than enough in week one`;
  } else if (soreness === undefined || performance === undefined) {
    fallback = true;
    want = Math.min(planned - base, FALLBACK_MAX_ADD);
  } else {
    const cell = ADD_RANGES[soreness][performance];
    if (cell === "recovery") recovery = true; else want = pick(cell, dietPhase);
    lead = `${muscle} ${causeFor(soreness, performance)}`;
  }

  const limits = landmarksFor(input.landmarks, dietPhase);
  const wanted = base + want;
  const recoverable = Math.min(limits.mrv, Math.max(limits.mev, wanted));
  const cap = input.capacity !== undefined && input.capacity > 0 ? input.capacity : Infinity;
  const weeklySets = Math.min(cap, recoverable);
  const capped = weeklySets < recoverable;
  const setDelta = weeklySets - base;
  const action: MuscleWeekDecision["action"] = recovery && setDelta === 0 ? "recovery" : setDelta > 0 ? "add" : setDelta < 0 ? "reduce" : "hold";

  const lowered = muscle.toLowerCase();
  let reason: string;
  if (capped && wanted > weeklySets) reason = `Your ${lowered} exercises can hold ${weeklySets} sets a week, so that is the target. Add another ${lowered} exercise to do more.`;
  else if (weeklySets > wanted) reason = `${muscle} was below the least that still builds muscle, so sets go up to ${weeklySets} next week.`;
  else if (weeklySets < wanted && weeklySets < base) reason = `${muscle} was above the most you can recover from, so sets come down to ${weeklySets} next week.`;
  else if (fallback) reason = `${muscle} sets follow the plan for now.`;
  else {
    reason = `${lead}, so ${effect(setDelta)}.`;
    if (weeklySets < wanted) reason += " That is the most you can recover from.";
  }
  return { muscle, week, setDelta, weeklySets, action, reason };
}

/** Writes the decisions into `adaptiveSets` (copying the planned ramp first). Returns a new mesocycle. */
export function applyWeekDecisions(meso: Mesocycle, decisions: MuscleWeekDecision[]): Mesocycle {
  const adaptiveSets: NonNullable<Mesocycle["adaptiveSets"]> = { ...(meso.adaptiveSets ?? {}) };
  for (const d of decisions) {
    const row = [...(adaptiveSets[d.muscle] ?? meso.volumeProgression[d.muscle] ?? [])];
    while (row.length < d.week) row.push(0);
    row[d.week - 1] = d.weeklySets;
    adaptiveSets[d.muscle] = row;
  }
  return { ...meso, adaptiveSets };
}

/**
 * Decides the coming week for every muscle in the plan. `checkIn` is the soreness check-in taken at the start
 * of the coming week (healed a while ago, just in time, still sore). Call it once, when that check-in is saved.
 */
export function decideNextWeek(input: {
  meso: Mesocycle; week: number; lookup: Lookup; dietPhase: DietPhase;
  landmarks: Record<MuscleGroup, VolumeLandmarks>; checkIn: RecoveryCheckIn;
}): MuscleWeekDecision[] {
  const { meso, week, lookup } = input;
  const records = (meso.completedWorkouts ?? []).filter(r => r.week === week - 1);
  const out: MuscleWeekDecision[] = [];
  for (const muscle of Object.keys(meso.volumeProgression) as MuscleGroup[]) {
    const landmarks = input.landmarks[muscle];
    if (!landmarks || plannedSetsFor(meso, muscle, week) <= 0) continue;
    const soreness = input.checkIn[muscle];
    let stimulus: number | undefined;
    let performance: MusclePerformance | undefined;
    if (week - 1 === 1) {
      const check = stimulusCheckFor(records, muscle, lookup);
      if (check && soreness !== undefined) stimulus = stimulusScore(check, disruptionFor(soreness));
    } else {
      performance = musclePerformance({ records, history: meso.completedWorkouts ?? [], muscle, lookup, repsLeftTarget: getRIRForWeek(week - 1, meso.durationWeeks) });
    }
    const capacity = weeklyCapacity(workoutsForWeek(meso, week), muscle, id => lookup(id)?.primaryMuscle);
    out.push(decideWeeklySets({ meso, muscle, week, soreness, performance, dietPhase: input.dietPhase, landmarks, stimulus, capacity }));
  }
  return out;
}

function stimulusCheckFor(records: CompletedWorkoutRecord[], muscle: MuscleGroup, lookup: Lookup): StimulusCheck | undefined {
  const withCheck = (e: WorkoutExercise) => e.stimulus !== undefined && lookup(e.exerciseId)?.primaryMuscle === muscle;
  return [...records].sort((a, b) => b.completedAt - a.completedAt).flatMap(r => r.exercises).find(withCheck)?.stimulus;
}

// ---- Proposals (never applied automatically) ---------------------------------------------

const BAD_SESSIONS_IN_A_ROW = 2;
const WINDOW_WEEKS = 2;
const lower = (m: MuscleGroup) => m.toLowerCase();
const list = (ms: MuscleGroup[]) => ms.length < 2 ? ms.map(lower).join("") : `${ms.slice(0, -1).map(lower).join(", ")} and ${lower(ms[ms.length - 1])}`;

function needsRecovery(meso: Mesocycle, muscle: MuscleGroup, sorted: CompletedWorkoutRecord[], lookup: Lookup): boolean {
  const lastAccepted = Math.max(0, ...(meso.recoveryWeeks ?? []).filter(r => r.muscle === muscle).map(r => r.week));
  const scores = sorted.filter(r => r.week > lastAccepted)
    .map(r => musclePerformance({ records: [r], history: sorted, muscle, lookup, repsLeftTarget: getRIRForWeek(r.week, meso.durationWeeks) }))
    .filter((p): p is MusclePerformance => p !== undefined);
  return scores.length >= BAD_SESSIONS_IN_A_ROW && scores.slice(-BAD_SESSIONS_IN_A_ROW).every(p => p === 3);
}

/**
 * Recovery-session and early-deload proposals for the given week. A recovery session needs 2 bad sessions in
 * a row for the same muscle; an early deload needs 2 or more muscles, and more than half of those trained in
 * the last 2 weeks, to have needed one (accepted ones count). One bad day never proposes anything.
 * Nothing is proposed while the lifter has automatic progression off.
 */
export function proposalsFor(input: { meso: Mesocycle; week: number; lookup: Lookup; profile?: Pick<UserProfile, "autoProgression"> | null }): TrainingProposal[] {
  const { meso, week, lookup } = input;
  if (!autoProgressionOn(input.profile) || isDeloadWeek(week, meso.durationWeeks)) return [];
  const dismissed = new Set(meso.dismissedProposals ?? []);
  const sorted = [...(meso.completedWorkouts ?? [])].sort((a, b) => a.completedAt - b.completedAt);

  const muscles = new Set<MuscleGroup>();
  for (const r of sorted) for (const e of r.exercises) {
    const m = lookup(e.exerciseId)?.primaryMuscle;
    if (m && e.sets.some(s => s.completed)) muscles.add(m);
  }
  const bad = [...muscles].filter(m => needsRecovery(meso, m, sorted, lookup));

  const inWindow = (w: number) => w > week - WINDOW_WEEKS && w <= week;
  const trained = new Set<MuscleGroup>();
  for (const r of sorted) if (inWindow(r.week)) for (const e of r.exercises) {
    const m = lookup(e.exerciseId)?.primaryMuscle;
    if (m && e.sets.some(s => s.completed)) trained.add(m);
  }
  const accepted = (meso.recoveryWeeks ?? []).filter(r => inWindow(r.week)).map(r => r.muscle);
  const needing = [...new Set([...bad, ...accepted])];
  needing.forEach(m => trained.add(m));

  const deloadId = `early_deload:all:${week}`;
  if (needing.length >= 2 && needing.length > trained.size / 2 && canDeloadAt(meso, week)
    && !dismissed.has(deloadId)) {
    const muscleList = [...needing].sort();
    return [{
      id: deloadId, kind: "early_deload", muscles: muscleList, week,
      title: "Take an easy week now",
      body: `Your ${list(muscleList)} have been struggling to recover. Moving to the easy week now lets your body catch up, and your logged workouts stay exactly as they are.`,
    }];
  }

  return bad.filter(m => !dismissed.has(`recovery_session:${m}:${week}`)).map(m => ({
    id: `recovery_session:${m}:${week}`, kind: "recovery_session" as const, muscles: [m], week,
    title: `Give your ${lower(m)} a lighter day`,
    body: `Your ${lower(m)} could not match their reps from last time in your last two sessions. Do half the sets and half the reps for them today, then go back to your normal plan.`,
  }));
}
