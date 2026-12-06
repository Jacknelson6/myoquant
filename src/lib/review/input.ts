import { scrubRecoveryData } from "../wearables/privacy.ts";
import type { Exercise, Mesocycle, MuscleAction, MuscleGroup, Soreness, UserProfile, VolumeLandmarks, WorkoutExercise } from "../training/types.ts";
import { getRIRForWeek } from "../rir.ts";
import { plannedSetsFor } from "../training/engine/volume.ts";
import { workoutsForWeek } from "../training/weeks.ts";
import { explainWeek } from "../training/lifecycle.ts";
import { exerciseHistory, performanceTrend } from "../training/engine/history.ts";
import { PROFILE_NOTES_MAX } from "../training/notes.ts";
import { GOAL_LABELS, goalsOf } from "../training/goals.ts";
import type { ReviewInput } from "./types.ts";

type Decision = NonNullable<ReviewInput["muscles"][number]["decision"]>;
const ACTION_FOR: Record<Decision["action"], MuscleAction> = { add: "progress", hold: "hold", reduce: "back_off", recovery: "back_off" };

/** The week's set decision for one muscle, read from the sets the RP engine saved for that week. */
function weekDecision(meso: Mesocycle, muscle: MuscleGroup, week: number): Decision | null {
  const adapted = meso.adaptiveSets?.[muscle]?.[week - 1];
  const base = meso.volumeProgression?.[muscle]?.[week - 1];
  if (adapted === undefined || base === undefined) return null;
  const weeklySets = plannedSetsFor(meso, muscle, week);
  const setDelta = weeklySets - base;
  const recovery = (meso.recoveryWeeks ?? []).some(r => r.muscle === muscle && r.week === week);
  const action: Decision["action"] = recovery ? "recovery" : setDelta > 0 ? "add" : setDelta < 0 ? "reduce" : "hold";
  const reason = action === "recovery" ? `${muscle} had a lighter session this week.`
    : action === "add" ? `${muscle} got ${setDelta} more ${setDelta === 1 ? "set" : "sets"} this week.`
    : action === "reduce" ? `${muscle} got ${-setDelta} fewer ${setDelta === -1 ? "set" : "sets"} this week.`
    : `${muscle} stayed at the planned sets.`;
  return { action, setDelta, weeklySets, reason };
}

function targetVsActual(e: WorkoutExercise | undefined): NonNullable<ReviewInput["exercises"][number]["targetVsActual"]> | null {
  const planned = e?.sets.filter(s => s.target) ?? [];
  if (!e || planned.length === 0) return null;
  const done = planned.filter(s => s.completed);
  return { setsPlanned: planned.length, setsDone: done.length,
    repsPlanned: planned.reduce((n, s) => n + s.target!.reps, 0), repsDone: done.reduce((n, s) => n + s.reps, 0) };
}

export function buildReviewInput(meso: Mesocycle, week: number, lookup: (id: string) => Exercise | undefined,
  landmarks: Record<MuscleGroup, VolumeLandmarks> | null, profile?: UserProfile | null, mesocycles?: Mesocycle[]): ReviewInput {
  const records = (meso.completedWorkouts ?? []).filter(r => r.week === week);
  const muscles = new Map<MuscleGroup, ReviewInput["muscles"][number]>();
  const entry = (m: MuscleGroup) => muscles.get(m) ?? muscles.set(m, { muscle: m, setsDone: 0,
    rampTarget: meso.volumeProgression?.[m]?.[week - 1] ?? null, landmarks: landmarks?.[m] ?? null, checkIns: [], actions: [] }).get(m)!;
  for (const r of records) {
    for (const e of r.exercises) {
      const m = lookup(e.exerciseId)?.primaryMuscle;
      if (!m) continue;
      const row = entry(m);
      row.setsDone += e.sets.filter(s => s.completed).length;
      if (e.stimulus) row.stimulus = { challenge: e.stimulus.challenge, pump: e.stimulus.pump };
    }
    for (const f of r.noteFlags ?? []) if (f.kind === "pain") entry(f.muscle).painFlagged = true;
    for (const [m, s] of Object.entries(r.checkIn ?? {})) entry(m as MuscleGroup).checkIns.push(s as Soreness);
  }
  // Set decisions come from the saved weekly sets, so muscles with a decision but no logged sets still show up.
  // When the profile is known, the engine's own plain-English reason replaces the generic one.
  const explained = profile ? explainWeek({ meso, week, profile, lookup, mesocycles }).muscles : [];
  for (const m of Object.keys(meso.volumeProgression ?? {}) as MuscleGroup[]) {
    const decision = weekDecision(meso, m, week);
    if (!decision || (decision.action === "hold" && !muscles.has(m))) continue;
    const why = explained.find(x => x.muscle === m);
    if (why?.action && why.sets === decision.weeklySets) decision.reason = why.reason;
    const row = entry(m);
    row.decision = decision;
    row.actions.push(ACTION_FOR[decision.action]);
  }
  const ids = [...new Set(records.flatMap(r => r.exercises.map(e => e.exerciseId)))];
  const weekNotes = [...records].sort((a, b) => a.completedAt - b.completedAt).flatMap(r => {
    const text = r.feedback?.notes?.trim();
    return text ? [{ workout: meso.workouts.find(w => w.id === r.workoutId)?.name ?? "Workout", notes: text.slice(0, 500) }] : [];
  });
  // The weekly review is an AI call: wearable data and its Coach line never go in (spec #52).
  return scrubRecoveryData({
    mesocycleId: meso.id, week, durationWeeks: meso.durationWeeks, weekRIR: getRIRForWeek(week, meso.durationWeeks),
    muscles: [...muscles.values()],
    exercises: ids.map(id => {
      const last = records.flatMap(r => r.exercises).filter(e => e.exerciseId === id).at(-1);
      return { exerciseId: id, name: lookup(id)?.name ?? id, muscle: lookup(id)?.primaryMuscle ?? null,
        trend: performanceTrend(exerciseHistory(meso, id)), jointFeel: last?.feedback?.jointFeel ?? null, swapSuggested: !!last?.swapSuggested,
        reason: last?.targetReason ?? null, repsInReserve: last?.repsInReserve ?? null, targetVsActual: targetVsActual(last) };
    }),
    // Planned baselines (override or template). The engine adapts these daily; the prompt says so.
    nextWeekWorkouts: workoutsForWeek(meso, week + 1).map(w => ({ workoutId: w.id, name: w.name,
      exercises: w.exercises.map(e => ({ exerciseId: e.exerciseId, targetSets: e.targetSets })) })),
    ...(profile ? { goals: goalsOf(profile).map((g) => GOAL_LABELS[g]) } : {}),
    ...(profile?.notes?.trim() ? { lifterNotes: profile.notes.trim().slice(0, PROFILE_NOTES_MAX) } : {}),
    ...(weekNotes.length ? { workoutNotes: weekNotes } : {}),
  });
}
