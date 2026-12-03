// Pure rules for the live workout screen (no React, no store), so they can be tested on their own.
// The screen calls these after a set is logged and applies the patches they return.
import type { Exercise, ExerciseFeedback, MuscleGroup, SetTarget, WeightUnit, WorkoutExercise, WorkoutFeedback, WorkoutSet } from "../../lib/training/types.ts";
import { dropOffTargets, nudgeNextSet, repsAtWeight, retargetRemaining, type RepRange } from "../../lib/training/engine/progression.ts";

export type SetField = "w" | "r";

/** True when the lifter typed into that field (typed values are never overwritten by the coach). */
export type IsTyped = (setIdx: number, field: SetField) => boolean;

export interface SetPatch { setIdx: number; patch: Partial<WorkoutSet> }

export interface AfterLogged {
  patches: SetPatch[];
  /** Set to flag with "That looked easy" and the weight to suggest. */
  nudge?: { setIdx: number; weight: number };
}

const blank = (s: WorkoutSet) => s.weight <= 0 && !s.bodyweight;

/** The index of the next set still to do after `setIdx`, if any. */
export const nextUnlogged = (sets: WorkoutSet[], setIdx: number) =>
  sets.findIndex((s, i) => i > setIdx && !s.completed);

/**
 * What changes once `setIdx` has been logged (`sets` already shows it as completed).
 * - First exposure, set 1 logged: later sets take set 1's weight, with the normal rep drop-off.
 * - Otherwise: the sets still to do are re-projected from what was just lifted (same drop-off, lighter set if a
 *   set would fall below the range), and if the set looked clearly easy the next set offers a heavier weight.
 * - Automatic progression off: only blank later sets take the weight just lifted; targets and reps stay.
 * Fields the lifter typed are never touched. Logged sets are never touched.
 */
export function afterSetLogged(input: {
  exercise: Pick<WorkoutExercise, "sets" | "firstExposure" | "targetReps" | "targetRIR">;
  setIdx: number;
  range: RepRange;
  step: number;
  /** Reps left the week asks for, used when the lifter has not said how many they had left. */
  weekRIR?: number;
  /** False when the lifter turned automatic progression off: no re-projection, no heavier nudge. */
  autoProgression?: boolean;
  isTyped: IsTyped;
}): AfterLogged {
  const { exercise, setIdx, range, step, isTyped } = input;
  const sets = exercise.sets;
  const logged = sets[setIdx];
  if (!logged || logged.reps <= 0) return { patches: [] };
  const patches: SetPatch[] = [];

  if (input.autoProgression === false) {
    // Fixed numbers: the only help is carrying the weight just lifted into later sets that have none yet.
    sets.forEach((s, i) => {
      if (i <= setIdx || s.completed || !blank(s) || isTyped(i, "w") || logged.weight <= 0) return;
      patches.push({ setIdx: i, patch: { weight: logged.weight, bodyweight: logged.bodyweight } });
    });
    return { patches };
  }

  if (exercise.firstExposure && setIdx === 0) {
    const drops = dropOffTargets({ weight: logged.weight, reps: logged.reps }, sets.length, range, step);
    sets.forEach((s, i) => {
      if (i === 0 || s.completed) return;
      const patch: Partial<WorkoutSet> = { target: drops[i] };
      if (!isTyped(i, "w") && (blank(s) || s.weight !== logged.weight)) {
        patch.weight = logged.weight;
        patch.bodyweight = logged.bodyweight;
      }
      if (!isTyped(i, "r")) patch.reps = drops[i].reps;
      patches.push({ setIdx: i, patch });
    });
    return { patches };
  }

  // Re-project the sets still to do from the set just lifted. Only coach-owned values change.
  const remaining = sets.map((s, i) => ({ s, i })).filter(({ s, i }) => i > setIdx && !s.completed);
  const projected = retargetRemaining({
    logged: { weight: logged.weight, reps: logged.reps },
    loggedIdx: setIdx,
    remaining: remaining.map(({ s, i }) => ({ idx: i, weight: s.weight, weightFixed: isTyped(i, "w") })),
    range,
    step,
  });
  const planned = new Map<number, SetTarget>();
  for (const { idx, target } of projected) {
    const s = sets[idx];
    const patch: Partial<WorkoutSet> = { target };
    if (!isTyped(idx, "w") && target.weight !== s.weight) patch.weight = target.weight;
    if (!isTyped(idx, "r")) patch.reps = target.reps;
    planned.set(idx, target);
    patches.push({ setIdx: idx, patch });
  }

  const nextIdx = nextUnlogged(sets, setIdx);
  if (nextIdx < 0 || step <= 0 || logged.weight <= 0) return { patches };
  const next = sets[nextIdx];
  if (isTyped(nextIdx, "w")) return { patches };

  const target: SetTarget = logged.target ?? { weight: logged.weight, reps: exercise.targetReps };
  if (target.weight <= 0) return { patches };
  const nextTarget: SetTarget = planned.get(nextIdx) ?? next.target ?? { weight: next.weight, reps: next.reps };
  if (nextTarget.weight <= 0) return { patches };
  const suggestion = nudgeNextSet(target, { weight: logged.weight, reps: logged.reps }, undefined, step, {
    targetRIR: exercise.targetRIR ?? input.weekRIR,
    next: nextTarget,
  });
  if (!suggestion || suggestion.weight <= nextTarget.weight) return { patches };
  // Heavier next set: its reps target follows the new weight.
  const reps = Math.max(range.min, Math.min(range.max, repsAtWeight(nextTarget.weight, nextTarget.reps, suggestion.weight)));
  const nudged: Partial<WorkoutSet> = { weight: suggestion.weight, bodyweight: false, target: { weight: suggestion.weight, reps } };
  if (!isTyped(nextIdx, "r")) nudged.reps = reps;
  const i = patches.findIndex((p) => p.setIdx === nextIdx);
  if (i >= 0) patches[i] = { setIdx: nextIdx, patch: { ...patches[i].patch, ...nudged } };
  else patches.push({ setIdx: nextIdx, patch: nudged });
  return { patches, nudge: { setIdx: nextIdx, weight: suggestion.weight } };
}

