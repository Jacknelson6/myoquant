// One session lifecycle for the app (store.ts) and the MCP (agents/domain.ts), so both follow the same RP
// engine (src/lib/training/engine). Pure functions: no store, no clock, no network. Callers own side effects.
import {
  autoProgressionOn, type CompletedWorkoutRecord, type Exercise, type Mesocycle, type MuscleGroup, type MuscleWeekDecision,
  type ReadinessSnapshot, type RecoveryCheckIn, type RestCheckin, type UserProfile, type VolumeLandmarks, type WeightUnit, type Workout,
} from "./types.ts";
import { currentTrainingWeek, workoutsForWeek } from "./weeks.ts";
import { buildSession } from "./engine/session.ts";
import type { DayOffEffect } from "./day-schedule.ts";
import { applyWeekDecisions, decideNextWeek, plannedSetsFor } from "./engine/volume.ts";
import { isDeloadWeek } from "../rir.ts";
import { baseLandmarks } from "./landmarks.ts";

export type Lookup = (exerciseId: string) => Exercise | undefined;

const allHealed = (meso: Mesocycle): RecoveryCheckIn =>
  Object.fromEntries((Object.keys(meso.volumeProgression) as MuscleGroup[]).map(m => [m, 0 as const])) as RecoveryCheckIn;

/** A skipped (absent or empty) check-in means "assume you've healed": every muscle counts as healed a while ago (0). */
const answeredCheckIn = (meso: Mesocycle, checkIn?: RecoveryCheckIn): RecoveryCheckIn =>
  checkIn && Object.keys(checkIn).length > 0 ? checkIn : allHealed(meso);

/**
 * True when this week's sets are still to be decided: automatic progression on, weeks 2 on, the current week,
 * not the deload, not yet decided.
 */
export function weekDecisionDue(meso: Mesocycle, week: number, profile: UserProfile | null | undefined): boolean {
  return !!profile && autoProgressionOn(profile) && week >= 2 && week <= meso.durationWeeks && week === currentTrainingWeek(meso)
    && !isDeloadWeek(week, meso.durationWeeks) && !meso.decidedWeeks?.includes(week);
}

/**
 * The lifter's landmarks (before the eating phase, which the decision applies) as a decision for this week of this
 * block sees them: experience, the Limit learned from earlier weeks and blocks, and any override. `mesocycles` is every
 * block (the store's list or the snapshot's); this block's copy in it is replaced by `meso`.
 */
export function decisionLandmarks(meso: Mesocycle, week: number, profile: UserProfile, lookup: Lookup, mesocycles?: Mesocycle[], restCheckins?: readonly RestCheckin[]): Record<MuscleGroup, VolumeLandmarks> {
  const all = [...(mesocycles ?? []).filter(m => m.id !== meso.id), meso];
  return baseLandmarks({ profile, mesocycles: all, lookup, until: { mesocycleId: meso.id, week }, restCheckins });
}

/** Decides the week's sets once (SoHT Tables 2.2 and 2.3). Returns the same object when nothing was due. */
export function decideWeek(input: {
  meso: Mesocycle; week: number; profile: UserProfile | null | undefined; checkIn?: RecoveryCheckIn; lookup: Lookup; mesocycles?: Mesocycle[];
  restCheckins?: readonly RestCheckin[];
}): Mesocycle {
  const { meso, week, profile, lookup } = input;
  if (!profile || !weekDecisionDue(meso, week, profile)) return meso;
  const decisions = decideNextWeek({ meso, week, lookup, dietPhase: profile.dietPhase, landmarks: decisionLandmarks(meso, week, profile, lookup, input.mesocycles, input.restCheckins),
    checkIn: answeredCheckIn(meso, input.checkIn) });
  return { ...meso, adaptiveSets: applyWeekDecisions(meso, decisions).adaptiveSets, decidedWeeks: [...(meso.decidedWeeks ?? []), week] };
}

