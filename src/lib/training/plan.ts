import { ALL_MUSCLE_GROUPS } from "./types.ts";
import type { Mesocycle, MuscleGroup, MusclePriority, Split, VolumeLandmarks, Workout, WorkoutExercise } from "./types.ts";
import { currentTrainingWeek, lastTrainedWeek } from "./weeks.ts";
import { getExerciseById, getPrimaryExercisesForMuscle, getTopExercisesForMuscle } from "../exercises.ts";
import { calculateVolumeProgression, recalculateRamp } from "../volume-calc.ts";
import type { SplitTemplate } from "../split-templates.ts";

/**
 * Mesocycle planning: split generation, the one mesocycle factory, and block resizing.
 * Pure library code so the builder, wizard, mesocycle page, calendar and MCP domain share one behavior.
 */

// ── Split generation ──────────────────────────────────────────────────────────

export interface GeneratedDay {
  name: string;
  muscles: MuscleGroup[];
  exercises: { exerciseId: string; muscle: MuscleGroup }[];
}

const PUSH_MUSCLES: MuscleGroup[] = ["Chest", "Shoulders", "Triceps"];
const PULL_MUSCLES: MuscleGroup[] = ["Back", "Biceps"];
const LEG_MUSCLES: MuscleGroup[] = ["Quads", "Hamstrings", "Glutes", "Calves"];

/**
 * Myoquant split generator, from RP/Israetel principles of hypertrophy training:
 * - volume is distributed across the week, not crammed into one session
 * - emphasized muscles get higher frequency (3-4x/week)
 * - weekly frequency by priority: top 3-4x, high 2-3x, normal 1-2x, maintenance 1x
 * - exercises are picked by tier (best first), favoring the lifter's favorites
 * - each session of a muscle uses different exercises for variation
 */
export function targetFrequency(priority: MusclePriority, totalDays: number): number {
  switch (priority) {
    case "top": return Math.min(totalDays, 4);
    case "high": return Math.min(totalDays, 3);
    case "normal": return Math.min(totalDays >= 4 ? 2 : 1, totalDays);
    case "maintenance": return 1;
    case "none": return 0;
  }
}

/** Sets per muscle per session, within the per-session volume limit. */
export function setsPerSession(priority: MusclePriority): number {
  switch (priority) {
    case "top": return 3;
    case "high": return 3;
    case "normal": return 3;
    case "maintenance": return 2;
    case "none": return 0;
  }
}

