"use client";

import { useMemo, useState } from "react";
import { Button, Sheet } from "@/components/ui";
import { useAppStore, type Mesocycle, type Workout, type WorkoutExercise, type WeightUnit, type CompletedWorkoutRecord } from "@/lib/store";
import type { UserProfile } from "@/lib/training/types";
import { buildSession } from "@/lib/training/engine/session";
import { getExerciseById } from "@/lib/exercises";
import { cn } from "@/lib/utils";
import { DEFAULT_WEIGHT_UNIT } from "@/lib/settings-logic";
import { plannedSetText } from "@/components/workout/flow";
import { ExerciseDetailSheet, ExerciseInfoButton } from "@/components/exercises/exercise-detail";
import type { Exercise } from "@/lib/training/types";

export interface DayInfo {
  workout: Workout;
  dayNumber: number;
  week: number;
  record?: CompletedWorkoutRecord;
  /** Completed sets (done) or the prescription the session will start with (planned). */
  exercises: WorkoutExercise[];
}

/** Resolves one day of a week: the saved record when done, otherwise the prescription Start would build. */
export function resolveDay(
  meso: Mesocycle, workout: Workout, dayNumber: number, week: number, weightUnit: WeightUnit,
  profile?: Pick<UserProfile, "trainingAge" | "dietPhase"> | null,
): DayInfo {
  const record = (meso.completedWorkouts ?? []).find((cw) => cw.workoutId === workout.id && cw.week === week);
  if (record) return { workout, dayNumber, week, record, exercises: record.exercises };
  let exercises = workout.exercises;
  try {
    exercises = buildSession({ meso, workoutId: workout.id, week, lookup: getExerciseById, weightUnit, profile: profile ?? undefined }).exercises;
  } catch {
    // Fall back to the stored template when the engine cannot build this day.
  }
  return { workout, dayNumber, week, exercises };
}

/** One set as a chip: "135 × 11", "BW × 12" for bodyweight, or "7 reps" when no weight is known yet. */
function SetChip({ weight, reps, bodyweight, count, unit, muted }: { weight: number; reps: number; bodyweight?: boolean; count: number; unit: string; muted?: boolean }) {
  const bw = !!bodyweight && weight === 0;
  return (
    <span
      className={cn("rounded-full bg-white/[0.05] px-1.5 py-0.5 text-xs tabular-nums", muted ? "text-foreground/70" : "text-foreground")}
      aria-label={`${count > 1 ? `${count} sets of ` : ""}${bw ? "bodyweight for " : weight > 0 ? `${weight} ${unit} for ` : ""}${reps} reps`}
    >
      {plannedSetText(weight, reps, bodyweight)}
      {count > 1 && <span className="text-text-muted"> · {count} sets</span>}
    </span>
  );
}

/** Runs of identical sets collapse into one chip, so five 62.5 × 9 sets read as one. */
function groupSets(sets: { weight: number; reps: number; bodyweight?: boolean }[]) {
  const groups: { weight: number; reps: number; bodyweight?: boolean; count: number }[] = [];
  for (const s of sets) {
    const last = groups[groups.length - 1];
    if (last && last.weight === s.weight && last.reps === s.reps && !!last.bodyweight === !!s.bodyweight) last.count++;
    else groups.push({ weight: s.weight, reps: s.reps, bodyweight: s.bodyweight, count: 1 });
  }
  return groups;
}

/**
 * Exercise list for one day: the name and one chip per set. Logged sets when done,
 * the sets the session will start with when planned. Coach notes live in the workout itself.
 */
export function DayExercises({ day, unit }: { day: DayInfo; unit: string }) {
  const done = !!day.record;
  const [detail, setDetail] = useState<Exercise | null>(null);
  return (
    <>
    <ul className="divide-y divide-border">
      {day.exercises.map((ex, i) => {
        const info = getExerciseById(ex.exerciseId);
        const sets = done ? ex.sets.filter((s) => s.completed && s.reps > 0) : ex.sets.filter((s) => s.reps > 0);
        const skipped = done && sets.length === 0;
        return (
          <li key={`${ex.exerciseId}-${i}`} className="py-1.5">
            <div className="flex items-center gap-2">
              <p className={cn("min-w-0 flex-1 text-sm font-medium leading-tight", skipped && "text-text-muted line-through")}>{info?.name ?? "Exercise"}</p>
              {info && <ExerciseInfoButton name={info.name} onOpen={() => setDetail(info)} className="-my-1.5 -mr-2" />}
            </div>
            {skipped ? (
              <p className="mt-1 text-xs text-text-muted">Skipped</p>
            ) : sets.length > 0 ? (
              <div className="mt-1.5 flex flex-wrap gap-1">
                {groupSets(sets).map((g, gi) => (
                  <SetChip key={gi} weight={g.weight} reps={g.reps} bodyweight={g.bodyweight} count={g.count} unit={unit} muted={!done} />
                ))}
              </div>
            ) : (
              <p className="mt-1 text-xs tabular-nums text-text-muted">{ex.targetSets} × {ex.targetReps}</p>
            )}
          </li>
        );
      })}
    </ul>
    <ExerciseDetailSheet exercise={detail} onClose={() => setDetail(null)} />
    </>
  );
}

/**
 * Read-only look at any day while a workout is in progress. Your current
 * workout and its logged sets stay exactly as they are underneath.
 */
export function DayPreviewSheet({
  meso,
  workout,
  dayNumber,
  week,
  onClose,
  onSwitch,
}: {
  meso: Mesocycle;
  workout: Workout;
  dayNumber: number;
  week: number;
  onClose: () => void;
  /** Offered for days not yet done; the caller confirms before discarding progress. */
  onSwitch?: () => void;
}) {
  const unit = useAppStore((s) => s.profile?.weightUnit ?? DEFAULT_WEIGHT_UNIT);
  const profile = useAppStore((s) => s.profile);
  const day = useMemo(() => resolveDay(meso, workout, dayNumber, week, unit, profile), [meso, workout, dayNumber, week, unit, profile]);
  const done = !!day.record;
  return (
    <Sheet
      open
      onClose={onClose}
      title={workout.name}
      description={`Week ${week} · Day ${dayNumber} · ${
        done && day.record
          ? `logged ${new Date(day.record.completedAt).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })}`
          : "planned"
      }`}
      footer={
        <div className="space-y-2">
          <p className="text-center text-xs text-text-muted">Just looking. Your current workout and logged sets are kept.</p>
          <Button block onClick={onClose}>
            Back to my workout
          </Button>
          {!done && onSwitch && (
            <Button variant="ghost" block onClick={onSwitch}>
              Switch to this workout instead
            </Button>
          )}
        </div>
      }
    >
      <DayExercises day={day} unit={unit} />
    </Sheet>
  );
}
