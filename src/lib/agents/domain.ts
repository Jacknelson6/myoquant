import { EXERCISE_DATABASE } from "../exercises.ts";
import { VOLUME_DEFAULTS } from "../volume-defaults.ts";
import { calculateAllVolumeProgressions } from "../volume-calc.ts";
import { ALL_MUSCLE_GROUPS, autoProgressionOn, type Mesocycle, type WorkoutExercise } from "../training/types.ts";
import { completeSession, owningMesocycle, prepareSession, sessionWeek } from "../training/lifecycle.ts";
import { currentTrainingWeek, isBlockComplete, workoutsForWeek } from "../training/weeks.ts";
import { newMesocycle } from "../training/plan.ts";
import { actionScopes, canonicalOperation, operationSchema } from "./schema.ts";
import { AgentError, type Patch, type PreparedChange, type Snapshot } from "./types.ts";

function requireThat(condition: unknown, message: string): asserts condition {
  if (!condition) throw new AgentError("invalid_change", message);
}
/** The editable plan fields of an exercise, as get_routine returns them and edit_week accepts them. */
export const planTarget = (e: WorkoutExercise) => ({ exerciseId: e.exerciseId, targetSets: e.targetSets, targetReps: e.targetReps,
  ...(e.suggestedWeight !== undefined ? { suggestedWeight: e.suggestedWeight } : {}), ...(e.repRange ? { repRange: e.repRange } : {}),
  ...(e.loadStep !== undefined ? { loadStep: e.loadStep } : {}), ...(e.targetRIR !== undefined ? { targetRIR: e.targetRIR } : {}) });
export function exerciseCatalog(state: Snapshot) { return [...EXERCISE_DATABASE, ...state.preferences.customExercises]; }
const canonical = (value: unknown): unknown => Array.isArray(value) ? value.map(canonical)
  : value && typeof value === "object" ? Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => [k, canonical(v)])) : value;
