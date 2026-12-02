"use client";

import { useMemo, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Check, ChevronDown, ChevronLeft, ChevronRight, Eye, Play } from "lucide-react";
import { Button, IconButton, Sheet } from "@/components/ui";
import { useAppStore, type Mesocycle, type Workout, type WorkoutExercise, type WeightUnit, type CompletedWorkoutRecord } from "@/lib/store";
import type { UserProfile } from "@/lib/training/types";
import { currentTrainingWeek, workoutsForWeek } from "@/lib/training/weeks";
import { buildSession } from "@/lib/training/engine/session";
import { getExerciseById } from "@/lib/exercises";
import { getRIRForWeek } from "@/lib/rir";
import { cn } from "@/lib/utils";
import { spring } from "@/lib/motion";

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

function formatWeight(weight: number, unit: string) {
  return `${weight} ${unit}`;
}

/** "3 sets · 62.5 kg × 9, 8, 7": the planned reps per set, grouped by weight. */
function plannedLine(ex: WorkoutExercise, unit: string): string {
  const sets = ex.sets.filter((s) => s.reps > 0);
  if (sets.length === 0) return `${ex.targetSets} ${ex.targetSets === 1 ? "set" : "sets"} · ${ex.targetReps} reps`;
  const groups: { weight: number; bodyweight: boolean; reps: number[] }[] = [];
  for (const s of sets) {
    const last = groups[groups.length - 1];
    if (last && last.weight === s.weight) last.reps.push(s.reps);
    else groups.push({ weight: s.weight, bodyweight: !!s.bodyweight || s.weight === 0, reps: [s.reps] });
  }
  const parts = groups.map((g) => `${g.bodyweight && g.weight === 0 ? "bodyweight" : formatWeight(g.weight, unit)} × ${g.reps.join(", ")}`);
  return `${sets.length} ${sets.length === 1 ? "set" : "sets"} · ${parts.join(" · ")}`;
}

/** Exercise list for one day: logged sets when done, sets × reps (and starting weight) when planned. */
export function DayExercises({ day, unit }: { day: DayInfo; unit: string }) {
  const done = !!day.record;
  return (
    <ul className="divide-y divide-border">
      {day.exercises.map((ex, i) => {
        const info = getExerciseById(ex.exerciseId);
        const logged = ex.sets.filter((s) => s.completed && s.reps > 0);
        const skipped = done && logged.length === 0;
        return (
          <li key={`${ex.exerciseId}-${i}`} className="py-2.5">
            <div className="flex items-start gap-2">
              <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-text-muted" aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline justify-between gap-2">
                  <p className={cn("text-sm font-semibold leading-tight", skipped && "text-text-muted line-through")}>{info?.name ?? "Exercise"}</p>
                </div>
                {done ? (
                  skipped ? (
                    <p className="mt-0.5 text-xs text-text-muted">Skipped</p>
                  ) : (
                    <div className="mt-1 flex flex-wrap gap-1">
                      {logged.map((s, si) => (
                        <span key={si} className="rounded-md bg-white/[0.05] px-1.5 py-0.5 text-xs tabular-nums">
                          {formatWeight(s.weight, unit)} × {s.reps}
                        </span>
                      ))}
                    </div>
                  )
                ) : (
                  <>
                    <p className="mt-0.5 text-xs tabular-nums text-foreground/80">{plannedLine(ex, unit)}</p>
                    {ex.targetReason && <p className="mt-0.5 text-xs text-text-muted">{ex.targetReason}</p>}
                  </>
                )}
              </div>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function musclesOf(exercises: WorkoutExercise[]) {
  return [...new Set(exercises.map((e) => getExerciseById(e.exerciseId)?.primaryMuscle).filter((m): m is NonNullable<typeof m> => !!m))];
}

function effortLine(week: number, total: number) {
  if (week === total) return "Deload week: lighter and easier so you recover.";
  const rir = getRIRForWeek(week, total);
  if (rir === 0) return "Effort: push every set close to failure (0 reps left in the tank).";
  return `Effort: stop each set with about ${rir} rep${rir === 1 ? "" : "s"} left in the tank.`;
}

/**
 * The whole week at a glance. Opening it never asks for a soreness check-in;
 * that only appears when you press Start.
 */
export function WeekOverview({ initialWeek }: { initialWeek?: number }) {
  const meso = useAppStore((s) => s.mesocycles.find((m) => m.active));
  const unit = useAppStore((s) => s.profile?.weightUnit ?? "kg");
  const profile = useAppStore((s) => s.profile);
  const requestStart = useAppStore((s) => s.requestStart);
  const viewCompletedWorkout = useAppStore((s) => s.viewCompletedWorkout);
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
    <div className="px-4 pb-[calc(6rem+env(safe-area-inset-bottom,0px))] pt-[max(env(safe-area-inset-top),24px)] desktop:pb-8">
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
      <p className="mb-4 text-center text-xs text-text-muted">{effortLine(week, total)}</p>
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
                      {!done && (
                        <p className="pb-3 text-xs text-text-muted">
                          Sets and weights may shift a little after your quick check-in when you start.
                        </p>
                      )}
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
  const unit = useAppStore((s) => s.profile?.weightUnit ?? "kg");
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
