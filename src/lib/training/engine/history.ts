import type { CompletedWorkoutRecord, Exercise, ExerciseFeedback, Mesocycle, MuscleGroup, WorkoutExercise, WorkoutSet } from "../types.ts";
import type { Performance } from "./score.ts";

export interface ExerciseHistoryEntry { completedAt: number; week: number; exercise: WorkoutExercise }

function byTime(meso: Mesocycle): CompletedWorkoutRecord[] {
  return [...(meso.completedWorkouts ?? [])].sort((a, b) => a.completedAt - b.completedAt);
}

export function exerciseHistory(meso: Mesocycle, exerciseId: string): ExerciseHistoryEntry[] {
  return byTime(meso).flatMap(r => r.exercises
    .filter(e => e.exerciseId === exerciseId && e.sets.some(s => s.completed))
    .map(exercise => ({ completedAt: r.completedAt, week: r.week, exercise })));
}

export function topSet(ex: WorkoutExercise): WorkoutSet | undefined {
  return ex.sets.filter(s => s.completed && s.reps > 0 && s.weight >= 0)
    .reduce<WorkoutSet | undefined>((best, s) => !best || s.weight > best.weight || (s.weight === best.weight && s.reps > best.reps) ? s : best, undefined);
}

export function performanceTrend(history: ExerciseHistoryEntry[]): Performance {
  if (history.length < 2) return "same";
  const prev = topSet(history[history.length - 2].exercise), last = topSet(history[history.length - 1].exercise);
  if (!prev || !last) return "same";
  if (last.weight > prev.weight) return "up";
  if (last.weight < prev.weight) return "same";
  if (last.reps > prev.reps) return "up";
  if (last.reps < prev.reps) return "down";
  return "same";
}

export function lastSessionForMuscle(meso: Mesocycle, muscle: MuscleGroup, lookup: (id: string) => Exercise | undefined): CompletedWorkoutRecord | undefined {
  return byTime(meso).reverse().find(r => r.exercises.some(e => lookup(e.exerciseId)?.primaryMuscle === muscle && e.sets.some(s => s.completed)));
}

const JOINT_ORDER: ExerciseFeedback["jointFeel"][] = ["good", "mild", "pain"];
export function worstJointFeel(exercises: WorkoutExercise[]): ExerciseFeedback["jointFeel"] | undefined {
  const feels = exercises.map(e => e.feedback?.jointFeel).filter((f): f is ExerciseFeedback["jointFeel"] => !!f);
  if (!feels.length) return undefined;
  return feels.reduce((worst, f) => JOINT_ORDER.indexOf(f) > JOINT_ORDER.indexOf(worst) ? f : worst);
}