const same = (a: unknown, b: unknown) => JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
export function diffValues(before: unknown, after: unknown, path = ""): PreparedChange["diff"] {
  if (same(before, after)) return [];
  if (before && after && typeof before === "object" && typeof after === "object" && !Array.isArray(before) && !Array.isArray(after)) {
    const a = before as Record<string, unknown>, b = after as Record<string, unknown>;
    return [...new Set([...Object.keys(a), ...Object.keys(b)])].flatMap(k => diffValues(a[k], b[k], path ? `${path}.${k}` : k));
  }
  return [{ path, before: before ?? null, after: after ?? null }];
}
/** allowAboveMrv: the lifter tapped Apply in the app, so an MRV overshoot is a warning, not a block. Agents stay strict. */
export function prepareChange(state: Snapshot, input: unknown, now = Date.now(), newId = () => crypto.randomUUID(), opts: { allowAboveMrv?: boolean } = {}): PreparedChange {
  const op = canonicalOperation(operationSchema.parse(input));
  const next = structuredClone(state);
  const warnings: string[] = [];
  const catalog = exerciseCatalog(state);
  const findExercise = (id: string) => catalog.find(e => e.id === id);
  const requireMeso = (id: string) => {
    const meso = next.mesocycles.find(m => m.id === id);
    requireThat(meso, "Mesocycle not found in your account.");
    return meso;
  };
  const active = () => {
    const workout = next.preferences.activeWorkout;
    requireThat(workout && !workout.isReview && !workout.completed, "No in-progress workout. Start a workout first.");
    return workout;
  };
  const targets = (exercises: Omit<WorkoutExercise, "sets">[]): WorkoutExercise[] => {
    requireThat(new Set(exercises.map(e => e.exerciseId)).size === exercises.length, "An exercise may appear only once per workout.");
    for (const ex of exercises) requireThat(findExercise(ex.exerciseId), `Unknown exercise: ${ex.exerciseId}. Search the exercise catalog first.`);
    return exercises.map(e => ({ ...e, sets: [] }));
  };
  const noActive = () => requireThat(!state.preferences.activeWorkout, "Finish or cancel the in-progress workout before changing a routine.");
  let summary: string = op.action.replaceAll("_", " ");

  switch (op.action) {
    case "create_routine": {
      requireThat(state.profile, "Set up your training profile before creating a routine.");
      requireThat(new Set(op.workouts.map(w => w.dayOfWeek)).size === op.workouts.length, "Use a different training day for each workout.");
      const landmarks = { ...VOLUME_DEFAULTS[state.profile.trainingAge], ...state.profile.volumeLandmarks };
      const priorities = Object.fromEntries(ALL_MUSCLE_GROUPS.map(m => [m, op.musclePriorities?.[m] ?? "normal"])) as NonNullable<Mesocycle["musclePriorities"]>;
      const meso = newMesocycle({ id: `meso-${newId()}`, name: op.name, split: op.split, durationWeeks: op.durationWeeks, active: false, createdAt: now, musclePriorities: priorities,
        workouts: op.workouts.map(w => ({ ...w, id: `workout-${newId()}`, completed: false, exercises: targets(w.exercises) })),
        volumeProgression: calculateAllVolumeProgressions(landmarks, op.durationWeeks, priorities),
      });
      next.mesocycles.push(meso);
      warnings.push("Created inactive. Activate this routine separately when ready to start the block.");
      summary = `Create ${op.name}: ${op.workouts.length} days, ${op.durationWeeks - 1} training weeks and one deload week.`;
      break;
    }
    case "edit_week": {
      const meso = requireMeso(op.mesocycleId);
      noActive();
      requireThat(!isBlockComplete(meso), "This mesocycle is complete. Create a new block instead.");
      requireThat(op.week >= currentTrainingWeek(meso) && op.week <= meso.durationWeeks, "Only the current or a future week in this mesocycle can be edited.");
      const before = workoutsForWeek(meso, op.week);
      requireThat(op.workouts.length === before.length && new Set(op.workouts.map(w => w.id)).size === before.length && op.workouts.every(w => before.some(b => b.id === w.id)), "Keep the same workout IDs and number of training days during a mesocycle.");
      const updated = before.map(old => {
        const replacement = op.workouts.find(w => w.id === old.id)!;
        requireThat(replacement.dayOfWeek === old.dayOfWeek, "Keep scheduled days stable during the block. Start a new routine to change the split.");
        const exercises = targets(replacement.exercises);
        const completed = (meso.completedWorkouts ?? []).some(c => c.week === op.week && c.workoutId === old.id);
        if (completed) {
          requireThat(same(replacement, { id: old.id, name: old.name, dayOfWeek: old.dayOfWeek, exercises: old.exercises.map(planTarget) }), "A completed workout slot cannot be changed. Keep its targets unchanged.");
          return old;
        }
        if (op.week === meso.durationWeeks) {
          requireThat(exercises.reduce((n, e) => n + e.targetSets, 0) <= old.exercises.reduce((n, e) => n + e.targetSets, 0), "The deload week cannot gain sets.");
          for (const e of exercises) {
            const prev = old.exercises.find(b => b.exerciseId === e.exerciseId);
            requireThat(prev && e.targetSets <= prev.targetSets && e.targetReps <= prev.targetReps && (e.suggestedWeight ?? 0) <= (prev.suggestedWeight ?? 0), "Deload edits may reduce existing work, but cannot add exercises, load, reps, or sets.");
            if (e.suggestedWeight === undefined && prev.suggestedWeight !== undefined) e.suggestedWeight = prev.suggestedWeight;
          }
        }
        return { id: old.id, name: replacement.name, dayOfWeek: old.dayOfWeek, completed: false, exercises };
      });
      const volume = Object.fromEntries(ALL_MUSCLE_GROUPS.map(m => [m, 0])) as Record<typeof ALL_MUSCLE_GROUPS[number], number>;
      for (const w of updated) for (const e of w.exercises) {
        const ex = findExercise(e.exerciseId)!;
        volume[ex.primaryMuscle] += e.targetSets;
        for (const m of ex.secondaryMuscles) volume[m] += e.targetSets * 0.5;
      }
      const defaults = VOLUME_DEFAULTS[state.profile?.trainingAge ?? "intermediate"];
      for (const muscle of ALL_MUSCLE_GROUPS) {
        const limit = state.profile?.volumeLandmarks[muscle] ?? defaults[muscle];
        if (volume[muscle] > limit.mrv && opts.allowAboveMrv) warnings.push(`${muscle} is above MRV: ${volume[muscle]} weighted sets (MRV ${limit.mrv}).`);
        else requireThat(volume[muscle] <= limit.mrv, `${muscle}: ${volume[muscle]} weighted sets exceeds your MRV (${limit.mrv}). Reduce volume or review your landmarks separately.`);
        if (volume[muscle] > limit.mav && volume[muscle] <= limit.mrv) warnings.push(`${muscle} is above MAV: ${volume[muscle]} weighted sets.`);
      }
      meso.weekWorkouts = { ...meso.weekWorkouts, [String(op.week)]: updated };
      summary = `Update week ${op.week} of ${meso.name}. Other weeks, volume landmarks, block duration, and completed history stay intact.`;
      warnings.push(autoProgressionOn(state.profile)
        ? "Weekly workout targets become that week's baseline. The app still adapts each session from them using the lifter's check-in. The volume progression chart remains the block's reference ramp."
        : "Weekly workout targets become that week's sets. Automatic progression is off, so sessions repeat the last logged weight and reps.");
      break;
    }
    case "rename_routine": requireMeso(op.mesocycleId).name = op.name; summary = `Rename routine to ${op.name}.`; break;
    case "set_routine_active": {
      noActive(); const meso = requireMeso(op.mesocycleId);
      if (op.active) {
        requireThat(!isBlockComplete(meso), "A completed mesocycle cannot be restarted. Create a new routine.");
        requireThat(!next.mesocycles.some(m => m.active && m.id !== meso.id), "End the active routine before activating another. This preserves the current block.");
      }
      meso.active = op.active; summary = `${op.active ? "Activate" : "End"} ${meso.name}. Completed workouts are retained.`; break;
    }
    case "delete_unused_routine": {
      noActive(); const meso = requireMeso(op.mesocycleId);
      requireThat(!meso.active && !(meso.completedWorkouts?.length) && !meso.workouts.some(w => w.completed) && !state.history.some(h => h.mesocycleId === meso.id), "Only unused, inactive routines can be deleted. End a trained routine to keep its history.");
      next.mesocycles = next.mesocycles.filter(m => m.id !== meso.id); summary = `Delete unused routine ${meso.name}.`; break;
    }
    case "update_settings": {
      requireThat(Object.keys(op.settings).length, "Provide at least one setting.");
      const defaults = { name: "Lifter", trainingAge: "intermediate" as const, goal: "hypertrophy" as const, availableDays: 4, dietPhase: "maintenance" as const, weightUnit: "kg" as const, autoProgression: true, volumeLandmarks: VOLUME_DEFAULTS.intermediate };
      const before = state.profile ?? defaults;
      if (op.settings.weightUnit && op.settings.weightUnit !== before.weightUnit) {
        requireThat(!state.preferences.activeWorkout && !state.history.length && !state.mesocycles.some(m => m.completedWorkouts?.length || [...m.workouts, ...Object.values(m.weekWorkouts ?? {}).flat()].some(w => w.completed || w.exercises.some(e => e.suggestedWeight || e.sets.some(s => s.weight)))), "Units cannot change through an agent after loads are stored. Existing records do not reliably record their original unit.");
      }
      next.profile = { ...before, ...op.settings, volumeLandmarks: { ...before.volumeLandmarks, ...op.settings.volumeLandmarks } };
      summary = `Update settings: ${Object.keys(op.settings).join(", ")}.`; break;
    }
    case "set_favorite": {
      requireThat(findExercise(op.exerciseId), "Exercise not found.");
      next.preferences.favoriteExercises = [...new Set([...next.preferences.favoriteExercises.filter(id => id !== op.exerciseId), ...(op.favorite ? [op.exerciseId] : [])])]; break;
    }
    case "save_custom_exercise": {
      requireThat(!EXERCISE_DATABASE.some(e => e.id === op.exercise.id), "Built-in exercises cannot be overwritten.");
      requireThat(op.exercise.recommendedRepRange.min <= op.exercise.recommendedRepRange.max, "Minimum reps must not exceed maximum reps.");
      requireThat(!op.exercise.secondaryMuscles.includes(op.exercise.primaryMuscle) && new Set(op.exercise.secondaryMuscles).size === op.exercise.secondaryMuscles.length, "Secondary muscles must be unique and exclude the primary muscle.");
      const old = state.preferences.customExercises.find(e => e.id === op.exercise.id);
      if (old) requireThat(old.primaryMuscle === op.exercise.primaryMuscle && same(old.secondaryMuscles, op.exercise.secondaryMuscles), "Muscle assignments on an existing exercise are immutable to preserve analytics. Create a new exercise ID.");
      next.preferences.customExercises = [...next.preferences.customExercises.filter(e => e.id !== op.exercise.id), op.exercise]; break;
    }
    case "remove_custom_exercise": {
      const referenced = state.mesocycles.some(m => [...m.workouts, ...Object.values(m.weekWorkouts ?? {}).flat(), ...(m.completedWorkouts ?? []).map(c => ({ exercises: c.exercises }))].some(w => w.exercises.some(e => e.exerciseId === op.exerciseId))) || state.history.some(w => w.exercises.some(e => e.exerciseId === op.exerciseId)) || state.preferences.activeWorkout?.exercises.some(e => e.exerciseId === op.exerciseId);
      requireThat(!referenced, "This exercise is referenced by training data and cannot be removed.");
      requireThat(state.preferences.customExercises.some(e => e.id === op.exerciseId), "Custom exercise not found.");
      next.preferences.customExercises = next.preferences.customExercises.filter(e => e.id !== op.exerciseId);
      next.preferences.favoriteExercises = next.preferences.favoriteExercises.filter(id => id !== op.exerciseId); break;
    }
    case "save_custom_split":
      requireThat(op.split.dayLabels.length === op.split.daysPerWeek && op.split.muscleGroupsPerDay.length === op.split.daysPerWeek, "Split day labels and muscle groups must match daysPerWeek.");
      next.preferences.customSplits = [...next.preferences.customSplits.filter(s => s.id !== op.split.id), op.split]; break;
    case "remove_custom_split": next.preferences.customSplits = next.preferences.customSplits.filter(s => s.id !== op.splitId); break;
    case "start_workout": {
      noActive(); const meso = requireMeso(op.mesocycleId);
      requireThat(meso.active && !isBlockComplete(meso), "Choose an active, unfinished mesocycle.");
      requireThat(op.week === currentTrainingWeek(meso), "Finish the current training week before starting a later week.");
      requireThat(!(meso.completedWorkouts ?? []).some(c => c.week === op.week && c.workoutId === op.workoutId), "This workout slot is already complete.");
      // Same lifecycle as the app: the week's sets are decided once (on its first start), then the session is built.
      const prepared = prepareSession({ meso, workoutId: op.workoutId, week: op.week, checkIn: op.checkIn, profile: state.profile,
        lookup: (eid: string) => findExercise(eid), weightUnit: state.profile?.weightUnit ?? "kg" });
      if (prepared.meso !== meso) next.mesocycles = next.mesocycles.map(m => m.id === meso.id ? prepared.meso : m);
      next.preferences.activeWorkout = { ...prepared.workout, startedAt: now }; break;
    }
    case "log_set": {
      const workout = active(); const exercise = workout.exercises[op.exerciseIndex]; const set = exercise?.sets[op.setIndex];
      requireThat(set, "Set index does not exist. Edit the active workout to add sets first.");
      Object.assign(set, { weight: op.weight, reps: op.reps, completed: op.completed, feedback: op.feedback, timestamp: now });
      if (op.repsInReserve !== undefined) exercise.repsInReserve = op.repsInReserve;
      break;
    }
    case "edit_active_workout": {
      const workout = active(); const updated = targets(op.exercises);
      const meso = next.mesocycles.find(m => m.id === workout.mesocycleId) ?? next.mesocycles.find(m => m.active && m.workouts.some(w => w.id === workout.id));
      if (meso && (workout.targetWeek ?? currentTrainingWeek(meso)) === meso.durationWeeks) {
        for (const ex of updated) {
          const old = workout.exercises.find(e => e.exerciseId === ex.exerciseId);
          requireThat(old && ex.targetSets <= old.targetSets && ex.targetReps <= old.targetReps && (ex.suggestedWeight ?? 0) <= (old.suggestedWeight ?? 0), "Deload edits may only reduce existing exercise targets.");
        }
      }
      for (const ex of workout.exercises) requireThat(!ex.sets.some(s => s.completed) || updated.some(e => e.exerciseId === ex.exerciseId && e.targetSets >= ex.sets.findLastIndex(s => s.completed) + 1), "Keep all logged sets when editing an active workout.");
      workout.exercises = updated.map(ex => {
        const old = workout.exercises.find(e => e.exerciseId === ex.exerciseId);
        // Engine fields (targets, reasons, reps left, stimulus) stay with an exercise that is kept.
        return { ...old, ...ex, feedback: old?.feedback, sets: Array.from({ length: ex.targetSets }, (_, i) => old?.sets[i] ?? { weight: ex.suggestedWeight ?? 0, reps: ex.targetReps, completed: false }) };
      }); break;
    }
    case "set_workout_feedback": active().feedback = op.feedback; break;
    case "set_exercise_feedback": {
      const ex = active().exercises[op.exerciseIndex]; requireThat(ex, "Exercise index does not exist.");
      requireThat(op.feedback || op.repsInReserve !== undefined || op.stimulus, "Provide at least one of feedback, repsInReserve or stimulus.");
      if (op.feedback) ex.feedback = op.feedback;
      if (op.repsInReserve !== undefined) ex.repsInReserve = op.repsInReserve;
      if (op.stimulus) ex.stimulus = op.stimulus;
      break;
    }
    case "finish_workout": {
      const workout = active();
      const meso = owningMesocycle(next.mesocycles, workout);
      requireThat(meso, "The in-progress workout no longer belongs to an active mesocycle.");
      const week = sessionWeek(meso, workout);
      requireThat(week >= 1 && week <= meso.durationWeeks && !(meso.completedWorkouts ?? []).some(c => c.week === week && c.workoutId === workout.id), "This workout slot is invalid or already completed.");
      requireThat(workout.exercises.some(e => e.sets.some(s => s.completed)), "Log at least one set before completing a workout.");
      // Same lifecycle as the app: one record on the owning block, one history row.
      const done = completeSession({ meso, workout, now });
      next.mesocycles = next.mesocycles.map(m => m.id === meso.id ? done.meso : m);
      next.history.push(done.history);
      next.preferences.activeWorkout = null; summary = `Complete ${workout.name}, week ${week}. Saved history is immutable.`; break;
    }
    case "cancel_workout": active(); next.preferences.activeWorkout = null; warnings.push("This discards the in-progress session. It does not remove completed history."); break;
  }

  const patch: Patch = {}, inverse: Patch = {};
  if (!same(state.profile, next.profile)) { patch.profile = next.profile; inverse.profile = state.profile; }
  if (!same(state.preferences, next.preferences)) { patch.preferences = next.preferences; inverse.preferences = state.preferences; }
  for (const meso of next.mesocycles) {
    const old = state.mesocycles.find(m => m.id === meso.id);
    if (same(old, meso)) continue;
    (patch.mesocycles ??= []).push(meso);
    if (old) (inverse.mesocycles ??= []).push(old); else (inverse.deleteMesocycleIds ??= []).push(meso.id);
  }
  for (const old of state.mesocycles) if (!next.mesocycles.some(m => m.id === old.id)) { (patch.deleteMesocycleIds ??= []).push(old.id); (inverse.mesocycles ??= []).push(old); }
  const history = next.history.filter(w => !state.history.some(h => h.id === w.id));
  if (history.length) patch.history = history;
  requireThat(Object.keys(patch).length, "The requested change is already applied or makes no change.");
  return { action: op.action, scope: actionScopes[op.action], patch, inverse, summary, warnings, diff: diffValues(inverse, patch), undoable: op.action !== "finish_workout" };
}
