import { isLoggedSet } from "./training/metrics";
export { isLoggedSet, estimate1RM } from "./training/metrics";
import {
  ALL_MUSCLE_GROUPS,
  useAppStore,
  type MuscleGroup,
  type Mesocycle,
  type WorkoutExercise,
} from "./store";
import { getExerciseById } from "./exercises";
import { calendarWeek } from "./home-summary";

// Indirect (secondary) muscle work counts as a fraction of a direct set (RP convention).
export const SECONDARY_MUSCLE_CREDIT = 0.5;

// isLoggedSet: a set the user actually performed. Skipped sets are saved as
// completed with 0 reps; logging requires reps > 0 (weight may be 0 for
// bodyweight). Use it everywhere sets count toward volume/stats.
// Current training week, Monday 00:00 → Sunday 23:59 (local time).
export function getWeekRange(now: number = Date.now()): { start: number; end: number } {
  return calendarWeek(now);
}

// Estimated 1RM — average of Epley and Brzycki. Reps are capped at 15 inside
// the formula (estimates degrade at very high reps) so the result stays
// continuous and non-decreasing in reps: more reps at the same weight can
// never lower the estimate.
export interface CompletedSession {
  completedAt: number;
  exercises: WorkoutExercise[];
}

// Every completed session across all mesocycles, sorted chronologically.
// Prefers the completedWorkouts history; falls back to the legacy
// workouts[].completed shape for older mesocycles.
export function allCompletedSessions(mesocycles: Mesocycle[]): CompletedSession[] {
  const sessions: CompletedSession[] = [];
  for (const meso of mesocycles) {
    const history = meso.completedWorkouts ?? [];
    if (history.length > 0) {
      for (const rec of history) {
        sessions.push({ completedAt: rec.completedAt ?? 0, exercises: rec.exercises });
      }
    } else {
      for (const w of meso.workouts) {
        if (w.completed) {
          sessions.push({ completedAt: w.completedAt ?? 0, exercises: w.exercises });
        }
      }
    }
  }
  return sessions.sort((a, b) => a.completedAt - b.completedAt);
}

// All completed sessions (exercise arrays) within [start, end].
function completedSessionsInRange(
  mesocycles: Mesocycle[],
  start: number,
  end: number
): WorkoutExercise[][] {
  return allCompletedSessions(mesocycles)
    .filter((s) => s.completedAt >= start && s.completedAt <= end)
    .map((s) => s.exercises);
}

// Total logged sets in the current week (raw count, not muscle-weighted).
export function totalSetsThisWeek(mesocycles: Mesocycle[]): number {
  const { start, end } = getWeekRange();
  let total = 0;
  for (const exercises of completedSessionsInRange(mesocycles, start, end)) {
    for (const ex of exercises) total += ex.sets.filter(isLoggedSet).length;
  }
  return total;
}

// Logged sets per muscle this week, crediting secondary muscles fractionally.
export function setsPerMuscleThisWeek(mesocycles: Mesocycle[]): Record<MuscleGroup, number> {
  const { start, end } = getWeekRange();
  const counts = {} as Record<MuscleGroup, number>;
  ALL_MUSCLE_GROUPS.forEach((m) => (counts[m] = 0));

  // Resolve custom exercises straight from the store rather than relying on
  // the module-global lookup registered in a useEffect — that registration
  // runs after the render that computes these stats, so freshly hydrated
  // custom exercises would otherwise be silently dropped.
  const customExercises = useAppStore.getState().customExercises;

  for (const exercises of completedSessionsInRange(mesocycles, start, end)) {
    for (const ex of exercises) {
      const completed = ex.sets.filter(isLoggedSet).length;
      if (completed === 0) continue;
      const data =
        getExerciseById(ex.exerciseId) ??
        customExercises.find((e) => e.id === ex.exerciseId);
      if (!data) continue;
      counts[data.primaryMuscle] += completed;
      for (const sec of data.secondaryMuscles ?? []) {
        if (counts[sec] !== undefined) counts[sec] += completed * SECONDARY_MUSCLE_CREDIT;
      }
    }
  }

  ALL_MUSCLE_GROUPS.forEach((m) => (counts[m] = Math.round(counts[m] * 10) / 10));
  return counts;
}

/**
 * One counting rule for "sets this week" on Progress. `logged` is the raw number of
 * sets performed; `perMuscle` credits each set to its working muscle in full and to
 * helper muscles at SECONDARY_MUSCLE_CREDIT, so `muscleTotal` (the sum of the bars)
 * is larger than `logged` whenever helpers did work. Show both, labelled.
 */
export function weeklyVolume(mesocycles: Mesocycle[]): {
  logged: number;
  perMuscle: Record<MuscleGroup, number>;
  muscleTotal: number;
} {
  const perMuscle = setsPerMuscleThisWeek(mesocycles);
  const muscleTotal = Math.round(Object.values(perMuscle).reduce((s, v) => s + v, 0) * 10) / 10;
  return { logged: totalSetsThisWeek(mesocycles), perMuscle, muscleTotal };
}