/** Steps 1-4 of generation: which muscles train on which day, and what each day is called. No exercises yet. */
export function generateDaySplit(priorities: Record<MuscleGroup, MusclePriority>, totalDays: number): GeneratedDay[] {
  // Target weekly frequency for each active muscle
  const muscleFreqs: { muscle: MuscleGroup; freq: number; priority: MusclePriority }[] = [];
  for (const muscle of ALL_MUSCLE_GROUPS) {
    const priority = priorities[muscle];
    if (priority === "none") continue;
    const freq = targetFrequency(priority, totalDays);
    if (freq > 0) muscleFreqs.push({ muscle, freq, priority });
  }

  const days: GeneratedDay[] = [];
  for (let i = 0; i < totalDays; i++) {
    days.push({ name: `Day ${i + 1}`, muscles: [], exercises: [] });
  }

  // Most frequent muscles are placed first
  muscleFreqs.sort((a, b) => b.freq - a.freq);
  const muscleAssignments: Record<string, number[]> = {};
  // Staggered offset per muscle so they do not all land on the same days
  let muscleOffset = 0;

  for (const { muscle, freq } of muscleFreqs) {
    muscleAssignments[muscle] = [];
    const spacing = totalDays / freq;
    for (let s = 0; s < freq; s++) {
      let targetIdx = Math.round(s * spacing + muscleOffset) % totalDays;

      // This day already has this muscle: take the least-loaded alternative
      const assigned = muscleAssignments[muscle];
      if (assigned.includes(targetIdx)) {
        let best = -1;
        let bestLoad = Infinity;
        for (let d = 0; d < totalDays; d++) {
          if (!assigned.includes(d) && days[d].muscles.length < bestLoad) {
            best = d;
            bestLoad = days[d].muscles.length;
          }
        }
        if (best >= 0) targetIdx = best;
        else break;
      }

      // Keep sessions balanced: avoid a day far more loaded than the lightest available one
      const assigned2 = muscleAssignments[muscle];
      const minLoad = Math.min(
        ...Array.from({ length: totalDays }, (_, d) => (assigned2.includes(d) ? Infinity : days[d].muscles.length)),
      );
      if (days[targetIdx].muscles.length > minLoad + 2) {
        for (let d = 0; d < totalDays; d++) {
          if (!assigned2.includes(d) && days[d].muscles.length === minLoad) {
            targetIdx = d;
            break;
          }
        }
      }

      days[targetIdx].muscles.push(muscle);
      muscleAssignments[muscle].push(targetIdx);
    }
    muscleOffset += spacing > 1 ? 1 : 0.5;
  }

  // Name days from their muscle composition
  for (const day of days) {
    const hasPush = day.muscles.some((m) => PUSH_MUSCLES.includes(m));
    const hasPull = day.muscles.some((m) => PULL_MUSCLES.includes(m));
    const hasLegs = day.muscles.some((m) => LEG_MUSCLES.includes(m));

    if (hasPush && hasPull && hasLegs) day.name = "Full Body";
    else if (hasPush && hasPull) day.name = "Upper";
    else if (hasLegs) day.name = hasPush || hasPull ? "Lower + " + (hasPush ? "Push" : "Pull") : "Lower";
    else if (hasPush) day.name = "Push";
    else if (hasPull) day.name = "Pull";
  }

  // Deduplicate names by appending A/B/C, after all names are set
  const nameCounts: Record<string, number> = {};
  for (const day of days) nameCounts[day.name] = (nameCounts[day.name] ?? 0) + 1;
  const nameIdx: Record<string, number> = {};
  for (const day of days) {
    const base = day.name;
    if (nameCounts[base] > 1) {
      const idx = nameIdx[base] ?? 0;
      day.name = `${base} ${String.fromCharCode(65 + idx)}`;
      nameIdx[base] = idx + 1;
    }
  }

  return days;
}

const MUSCLE_ORDER: Record<MuscleGroup, number> = {
  // Large compound movements first: legs (highest systemic fatigue)
  Quads: 1, Hamstrings: 2, Glutes: 3,
  // Then large upper body compounds
  Back: 4, Chest: 5, Shoulders: 6,
  // Small isolation muscles last
  Triceps: 7, Biceps: 8, Calves: 9, Abs: 10,
};

