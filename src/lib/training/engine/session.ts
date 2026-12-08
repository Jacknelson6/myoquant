import { readinessHoldsLoad } from "../recovery.ts";
import type { DayOffEffect } from "../day-schedule.ts";
import { autoProgressionOn, type Exercise, type ReadinessSnapshot, type Mesocycle, type MuscleGroup, type RecoveryCheckIn, type SetTarget, type UserProfile, type WeightUnit, type Workout, type WorkoutExercise } from "../types.ts";
import { plannedWorkout, workoutsForWeek } from "../weeks.ts";
import { getRIRForWeek, isDeloadWeek } from "../../rir.ts";
import { exerciseHistory, lastSessionForMuscle } from "./history.ts";
import { isIsolation, loadStepFor, nextSetTargets, repRangeFor, toPastSessions } from "./progression.ts";
import { maxSetsPerExercise, sessionCapacity, splitFrom } from "./caps.ts";
import { PHASE_EFFECTS } from "./phase.ts";

export interface BuildSessionInput {
  meso: Mesocycle;
  workoutId: string;
  week: number;
  checkIn?: RecoveryCheckIn;
  /** Today's wearable reading. Low or very low holds load (never adds work); see readinessHoldsLoad. */
  readiness?: ReadinessSnapshot;
  lookup: (id: string) => Exercise | undefined;
  weightUnit: WeightUnit;
  /** Days off logged since the last Session (see dayOffEffect): hold load and, when sick, hold sets. */
  dayOff?: Pick<DayOffEffect, "holdLoad" | "holdSets">;
  /**
   * Training age sets the reps-left floor; diet phase sets the load step. Defaults: intermediate, maintenance.
   * `autoProgression: false` builds fixed numbers instead (see `fixedSession`).
   */
  profile?: Pick<UserProfile, "trainingAge" | "dietPhase"> & Partial<Pick<UserProfile, "autoProgression" | "recoveryAdjusts">>;
}

const clampSets = (n: number) => Math.min(10, Math.max(1, Math.round(n)));

/**
 * Builds the next session with RP per-set targets (rules in progression.ts).
 * Weekly sets per muscle come from the set algorithm (`adaptiveSets`), else the plan; this function only
 * splits them and sets each set's weight and reps.
 */