export interface PrepareSessionInput {
  meso: Mesocycle;
  workoutId: string;
  week: number;
  checkIn?: RecoveryCheckIn;
  /** Today's wearable reading, built with readinessSnapshot (src/lib/training/recovery.ts). Only holds load. */
  readiness?: ReadinessSnapshot;
  /** Days off since the last Session (dayOffEffect in day-schedule.ts). Only holds load or sets. */
  dayOff?: Pick<DayOffEffect, "holdLoad" | "holdSets">;
  profile: UserProfile | null | undefined;
  lookup: Lookup;
  weightUnit: WeightUnit;
  /** Every block, so the decision sees the learned Limit. */
  mesocycles?: Mesocycle[];
  /** Rest day check-ins, which the learned Limit also learns from. */
  restCheckins?: readonly RestCheckin[];
}

/**
 * Starting a workout: runs the weekly set decision when due, then builds the session from the updated block.
 * `meso` in the result is the input object itself when the decision was not due, so callers can skip the write.
 */
export function prepareSession(input: PrepareSessionInput): { meso: Mesocycle; workout: Workout } {
  const meso = decideWeek(input);
  const workout = buildSession({ meso, workoutId: input.workoutId, week: input.week, checkIn: input.checkIn, readiness: input.readiness, dayOff: input.dayOff,
    lookup: input.lookup, weightUnit: input.weightUnit, profile: input.profile ?? undefined });
  return { meso, workout };
}

/**
 * The block that owns a workout: its `mesocycleId`, else the active block that schedules it, else any block
 * that schedules it.
 */
export function owningMesocycle(mesocycles: Mesocycle[], workout: Pick<Workout, "id" | "mesocycleId">): Mesocycle | undefined {
  const schedules = (m: Mesocycle) => m.workouts.some(w => w.id === workout.id);
  return (workout.mesocycleId ? mesocycles.find(m => m.id === workout.mesocycleId) : undefined)
    ?? mesocycles.find(m => m.active && schedules(m)) ?? mesocycles.find(schedules);
}

/** The week a workout belongs to: its stamped `targetWeek`, else `fallbackWeek`, else the block's current week. */
export function sessionWeek(meso: Mesocycle, workout: Pick<Workout, "targetWeek">, fallbackWeek?: number): number {
  return workout.targetWeek ?? fallbackWeek ?? currentTrainingWeek(meso);
}

export interface CompleteSessionInput {
  meso: Mesocycle;
  workout: Workout;
  now: number;
  /** Used only when the workout carries no `targetWeek` (sessions saved before weeks were stamped). */
  fallbackWeek?: number;
}

export interface CompletedSession {
  meso: Mesocycle;
  week: number;
  record: CompletedWorkoutRecord;
  /** The workout history row, owned by `meso`. */
  history: Workout & { id: string; mesocycleId: string; completed: true; completedAt: number };
}

/**
 * Finishing a workout: appends the completion record to the owning block and returns the history row.
 * The template mirror (`completed`, `completedAt`, `startedAt`, `feedback`) is still read by block history.
 */
export function completeSession(input: CompleteSessionInput): CompletedSession {
  const { meso, workout, now } = input;
  const week = sessionWeek(meso, workout, input.fallbackWeek);
  const record: CompletedWorkoutRecord = {
    workoutId: workout.id, week, completedAt: now, exercises: workout.exercises,
    feedback: workout.feedback, checkIn: workout.checkIn, ...(workout.readiness ? { readiness: workout.readiness } : {}),
  };
  const updated: Mesocycle = {
    ...meso,
    completedWorkouts: [...(meso.completedWorkouts ?? []), record],
    workouts: meso.workouts.map(w => w.id === workout.id
      ? { ...w, completed: true, completedAt: now, startedAt: workout.startedAt, feedback: workout.feedback } : w),
  };
  return {
    meso: updated, week, record,
    history: { ...workout, id: `${workout.id}-${now}`, targetWeek: week, mesocycleId: meso.id, completed: true, completedAt: now },
  };
}

// ---- Explaining a week's sets (read side, for the MCP and analytics) -----------------------

export interface MuscleWeekSets {
  muscle: MuscleGroup;
  /** Sets the block's ramp planned for the week. */
  plannedSets: number;
  /** Sets the lifter does this week: the decision when made, else the plan. */
  sets: number;
  setDelta: number;
  action?: MuscleWeekDecision["action"];
  /** Plain English. */
  reason: string;
}