export function generateSplit(
  priorities: Record<MuscleGroup, MusclePriority>,
  totalDays: number,
  favoriteExercises: string[] = [],
): GeneratedDay[] {
  const days = generateDaySplit(priorities, totalDays);

  // Select exercises for each day, varying them across a muscle's sessions
  const usedExercisesPerMuscle: Record<string, string[]> = {};
  const favoriteSet = new Set(favoriteExercises);

  for (const day of days) {
    for (const muscle of day.muscles) {
      // 1 exercise per ~3 sets, so 2-3 sets = 1 exercise, 4-6 = 2 exercises
      const exerciseCount = Math.max(1, Math.ceil(setsPerSession(priorities[muscle]) / 3));
      const allExercises = getTopExercisesForMuscle(muscle, 12);
      const used = usedExercisesPerMuscle[muscle] ?? [];

      // Favorites not yet used, then unused, then best tier
      const sortedPool = [...allExercises].sort((a, b) => {
        const aFav = favoriteSet.has(a.id) ? 0 : 1;
        const bFav = favoriteSet.has(b.id) ? 0 : 1;
        if (aFav !== bFav) return aFav - bFav;
        const aUsed = used.includes(a.id) ? 1 : 0;
        const bUsed = used.includes(b.id) ? 1 : 0;
        if (aUsed !== bUsed) return aUsed - bUsed;
        return a.tier - b.tier;
      });

      for (let i = 0; i < exerciseCount && i < sortedPool.length; i++) {
        const picked = sortedPool[i];
        day.exercises.push({ exerciseId: picked.id, muscle });
        if (!usedExercisesPerMuscle[muscle]) usedExercisesPerMuscle[muscle] = [];
        usedExercisesPerMuscle[muscle].push(picked.id);
      }
    }
  }

  // Sort exercises within each day: high-fatigue compounds first, isolations last
  for (const day of days) {
    day.exercises.sort((a, b) => {
      const aOrder = MUSCLE_ORDER[a.muscle] ?? 99;
      const bOrder = MUSCLE_ORDER[b.muscle] ?? 99;
      if (aOrder !== bOrder) return aOrder - bOrder;
      const aEx = getPrimaryExercisesForMuscle(a.muscle).find((e) => e.id === a.exerciseId);
      const bEx = getPrimaryExercisesForMuscle(b.muscle).find((e) => e.id === b.exerciseId);
      return (aEx?.tier ?? 3) - (bEx?.tier ?? 3);
    });

    const seen = new Set<MuscleGroup>();
    const orderedMuscles: MuscleGroup[] = [];
    for (const ex of day.exercises) {
      if (!seen.has(ex.muscle)) {
        seen.add(ex.muscle);
        orderedMuscles.push(ex.muscle);
      }
    }
    day.muscles = orderedMuscles;
  }

  return days;
}

// ── Workouts ──────────────────────────────────────────────────────────────────

/** A new plan exercise: 3 sets at the middle of the exercise's recommended rep range. */
export function plannedExercise(exerciseId: string): WorkoutExercise {
  // getExerciseById also resolves custom exercises registered from the store
  const data = getExerciseById(exerciseId);
  const repRange = data?.recommendedRepRange ?? { min: 8, max: 12 };
  return {
    exerciseId,
    sets: [],
    targetSets: 3,
    targetReps: Math.round((repRange.min + repRange.max) / 2),
    targetRIR: data?.recommendedRIR ?? 2,
  };
}

const newWorkoutId = () => `workout-${crypto.randomUUID()}`;

/** Spread-out default Training days for a week of N workouts, 0 = Monday: rest falls between, not all at the end. */
export const DEFAULT_WEEKDAYS: Record<number, number[]> = {
  1: [0], 2: [0, 3], 3: [0, 2, 4], 4: [0, 1, 3, 4], 5: [0, 1, 2, 3, 4], 6: [0, 1, 2, 3, 4, 5], 7: [0, 1, 2, 3, 4, 5, 6],
};

/** Planned workouts from builder days (or template days): one per day, on the spread-out default Training days. */
export function workoutsFromDays(
  days: { name: string; exercises: { exerciseId: string }[] }[],
  newId: () => string = newWorkoutId,
): Workout[] {
  const weekdays = DEFAULT_WEEKDAYS[days.length];
  return days.map((day, idx) => ({
    id: newId(),
    name: day.name,
    dayOfWeek: weekdays?.[idx] ?? idx,
    exercises: day.exercises.map((ex) => plannedExercise(ex.exerciseId)),
    completed: false,
  }));
}

export const workoutsFromSplitTemplate = (template: SplitTemplate, newId?: () => string): Workout[] =>
  workoutsFromDays(template.days, newId);

// ── The mesocycle factory ─────────────────────────────────────────────────────

export interface NewMesocycleInput {
  id?: string;
  name: string;
  split: Split;
  durationWeeks: number;
  workouts: Workout[];
  volumeProgression: Record<MuscleGroup, number[]>;
  musclePriorities?: Record<MuscleGroup, MusclePriority>;
  /** Defaults to true: a block you build starts as the active one. */
  active?: boolean;
  createdAt?: number;
}

