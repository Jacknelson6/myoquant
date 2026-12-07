import type { Snapshot } from "./types.ts";
import { exerciseCatalog } from "./domain.ts";
import { estimate1RM, isLoggedSet } from "../training/metrics.ts";
import { currentTrainingWeek, isBlockComplete } from "../training/weeks.ts";
import { exerciseHistory, performanceTrend } from "../training/engine/history.ts";
import { proposalsFor } from "../training/engine/volume.ts";
import { explainWeek } from "../training/lifecycle.ts";
import type { Mesocycle } from "../training/types.ts";

/**
 * What the RP engine is doing in a block: each decided week's sets per muscle against the plan (with the
 * reason), the reps left the lifter logged recently, each exercise's performance trend, and open proposals.
 */
export function engineSummary(state: Snapshot, meso: Mesocycle) {
  const catalog = exerciseCatalog(state);
  const lookup = (id: string) => catalog.find(e => e.id === id);
  const currentWeek = currentTrainingWeek(meso);
  const weeks = [...new Set([...(meso.decidedWeeks ?? []), currentWeek])].sort((a, b) => a - b);
  const records = [...(meso.completedWorkouts ?? [])].sort((a, b) => b.completedAt - a.completedAt);
  const exerciseIds = [...new Set(records.flatMap(r => r.exercises.map(e => e.exerciseId)))];
  return {
    mesocycleId: meso.id, currentWeek,
    weekDecisions: weeks.map(week => explainWeek({ meso, week, profile: state.profile, lookup, activeWorkout: state.preferences.activeWorkout, mesocycles: state.mesocycles, restCheckins: state.restCheckins })),
    recentRepsInReserve: records.flatMap(r => r.exercises.filter(e => e.repsInReserve !== undefined)
      .map(e => ({ completedAt: r.completedAt, week: r.week, exerciseId: e.exerciseId, repsInReserve: e.repsInReserve!, targetRIR: e.targetRIR ?? null }))).slice(0, 20),
    performance: exerciseIds.map(exerciseId => {
      const history = exerciseHistory(meso, exerciseId);
      return { exerciseId, name: lookup(exerciseId)?.name ?? exerciseId, sessions: history.length, trend: performanceTrend(history) };
    }),
    proposals: proposalsFor({ meso, week: currentWeek, lookup, profile: state.profile }),
  };
}

/** Prefer mesocycle slot history; include standalone/legacy table history once. */
export function trainingHistory(state: Snapshot) {
  const slots = state.mesocycles.flatMap(m => (m.completedWorkouts ?? []).map(c => ({
    ...c, mesocycleId: m.id, name: m.workouts.find(w => w.id === c.workoutId)?.name ?? c.workoutId,
  })));
  const seen = new Set(slots.map(c => `${c.mesocycleId}:${c.completedAt}`));
  const extra = state.history.filter(h => !seen.has(`${h.mesocycleId}:${h.completedAt}`)).map(h => ({
    workoutId: h.id, week: h.targetWeek ?? null, mesocycleId: h.mesocycleId, name: h.name,
    completedAt: h.completedAt ?? 0, exercises: h.exercises, feedback: h.feedback,
  }));
  // Older installations stored completed sessions only on the template.
  const legacy = state.mesocycles.filter(m => !m.completedWorkouts?.length).flatMap(m => m.workouts
    .filter(w => w.completed && w.completedAt && !extra.some(h => h.mesocycleId === m.id && h.completedAt === w.completedAt))
    .map(w => ({ workoutId: w.id, week: null, mesocycleId: m.id, name: w.name, completedAt: w.completedAt!, exercises: w.exercises, feedback: w.feedback })));
  return [...slots, ...extra, ...legacy].sort((a, b) => b.completedAt - a.completedAt);
}