export function buildSession(input: BuildSessionInput): Workout {
  const { meso, workoutId, week, checkIn, readiness, lookup, weightUnit } = input;
  if (!autoProgressionOn(input.profile)) return fixedSession(input);
  if (isDeloadWeek(week, meso.durationWeeks)) {
    return { ...plannedWorkout(meso, workoutId, week), checkIn, ...(readiness ? { readiness } : {}) };
  }
  const readinessHold = readinessHoldsLoad(readiness, input.profile);
  const trainingAge = input.profile?.trainingAge ?? "intermediate";
  const dietPhase = input.profile?.dietPhase ?? "maintenance";
  // A week override is the template for that week; its targetSets stand unless the set algorithm decided the week.
  const overridden = !!meso.weekWorkouts?.[String(week)];
  const weekWorkouts = workoutsForWeek(meso, week);
  const template = weekWorkouts.find(w => w.id === workoutId);
  if (!template) throw new Error("Workout does not belong to this plan.");

  const rirForWeek = (w: number) => getRIRForWeek(w, meso.durationWeeks, trainingAge);
  const weekRIR = rirForWeek(week);
  const muscleOf = (ex: WorkoutExercise) => lookup(ex.exerciseId)?.primaryMuscle;
  const muscles = new Set(template.exercises.map(muscleOf).filter((m): m is MuscleGroup => !!m));
  const recoveryIn = (muscle: MuscleGroup | undefined, w: number) => !!muscle && !!meso.recoveryWeeks?.some(r => r.muscle === muscle && r.week === w);

  // Weekly sets per muscle, split across this week's sessions and then across the muscle's exercises.
  const setCounts = new Map<number, number>();
  const notePain = new Set<MuscleGroup>();
  for (const muscle of muscles) {
    const idxs = template.exercises.map((e, i) => (muscleOf(e) === muscle ? i : -1)).filter(i => i >= 0);
    const adaptive = meso.adaptiveSets?.[muscle]?.[week - 1];
    const weekly = adaptive ?? (overridden ? undefined : meso.volumeProgression?.[muscle]?.[week - 1]);
    if (weekly === undefined) idxs.forEach(i => setCounts.set(i, template.exercises[i].targetSets));
    else {
      // Every exercise for the muscle this week gets a share of its weekly sets, starting from its planned sets
      // (so a week that matches the plan runs as planned, and an evenly planned week splits evenly), never past the
      // per-exercise cap, and no session past what one session can hold for the muscle. Volume the caps cannot hold
      // is dropped: more sets need another exercise.
      const sessions = weekWorkouts.filter(w => w.exercises.some(e => muscleOf(e) === muscle));
      const slots = sessions.flatMap((w, k) => w.exercises.filter(e => muscleOf(e) === muscle).map(e => ({ k, planned: e.targetSets })));
      const counts = sessions.map((_, k) => slots.filter(x => x.k === k).length);
      const shares = splitFrom(weekly, slots.map(x => x.planned), slots.map(() => maxSetsPerExercise(muscle)),
        { of: slots.map(x => x.k), caps: counts.map(n => sessionCapacity(muscle, n)) });
      const at = Math.max(0, sessions.findIndex(w => w.id === workoutId));
      const start = counts.slice(0, at).reduce((a, b) => a + b, 0);
      const perExercise = shares.slice(start, start + idxs.length);
      idxs.forEach((i, n) => setCounts.set(i, Math.max(1, perExercise[n])));
    }
    // A pain note on the muscle's last session holds the load (never a swap: notes are not exercise feedback).
    const last = lastSessionForMuscle(meso, muscle, lookup);
    if (Array.isArray(last?.noteFlags) && last.noteFlags.some(f => f.muscle === muscle && f.kind === "pain")) notePain.add(muscle);
  }

  const exercises = template.exercises.map((ex, i): WorkoutExercise => {
    const info = lookup(ex.exerciseId);
    const muscle = info?.primaryMuscle;
    const recovery = recoveryIn(muscle, week);
    let count = clampSets(setCounts.get(i) ?? ex.targetSets);
    if (recovery) count = Math.max(1, Math.ceil(count / 2));

    // Recovery sessions are halved on purpose, so they never anchor the next one.
    const entries = exerciseHistory(meso, ex.exerciseId).filter(h => !recoveryIn(muscle, h.week));
    // A sick day holds sets: no more than last time.
    const lastCount = entries.at(-1)?.exercise.sets.filter(s => s.completed).length ?? 0;
    if (input.dayOff?.holdSets && lastCount > 0) count = Math.min(count, lastCount);
    const jointFeel = entries.at(-1)?.exercise.feedback?.jointFeel;
    const pain = jointFeel === "pain";
    const equipment = (info?.equipment ?? "").toLowerCase();
    const prog = nextSetTargets({
      history: toPastSessions(entries, rirForWeek),
      range: repRangeFor(ex, info),
      weekRIR,
      previousWeekRIR: week > 1 ? rirForWeek(week - 1) : undefined,
      unit: weightUnit,
      step: loadStepFor(info, weightUnit, dietPhase, ex.loadStep),
      loadRepBuffer: PHASE_EFFECTS[dietPhase]?.loadRepBuffer ?? 0,
      sets: count,
      isolation: isIsolation(info),
      dumbbell: equipment === "dumbbell",
      bodyweight: equipment === "bodyweight",
      freeze: pain,
      hold: input.dayOff?.holdLoad,
      holdLoad: jointFeel === "mild" ? "mild" : muscle && notePain.has(muscle) ? "note" : readinessHold ? "readiness" : undefined,
      recovery,
      muscle,
      suggestedWeight: ex.suggestedWeight,
    });
    const bodyweight = equipment === "bodyweight" || (entries.length > 0 && prog.targets.every(t => t.weight === 0));
    return {
      ...ex, feedback: undefined, repsInReserve: undefined, stimulus: undefined,
      targetSets: prog.targets.length, targetReps: prog.targets[0].reps, targetRIR: weekRIR,
      targetReason: prog.reason, engineNote: prog.reason,
      firstExposure: prog.firstExposure || undefined,
      painHold: pain || undefined, swapSuggested: pain || undefined,
      sets: prog.targets.map(target => ({ target, weight: target.weight, reps: target.reps, completed: false,
        ...(bodyweight && target.weight === 0 ? { bodyweight: true } : {}) })),
    };
  });

  return {
    ...template, completed: false, completedAt: undefined, feedback: undefined, isReview: undefined,
    targetWeek: week, mesocycleId: meso.id, checkIn, ...(readiness ? { readiness } : {}), exercises,
  };
}