export interface WeekSets { week: number; decided: boolean; muscles: MuscleWeekSets[] }

/** The check-in the week's first workout carried (the one the decision used); absent means skipped. */
function weekCheckIn(meso: Mesocycle, week: number, active?: Workout | null): RecoveryCheckIn | undefined {
  const first = [...(meso.completedWorkouts ?? [])].filter(r => r.week === week).sort((a, b) => a.completedAt - b.completedAt)[0];
  if (first) return first.checkIn;
  return active && active.mesocycleId === meso.id && active.targetWeek === week ? active.checkIn : undefined;
}

/**
 * Per-muscle sets for a week against the plan, with the reason. For a decided week the decision is replayed on
 * the block as it stood then (records before the week, the week's own check-in); if the replay no longer matches
 * what was saved (for example the diet phase changed since), the saved sets stand with a plain reason.
 */
export function explainWeek(input: {
  meso: Mesocycle; week: number; profile: UserProfile | null | undefined; lookup: Lookup; activeWorkout?: Workout | null; mesocycles?: Mesocycle[];
  restCheckins?: readonly RestCheckin[];
}): WeekSets {
  const { meso, week, profile, lookup } = input;
  const muscles = (Object.keys(meso.volumeProgression) as MuscleGroup[]).filter(m => plannedSetsFor(meso, m, week) > 0 || (meso.volumeProgression[m]?.[week - 1] ?? 0) > 0);
  const decided = !!meso.decidedWeeks?.includes(week);
  const planned = (m: MuscleGroup) => meso.volumeProgression[m]?.[week - 1] ?? 0;
  if (!autoProgressionOn(profile)) {
    // Fixed numbers: sessions use the week's workouts as written, so the ramp and any earlier decisions are not in play.
    const fixed = new Map<MuscleGroup, number>();
    for (const w of workoutsForWeek(meso, week)) for (const e of w.exercises) {
      const m = lookup(e.exerciseId)?.primaryMuscle;
      if (m) fixed.set(m, (fixed.get(m) ?? 0) + e.targetSets);
    }
    return { week, decided: false, muscles: [...fixed].map(([muscle, sets]) => ({ muscle, plannedSets: sets, sets, setDelta: 0,
      reason: `Automatic progression is off, so ${muscle} keeps the ${sets} sets in your plan.` })) };
  }
  if (!decided || !profile) {
    return { week, decided, muscles: muscles.map(muscle => {
      const sets = plannedSetsFor(meso, muscle, week);
      return { muscle, plannedSets: planned(muscle), sets, setDelta: sets - planned(muscle),
        reason: isDeloadWeek(week, meso.durationWeeks) ? `${muscle} has an easy week, so sets stay as planned.`
          : decided ? `${muscle} does ${sets} sets this week.` : `${muscle} sets are decided when this week's first workout starts.` };
    }) };
  }
  const asThen: Mesocycle = {
    ...meso,
    completedWorkouts: (meso.completedWorkouts ?? []).filter(r => r.week < week),
    decidedWeeks: (meso.decidedWeeks ?? []).filter(w => w < week),
    adaptiveSets: Object.fromEntries(Object.entries(meso.adaptiveSets ?? {}).map(([m, row]) => {
      const copy = [...(row ?? [])]; copy[week - 1] = meso.volumeProgression[m as MuscleGroup]?.[week - 1] ?? 0; return [m, copy];
    })),
  };
  const replay = decideNextWeek({ meso: asThen, week, lookup, dietPhase: profile.dietPhase, landmarks: decisionLandmarks(meso, week, profile, lookup, input.mesocycles, input.restCheckins),
    checkIn: answeredCheckIn(meso, weekCheckIn(meso, week, input.activeWorkout)) });
  return { week, decided, muscles: muscles.map(muscle => {
    const sets = plannedSetsFor(meso, muscle, week);
    const d = replay.find(r => r.muscle === muscle);
    const matches = d && d.weeklySets === sets;
    return { muscle, plannedSets: planned(muscle), sets, setDelta: sets - planned(muscle), action: matches ? d.action : undefined,
      reason: matches ? d.reason : `${muscle} does ${sets} sets this week.` };
  }) };
}