export function analytics(state: Snapshot, filter: { from?: number; to?: number; mesocycleId?: string; exerciseId?: string } = {}) {
  const sessions = trainingHistory(state).filter(s => (!filter.from || s.completedAt >= filter.from) && (!filter.to || s.completedAt <= filter.to) && (!filter.mesocycleId || s.mesocycleId === filter.mesocycleId) && (!filter.exerciseId || s.exercises.some(e => e.exerciseId === filter.exerciseId)));
  const catalog = exerciseCatalog(state);
  const byMuscle: Record<string, { directSets: number; indirectSets: number; weightedSets: number }> = {};
  const byExercise: Record<string, { exerciseId: string; name: string; sets: number; reps: number; volumeLoad: number; bestEstimated1RM: number; sessions: { completedAt: number; bestEstimated1RM: number; volumeLoad: number }[] }> = {};
  let loggedSets = 0, volumeLoad = 0;
  for (const session of sessions) for (const ex of session.exercises) {
    if (filter.exerciseId && ex.exerciseId !== filter.exerciseId) continue;
    const sets = ex.sets.filter(isLoggedSet);
    if (!sets.length) continue;
    const definition = catalog.find(e => e.id === ex.exerciseId);
    const load = sets.reduce((sum, s) => sum + s.weight * s.reps, 0);
    const best = Math.max(...sets.map(s => estimate1RM(s.weight, s.reps)));
    loggedSets += sets.length; volumeLoad += load;
    const row = byExercise[ex.exerciseId] ??= { exerciseId: ex.exerciseId, name: definition?.name ?? ex.exerciseId, sets: 0, reps: 0, volumeLoad: 0, bestEstimated1RM: 0, sessions: [] };
    row.sets += sets.length; row.reps += sets.reduce((n, s) => n + s.reps, 0); row.volumeLoad += load; row.bestEstimated1RM = Math.max(row.bestEstimated1RM, best);
    row.sessions.push({ completedAt: session.completedAt, bestEstimated1RM: best, volumeLoad: load });
    if (definition) {
      for (const [muscle, credit] of [[definition.primaryMuscle, 1], ...definition.secondaryMuscles.map(m => [m, 0.5])] as [string, number][]) {
        const muscleRow = byMuscle[muscle] ??= { directSets: 0, indirectSets: 0, weightedSets: 0 };
        muscleRow[credit === 1 ? "directSets" : "indirectSets"] += sets.length;
        muscleRow.weightedSets += sets.length * credit;
      }
    }
  }
  const active = state.mesocycles.find(m => m.active);
  const nextWeek = active ? currentTrainingWeek(active) : null;
  return { revision: state.revision, syncedDataOnly: true, weightUnit: state.profile?.weightUnit ?? "kg", range: { from: filter.from ?? null, to: filter.to ?? null },
    sessionCount: sessions.length, loggedSets, volumeLoad, byMuscle,
    byExercise: Object.values(byExercise).map(e => ({ ...e, totalSessions: e.sessions.length, sessionsTruncated: e.sessions.length > 50, sessions: e.sessions.slice(0, 50) })),
    activeMesocycle: active ? { id: active.id, currentWeek: nextWeek, complete: isBlockComplete(active), durationWeeks: active.durationWeeks, deloadWeek: active.durationWeeks } : null,
    recentFeedback: sessions.filter(s => s.feedback).slice(0, 10).map(s => ({ completedAt: s.completedAt, feedback: s.feedback })),
    engine: active ? engineSummary(state, active) : null,
    methodology: "Logged sets require completed=true and reps>0 (weight may be 0 for bodyweight), matching the app. Secondary muscles receive 0.5 set credit. Estimated 1RM averages Epley and Brzycki with reps capped at 15. Legacy records use the profile's current weight unit. engine is the RP engine's own state for the active block: weekDecisions compares each muscle's weekly sets with the plan (decided weeks replay the decision for its reason), recentRepsInReserve is what the lifter logged, performance is each exercise's top-set trend over its last two sessions (up, same, down), and proposals are recovery sessions or an early deload the lifter can accept. Nothing here changes a plan.",
  };
}