/**
 * The one factory every creator uses: builder, wizard, copy, and MCP create_routine.
 * `startWeek` stays in the data for old rows but is always 0 and nothing reads it.
 */
export function newMesocycle(input: NewMesocycleInput): Mesocycle {
  return {
    id: input.id ?? `meso-${crypto.randomUUID()}`,
    name: input.name,
    split: input.split,
    durationWeeks: input.durationWeeks,
    startWeek: 0,
    workouts: input.workouts,
    volumeProgression: input.volumeProgression,
    createdAt: input.createdAt ?? Date.now(),
    active: input.active ?? true,
    ...(input.musclePriorities ? { musclePriorities: input.musclePriorities } : {}),
    completedWorkouts: [],
    weekWorkouts: {},
  };
}

// Increment a trailing number ("Push Pull Legs 2" -> "...3"), else append " 2".
export function bumpName(name: string): string {
  const m = name.match(/^(.*?)(\d+)\s*$/);
  if (m) return `${m[1]}${parseInt(m[2], 10) + 1}`;
  return `${name} 2`;
}

/**
 * A fresh block from a finished one: new id, cleared logs, no engine state, and progressive overload:
 * the heaviest completed weight per exercise becomes the new starting load.
 */
export function copyMesocycle(source: Mesocycle, input: { id?: string; createdAt?: number; newId?: () => string } = {}): Mesocycle {
  const lastWeight = new Map<string, number>();
  for (const cw of source.completedWorkouts ?? []) {
    for (const ex of cw.exercises) {
      const best = ex.sets.filter((s) => s.completed && s.weight > 0).map((s) => s.weight);
      if (best.length) lastWeight.set(ex.exerciseId, Math.max(lastWeight.get(ex.exerciseId) ?? 0, ...best));
    }
  }

  const workouts = source.workouts.map((w) => ({
    ...w,
    completed: false,
    completedAt: undefined,
    startedAt: undefined,
    feedback: undefined,
    isReview: undefined,
    exercises: w.exercises.map((ex) => ({
      ...ex,
      sets: [],
      feedback: undefined,
      suggestedWeight: lastWeight.get(ex.exerciseId) ?? ex.suggestedWeight,
    })),
  }));

  return newMesocycle({
    id: input.id, createdAt: input.createdAt,
    name: bumpName(source.name),
    split: source.split,
    durationWeeks: source.durationWeeks,
    workouts,
    volumeProgression: source.volumeProgression,
    musclePriorities: source.musclePriorities,
  });
}

// ── Resizing a running block ──────────────────────────────────────────────────

export const MIN_BLOCK_WEEKS = 2;
export const MAX_BLOCK_WEEKS = 9;

/** The fields a resize changes. Pass these to `updateMesocycle`; every one is always present, so stale state is overwritten. */
export type ResizedFields = Pick<Mesocycle,
  "durationWeeks" | "volumeProgression" | "adaptiveSets" | "decidedWeeks" | "recoveryWeeks" | "weekWorkouts">;

/** Why the block cannot be `newWeeks` long, in plain words, or null when it can. */
export function resizeBlocker(meso: Mesocycle, newWeeks: number): string | null {
  if (!Number.isInteger(newWeeks) || newWeeks < MIN_BLOCK_WEEKS) return `A plan needs at least ${MIN_BLOCK_WEEKS} weeks.`;
  if (newWeeks > MAX_BLOCK_WEEKS) return `A plan can be at most ${MAX_BLOCK_WEEKS} weeks.`;
  const records = meso.completedWorkouts ?? [];
  const trained = lastTrainedWeek(meso);
  if (newWeeks > meso.durationWeeks && records.some((r) => r.week === meso.durationWeeks)) {
    return `You've already trained the deload week (week ${meso.durationWeeks}), so the plan can't be made longer.`;
  }
  if (newWeeks < trained) return `You've already trained week ${trained}, so the plan can't be shorter than that.`;
  const current = currentTrainingWeek(meso);
  if (newWeeks < current) return `You're on week ${current}, so the plan can't be shorter than that.`;
  return null;
}

