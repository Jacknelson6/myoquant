"use client";

import { useMemo, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Check, ChevronDown, ChevronLeft, ChevronRight, Eye, Play } from "lucide-react";
import { Button, IconButton, Sheet } from "@/components/ui";
import { useAppStore, type Mesocycle, type Workout, type WorkoutExercise, type WeightUnit, type CompletedWorkoutRecord } from "@/lib/store";
import type { UserProfile } from "@/lib/training/types";
import { useNow } from "@/lib/use-now";
import { currentTrainingWeek, workoutsForWeek } from "@/lib/training/weeks";
import { buildSession } from "@/lib/training/engine/session";
import { getExerciseById } from "@/lib/exercises";
import { getRIRForWeek } from "@/lib/rir";
import { cn } from "@/lib/utils";
import { spring } from "@/lib/motion";
import { DEFAULT_WEIGHT_UNIT } from "@/lib/settings-logic";
import { plannedSetText } from "@/components/workout/flow";

type Stamped = Workout & { targetWeek?: number };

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
      className={cn("rounded-md bg-white/[0.05] px-1.5 py-0.5 text-xs tabular-nums", muted ? "text-foreground/70" : "text-foreground")}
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
  return (
    <ul className="divide-y divide-border">
      {day.exercises.map((ex, i) => {
        const info = getExerciseById(ex.exerciseId);
        const sets = done ? ex.sets.filter((s) => s.completed && s.reps > 0) : ex.sets.filter((s) => s.reps > 0);
        const skipped = done && sets.length === 0;
        return (
          <li key={`${ex.exerciseId}-${i}`} className="py-2.5">
            <p className={cn("text-sm font-medium leading-tight", skipped && "text-text-muted line-through")}>{info?.name ?? "Exercise"}</p>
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
  );
}

function musclesOf(exercises: WorkoutExercise[]) {
  return [...new Set(exercises.map((e) => getExerciseById(e.exerciseId)?.primaryMuscle).filter((m): m is NonNullable<typeof m> => !!m))];
}

/** Short effort label for the week, shown as a pill under the title. */
function effortLabel(week: number, total: number) {
  if (week === total) return "Deload · lighter and easier";
  const rir = getRIRForWeek(week, total);
  if (rir === 0) return "Effort · close to failure";
  return `Effort · ~${rir} rep${rir === 1 ? "" : "s"} left in the tank`;
}

/**
 * The whole week at a glance. Opening it never asks for a soreness check-in;
 * that only appears when you press Start.
 */
export function WeekOverview({ initialWeek }: { initialWeek?: number }) {
  const meso = useAppStore((s) => s.mesocycles.find((m) => m.active));
  const unit = useAppStore((s) => s.profile?.weightUnit ?? DEFAULT_WEIGHT_UNIT);
  const profile = useAppStore((s) => s.profile);
  const requestStart = useAppStore((s) => s.requestStart);
  const viewCompletedWorkout = useAppStore((s) => s.viewCompletedWorkout);
  useNow(); // re-render on return to the app so "this week" rolls over
  const thisWeek = meso ? currentTrainingWeek(meso) : 1;
  const [week, setWeek] = useState(() => Math.min(Math.max(initialWeek ?? thisWeek, 1), meso?.durationWeeks ?? 1));
  const [openIds, setOpenIds] = useState<Set<string> | null>(null);

  const days = useMemo(() => {
    if (!meso) return [];
    return workoutsForWeek(meso, week).map((w, i) => resolveDay(meso, w, i + 1, week, unit, profile));
  }, [meso, week, unit, profile]);

  const nextUp = week === thisWeek ? days.find((d) => !d.record) : undefined;
  // Default: the next workout is expanded; everything else is one tap away.
  const isOpen = (id: string) => (openIds ? openIds.has(id) : nextUp?.workout.id === id);
  const toggle = (id: string) =>
    setOpenIds((prev) => {
      const next = new Set(prev ?? (nextUp ? [nextUp.workout.id] : []));
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const goToWeek = (w: number) => {
    setWeek(w);
    setOpenIds(null);
  };

  if (!meso) return null;
  const total = meso.durationWeeks;
  const doneCount = days.filter((d) => d.record).length;

  return (
    <div className="px-4 pb-4 pt-6">
      <div className="mb-1 flex items-center justify-between gap-2">
        <IconButton label="Previous week" onClick={() => goToWeek(Math.max(1, week - 1))} disabled={week <= 1} className="disabled:opacity-30">
          <ChevronLeft size={18} />
        </IconButton>
        <div className="text-center">
          <h1 className="text-xl font-semibold">
            {week === total ? "Deload week" : `Week ${week}`}
            <span className="font-normal text-text-muted"> of {total}</span>
          </h1>
          <p className="text-xs text-text-muted">
            {week === thisWeek ? "This week" : week < thisWeek ? "Past week" : "Coming up"} · {doneCount}/{days.length} done
          </p>
        </div>
        <IconButton label="Next week" onClick={() => goToWeek(Math.min(total, week + 1))} disabled={week >= total} className="disabled:opacity-30">
          <ChevronRight size={18} />
        </IconButton>
      </div>
      <div className="mb-4 mt-2 flex justify-center">
        <span className="rounded-full bg-white/[0.06] px-3 py-1 text-xs text-text-muted">{effortLabel(week, total)}</span>
      </div>
      {week !== thisWeek && (
        <button type="button" onClick={() => goToWeek(thisWeek)} className="mx-auto mb-2 flex min-h-[44px] items-center px-3 text-sm font-semibold text-accent-text">
          Back to this week
        </button>
      )}

      <div className="space-y-2">
        {days.map((day) => {
          const id = day.workout.id;
          const open = isOpen(id);
          const done = !!day.record;
          const isNext = nextUp?.workout.id === id;
          const stamped: Stamped = { ...day.workout, targetWeek: week };
          const muscles = musclesOf(day.exercises);
          return (
            <div key={id} className={cn("card overflow-hidden", isNext && "ring-1 ring-accent-text/40")}>
              <button
                type="button"
                onClick={() => toggle(id)}
                aria-expanded={open}
                className="flex min-h-[56px] w-full items-center gap-3 px-3 py-2.5 text-left"
              >
                <div
                  className={cn(
                    "flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-semibold tabular-nums",
                    done ? "bg-white/[0.06] text-success" : isNext ? "bg-accent text-background" : "bg-white/[0.06] text-text-muted"
                  )}
                >
                  {done ? <Check size={16} /> : `D${day.dayNumber}`}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold">{day.workout.name}</p>
                  <p className="truncate text-xs text-text-muted">
                    {done && day.record
                      ? `Done ${new Date(day.record.completedAt).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })}`
                      : isNext
                        ? "Up next"
                        : `${day.exercises.length} exercise${day.exercises.length === 1 ? "" : "s"}`}
                    {muscles.length > 0 && ` · ${muscles.slice(0, 3).join(", ")}${muscles.length > 3 ? "…" : ""}`}
                  </p>
                </div>
                <ChevronDown size={16} className={cn("shrink-0 text-text-muted transition-transform", open && "rotate-180")} aria-hidden="true" />
              </button>
              <AnimatePresence initial={false}>
                {open && (
                  <motion.div
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: "auto", opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={spring.snappy}
                    className="overflow-hidden"
                  >
                    <div className="border-t border-border px-3 pb-3">
                      <DayExercises day={day} unit={unit} />
                      <div className="pt-1" />
                      {done ? (
                        <Button variant="secondary" block onClick={() => viewCompletedWorkout(stamped, week)}>
                          <Eye size={16} aria-hidden="true" /> Open workout
                        </Button>
                      ) : (
                        <Button variant={isNext ? "primary" : "secondary"} block onClick={() => requestStart(stamped)}>
                          <Play size={16} aria-hidden="true" /> {isNext ? "Start workout" : "Start this workout"}
                        </Button>
                      )}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          );
        })}
      </div>
    </div>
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
