import type { Exercise, Mesocycle, MuscleGroup, RecoveryCheckIn, UserProfile, WeightUnit, Workout, WorkoutExercise } from "../types.ts";
import { plannedWorkout, workoutsForWeek } from "../weeks.ts";
import { getRIRForWeek, isDeloadWeek } from "../../rir.ts";
import { exerciseHistory, lastSessionForMuscle } from "./history.ts";
import { isIsolation, loadStepFor, nextSetTargets, repRangeFor, toPastSessions } from "./progression.ts";

export interface BuildSessionInput {
  meso: Mesocycle;
  workoutId: string;
  week: number;
  checkIn?: RecoveryCheckIn;
  lookup: (id: string) => Exercise | undefined;
  weightUnit: WeightUnit;
  /** Training age sets the reps-left floor; diet phase sets the load step. Defaults: intermediate, maintenance. */
  profile?: Pick<UserProfile, "trainingAge" | "dietPhase">;
}

const clampSets = (n: number) => Math.min(10, Math.max(1, Math.round(n)));

/**
 * Builds the next session with RP per-set targets (rules in progression.ts).
 * Weekly sets per muscle come from the set algorithm (`adaptiveSets`), else the plan; this function only
 * splits them and sets each set's weight and reps.
 */
export function buildSession(input: BuildSessionInput): Workout {
  const { meso, workoutId, week, checkIn, lookup, weightUnit } = input;
  if (isDeloadWeek(week, meso.durationWeeks)) {
    return { ...plannedWorkout(meso, workoutId, week), checkIn };
  }
  const trainingAge = input.profile?.trainingAge ?? "intermediate";
  const dietPhase = input.profile?.dietPhase ?? "maintenance";
  // A week override is the template for that week; its targetSets stand unless the set algorithm decided the week.
  const overridden = !!meso.weekWorkouts?.[String(week)];
  const weekWorkouts = workoutsForWeek(meso, week);
  const template = weekWorkouts.find(w => w.id === workoutId);
  if (!template) throw new Error("Workout does not belong to this mesocycle.");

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
      const sessions = Math.max(1, weekWorkouts.filter(w => w.exercises.some(e => muscleOf(e) === muscle)).length);
      const perSession = Math.max(idxs.length, Math.round(weekly / sessions));
      const base = Math.floor(perSession / idxs.length), extra = perSession % idxs.length;
      idxs.forEach((i, n) => setCounts.set(i, base + (n < extra ? 1 : 0)));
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
      sets: count,
      isolation: isIsolation(info),
      dumbbell: equipment === "dumbbell",
      bodyweight: equipment === "bodyweight",
      freeze: pain,
      holdLoad: jointFeel === "mild" ? "mild" : muscle && notePain.has(muscle) ? "note" : undefined,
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
    targetWeek: week, mesocycleId: meso.id, checkIn, exercises,
  };
}