/**
 * Changes the block length and reconciles everything keyed by week. The deload is always the last week.
 * - volume ramp: start, peak and deload values are kept; the ramp is stretched or squeezed between them
 * - adaptiveSets: decided training weeks keep their sets; new training weeks take the planned ramp; the deload week
 *   takes the planned deload
 * - decidedWeeks / recoveryWeeks: dropped from the new deload week on (the deload is never decided)
 * - weekWorkouts: overrides past the end are dropped; growing moves the old deload week's override to the new
 *   deload week, so edits the lifter made to the deload follow it
 * Throws a readable Error when the block has already been trained past the new length.
 */
export function resizeMesocycle(meso: Mesocycle, newWeeks: number, landmarks?: Record<MuscleGroup, VolumeLandmarks>): Mesocycle {
  const blocker = resizeBlocker(meso, newWeeks);
  if (blocker) throw new Error(blocker);
  const oldWeeks = meso.durationWeeks;
  if (newWeeks === oldWeeks) return meso;

  const volumeProgression = {} as Record<MuscleGroup, number[]>;
  for (const muscle of Object.keys(meso.volumeProgression ?? {}) as MuscleGroup[]) {
    const prog = meso.volumeProgression[muscle];
    if (!prog || prog.length === 0) {
      // Missing ramp: regenerate from landmarks and priority
      const lm = landmarks?.[muscle];
      volumeProgression[muscle] = lm
        ? calculateVolumeProgression(lm, newWeeks, meso.musclePriorities?.[muscle] ?? "normal")
        : new Array(newWeeks).fill(0);
    } else if (prog.length === 1) {
      volumeProgression[muscle] = recalculateRamp(prog[0], prog[0], prog[0], newWeeks);
    } else {
      volumeProgression[muscle] = recalculateRamp(prog[0], prog[prog.length - 2], prog[prog.length - 1], newWeeks);
    }
  }

  // Decided training weeks keep their adaptive sets; the rest follow the new ramp.
  const adaptiveSets: NonNullable<Mesocycle["adaptiveSets"]> = {};
  for (const [muscle, row] of Object.entries(meso.adaptiveSets ?? {}) as [MuscleGroup, number[]][]) {
    const planned = volumeProgression[muscle] ?? [];
    adaptiveSets[muscle] = Array.from({ length: newWeeks }, (_, i) => {
      const keep = i < newWeeks - 1 && i < oldWeeks - 1 ? row?.[i] : undefined;
      return keep ?? planned[i] ?? 0;
    });
  }

  const weekWorkouts: Record<string, Workout[]> = {};
  for (const [week, workouts] of Object.entries(meso.weekWorkouts ?? {})) {
    if (Number(week) <= newWeeks) weekWorkouts[week] = workouts;
  }
  if (newWeeks > oldWeeks) {
    const oldDeload = meso.weekWorkouts?.[String(oldWeeks)];
    if (oldDeload) {
      delete weekWorkouts[String(oldWeeks)];
      weekWorkouts[String(newWeeks)] = oldDeload;
    }
  }

  return {
    ...meso,
    durationWeeks: newWeeks,
    volumeProgression,
    adaptiveSets: meso.adaptiveSets ? adaptiveSets : undefined,
    decidedWeeks: (meso.decidedWeeks ?? []).filter((w) => w < newWeeks),
    recoveryWeeks: (meso.recoveryWeeks ?? []).filter((r) => r.week < newWeeks),
    weekWorkouts,
  };
}

/** The `updateMesocycle` patch for a resized block. */
export function resizedFields(meso: Mesocycle): ResizedFields {
  return {
    durationWeeks: meso.durationWeeks,
    volumeProgression: meso.volumeProgression,
    adaptiveSets: meso.adaptiveSets,
    decidedWeeks: meso.decidedWeeks,
    recoveryWeeks: meso.recoveryWeeks,
    weekWorkouts: meso.weekWorkouts,
  };
}