export const skipped = (ex: Pick<WorkoutExercise, "sets">) => ex.sets.length > 0 && ex.sets.every((s) => s.completed && s.weight === 0 && s.reps === 0);
const finished = (ex: Pick<WorkoutExercise, "sets">) => ex.sets.length > 0 && ex.sets.every((s) => s.completed);

/**
 * Week 1 stimulus check: for each primary muscle, the card of its LAST (non-skipped) exercise in the session,
 * once every exercise for that muscle is done. Returns exercise index -> muscle.
 */
export function stimulusHosts(
  exercises: WorkoutExercise[],
  lookup: (id: string) => Pick<Exercise, "primaryMuscle"> | undefined,
): Map<number, MuscleGroup> {
  const byMuscle = new Map<MuscleGroup, number[]>();
  exercises.forEach((ex, i) => {
    const m = lookup(ex.exerciseId)?.primaryMuscle;
    if (m) byMuscle.set(m, [...(byMuscle.get(m) ?? []), i]);
  });
  const out = new Map<number, MuscleGroup>();
  for (const [muscle, idxs] of byMuscle) {
    if (!idxs.every((i) => finished(exercises[i]))) continue;
    const real = idxs.filter((i) => !skipped(exercises[i]));
    if (real.length > 0) out.set(real[real.length - 1], muscle);
  }
  return out;
}

export const CHALLENGE_OPTIONS = [
  { value: 0, label: "Barely" },
  { value: 1, label: "Some" },
  { value: 2, label: "Solid" },
  { value: 3, label: "Max" },
] as const;

export const PUMP_CHECK_OPTIONS = [
  { value: 0, label: "None" },
  { value: 1, label: "Mild" },
  { value: 2, label: "Good" },
  { value: 3, label: "Big" },
] as const;

/** Chips for "reps left on the last set": 0 to 3, then 4 or more. */
export const REPS_LEFT_OPTIONS = [0, 1, 2, 3, 4].map((v) => ({ value: v, label: v === 4 ? "4+" : String(v) }));

// Joint pain is asked once, on one scale. The per-exercise answer maps onto the
// session-level field so the summary and the engine still get both.
export const JOINT_OPTIONS: { value: ExerciseFeedback["jointFeel"]; label: string }[] = [
  { value: "good", label: "None" },
  { value: "mild", label: "Mild" },
  { value: "pain", label: "Pain" },
];
export const JOINT_TO_SESSION: Record<ExerciseFeedback["jointFeel"], WorkoutFeedback["jointIssues"]> = {
  good: "none",
  mild: "mild",
  pain: "severe",
};
const JOINT_RANK: Record<ExerciseFeedback["jointFeel"], number> = { good: 0, mild: 1, pain: 2 };

/** The session's joint answer, taken from the worst exercise answer so it is only asked once. Null when none were answered. */
export function sessionJoint(exercises: Pick<WorkoutExercise, "feedback">[]): WorkoutFeedback["jointIssues"] | null {
  const answered = exercises.map((e) => e.feedback?.jointFeel).filter((j): j is ExerciseFeedback["jointFeel"] => !!j);
  if (answered.length === 0) return null;
  return JOINT_TO_SESSION[answered.reduce((worst, j) => (JOINT_RANK[j] > JOINT_RANK[worst] ? j : worst), answered[0])];
}

/** ", 60 kg × 8" style tail for a set, empty when there is nothing to say. */
export function formatTarget(set: WorkoutSet | undefined, unit: string): string {
  if (!set) return "";
  const w = set.weight > 0 ? `${set.weight} ${unit}` : set.bodyweight ? "bodyweight" : "";
  if (w && set.reps > 0) return `, ${w} × ${set.reps}`;
  if (w) return `, ${w}`;
  if (set.reps > 0) return `, ${set.reps} reps`;
  return "";
}

/**
 * The rest timer's "Next:" line: the next set to do, same exercise first, then the following exercises
 * (wrapping round). Undefined when every set is done.
 */
export function nextSetLabel(
  exercises: Pick<WorkoutExercise, "exerciseId" | "sets">[],
  fromIdx: number,
  unit: WeightUnit,
  nameOf: (exerciseId: string) => string | undefined,
): string | undefined {
  const idxs = exercises.map((_, i) => i);
  for (const i of [...idxs.slice(fromIdx), ...idxs.slice(0, fromIdx)]) {
    const ex = exercises[i];
    const setIdx = ex?.sets.findIndex((s) => !s.completed) ?? -1;
    if (!ex || setIdx < 0) continue;
    const name = i === fromIdx ? "" : `${nameOf(ex.exerciseId) ?? "Next exercise"}, `;
    return `Next: ${name}set ${setIdx + 1} of ${ex.sets.length}${formatTarget(ex.sets[setIdx], unit)}`;
  }
  return undefined;
}

/** The effort chip text for a week's reps-left target. */
export const effortLabel = (rir: number | undefined) =>
  rir == null ? null : rir === 0 ? "Go until you can't do another" : `Stop with about ${rir} rep${rir === 1 ? "" : "s"} left`;
