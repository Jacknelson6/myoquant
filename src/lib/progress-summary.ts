import type { WorkoutExercise } from "./training/types.ts";
import { estimate1RM, isLoggedSet } from "./training/metrics.ts";

interface Session { completedAt: number; exercises: WorkoutExercise[] }

/** Session-best score for one exercise: estimated 1RM, or reps when no load was added. */
function sessionBest(ex: WorkoutExercise): { e1rm: number; reps: number } | null {
  let e1rm = 0, reps = 0, any = false;
  for (const s of ex.sets) {
    if (!isLoggedSet(s)) continue;
    any = true;
    e1rm = Math.max(e1rm, estimate1RM(s.weight, s.reps));
    reps = Math.max(reps, s.reps);
  }
  return any ? { e1rm, reps } : null;
}

const beats = (a: { e1rm: number; reps: number }, b: { e1rm: number; reps: number }) =>
  a.e1rm > 0 || b.e1rm > 0 ? a.e1rm > b.e1rm : a.reps > b.reps;

/**
 * For lifts trained inside [start, end], compares this week's best set with the
 * last session before the week. `compared` only counts lifts with an earlier session.
 * `newBests` counts sessions (all time) that beat every earlier session of that lift.
 */
export function liftTrend(sessions: Session[], start: number, end: number): {
  up: number; down: number; same: number; compared: number; trainedThisWeek: number; newBests: number;
} {
  const sorted = [...sessions].sort((a, b) => a.completedAt - b.completedAt);
  const before = new Map<string, { e1rm: number; reps: number }>();
  const thisWeek = new Map<string, { e1rm: number; reps: number }>();
  const allTimeBest = new Map<string, { e1rm: number; reps: number }>();
  let newBests = 0;
  for (const s of sorted) {
    for (const ex of s.exercises) {
      const best = sessionBest(ex);
      if (!best) continue;
      const prevBest = allTimeBest.get(ex.exerciseId);
      if (!prevBest) allTimeBest.set(ex.exerciseId, best);
      else if (beats(best, prevBest)) { newBests++; allTimeBest.set(ex.exerciseId, best); }
      if (s.completedAt < start) before.set(ex.exerciseId, best);
      else if (s.completedAt <= end) {
        const cur = thisWeek.get(ex.exerciseId);
        if (!cur || beats(best, cur)) thisWeek.set(ex.exerciseId, best);
      }
    }
  }
  let up = 0, down = 0, same = 0;
  for (const [id, cur] of thisWeek) {
    const prev = before.get(id);
    if (!prev) continue;
    if (beats(cur, prev)) up++;
    else if (beats(prev, cur)) down++;
    else same++;
  }
  return { up, down, same, compared: up + down + same, trainedThisWeek: thisWeek.size, newBests };
}

/** One sentence for the Progress insight card. */
export function liftTrendSentence(t: ReturnType<typeof liftTrend>): string {
  if (t.trainedThisWeek === 0) return "No lifts logged yet this week. Your trend shows up after your next session.";
  if (t.compared === 0) return "These are your first sessions on this week's lifts. Log them again to see a trend.";
  const lifts = t.compared === 1 ? "lift" : "lifts";
  if (t.up === t.compared) {
    const which = t.compared === 1 ? "the one lift" : `all ${t.compared} lifts`;
    return `Up on ${which} you repeated this week. Keep the same effort next session.`;
  }
  if (t.up === 0 && t.down === 0) return `Holding steady on ${t.compared} ${lifts} this week. Aim for one more rep next time.`;
  const tail = t.down > 0
    ? ` Down on ${t.down}; a single dip is normal, two in a row is worth a look.`
    : " The rest held steady.";
  return `Up on ${t.up} of ${t.compared} ${lifts} this week.${tail}`;
}