/**
 * Automatic progression off: fixed numbers. Each exercise gets the plan's set count for the week, and each set
 * repeats what was last logged for it (extra sets repeat the last one). With no history the plan's starting
 * weight and reps are used. Nothing reads adaptive sets, recovery sessions, check-ins or the deload halving.
 */
export function fixedSession(input: BuildSessionInput): Workout {
  const { meso, workoutId, week, checkIn, readiness, lookup } = input;
  const template = workoutsForWeek(meso, week).find(w => w.id === workoutId);
  if (!template) throw new Error("Workout does not belong to this plan.");
  const recoveryIn = (muscle: MuscleGroup | undefined, w: number) => !!muscle && !!meso.recoveryWeeks?.some(r => r.muscle === muscle && r.week === w);

  const exercises = template.exercises.map((ex): WorkoutExercise => {
    const info = lookup(ex.exerciseId);
    const muscle = info?.primaryMuscle;
    const count = clampSets(ex.targetSets);
    // Halved recovery sessions never set the numbers.
    const entries = exerciseHistory(meso, ex.exerciseId).filter(h => !recoveryIn(muscle, h.week));
    const lastEntry = entries.at(-1);
    const lastSets = (lastEntry?.exercise.sets ?? []).filter(s => s.completed && s.reps > 0);
    const bodyweight = (info?.equipment ?? "").toLowerCase() === "bodyweight";
    const pain = lastEntry?.exercise.feedback?.jointFeel === "pain";
    let targets: SetTarget[];
    let reason: string;
    if (lastSets.length > 0) {
      targets = Array.from({ length: count }, (_, i) => {
        const s = lastSets[Math.min(i, lastSets.length - 1)];
        return { weight: s.weight, reps: s.reps };
      });
      reason = "Same weight and reps as last time.";
    } else {
      const weight = bodyweight ? 0 : ex.suggestedWeight ?? 0;
      targets = Array.from({ length: count }, () => ({ weight, reps: Math.max(1, ex.targetReps) }));
      reason = weight > 0 || bodyweight ? "Starting numbers from your plan." : "Pick a weight that suits you and log what you do.";
    }
    const first = lastSets.length === 0 && !bodyweight && targets[0].weight <= 0;
    const noLoad = bodyweight || (lastSets.length > 0 && targets.every(t => t.weight === 0));
    return {
      ...ex, feedback: undefined, repsInReserve: undefined, stimulus: undefined,
      targetSets: targets.length, targetReps: targets[0].reps, targetRIR: undefined,
      targetReason: reason, engineNote: reason,
      firstExposure: first || undefined,
      painHold: pain || undefined, swapSuggested: pain || undefined,
      sets: targets.map(target => ({ target, weight: target.weight, reps: target.reps, completed: false,
        ...(noLoad && target.weight === 0 ? { bodyweight: true } : {}) })),
    };
  });

  return {
    ...template, completed: false, completedAt: undefined, feedback: undefined, isReview: undefined,
    targetWeek: week, mesocycleId: meso.id, checkIn, ...(readiness ? { readiness } : {}), exercises,
  };
}
