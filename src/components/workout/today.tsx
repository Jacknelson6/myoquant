"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { motion, useReducedMotion } from "framer-motion";
import { ChevronRight, Play } from "lucide-react";
import { useAppStore, type Mesocycle, type Workout } from "@/lib/store";
import { isSlotClosed, workoutsForWeek } from "@/lib/training/weeks";
import { plural, startTarget } from "@/lib/home-summary";
import { weekStateOf } from "@/lib/derived";
import { DEFAULT_WEIGHT_UNIT } from "@/lib/settings-logic";
import { useNow } from "@/lib/use-now";
import { localDayKey } from "@/lib/ui-polish";
import { spring } from "@/lib/motion";
import { isDeloadWeek } from "@/lib/rir";
import { Button, Card, Sheet } from "@/components/ui";
import { previewLines, previewSummary } from "@/components/exercise-preview";
import { useRestingToday } from "@/components/home/day-off";

type Stamped = Workout & { targetWeek?: number };
type Slot = { workout: Workout; week: number };

const titleClass = "mt-1 line-clamp-1 text-title font-normal leading-tight tracking-[-0.02em]";

/** The open workout after `slot`: the next one this week, else the first of the week after. */
function slotAfter(meso: Mesocycle, slot: Slot): Slot | null {
  const rest = workoutsForWeek(meso, slot.week);
  const later = rest.slice(rest.findIndex((w) => w.id === slot.workout.id) + 1).find((w) => !isSlotClosed(meso, slot.week, w.id));
  if (later) return { workout: later, week: slot.week };
  const nextWeek = slot.week + 1;
  if (nextWeek > meso.durationWeeks) return null;
  const first = workoutsForWeek(meso, nextWeek).find((w) => !isSlotClosed(meso, nextWeek, w.id));
  return first ? { workout: first, week: nextWeek } : null;
}

/**
 * The Workout tab when nothing is open: today's workout and tomorrow's, each one tap from starting. A day already
 * skipped or checked in as rest shows as rest, so tomorrow's workout is the one on offer. The plan holds the weeks.
 */
export function TodayCard({ meso }: { meso: Mesocycle }) {
  const router = useRouter();
  const reduce = useReducedMotion();
  const dayKey = localDayKey(useNow());
  const requestStart = useAppStore((s) => s.requestStart);
  const resting = useRestingToday();
  const [pickerOpen, setPickerOpen] = useState(false);

  const state = weekStateOf(meso, dayKey);
  const target = useMemo(() => startTarget(meso), [meso]);
  const next: Slot | null = target.kind === "workout" ? target : null;
  const today = resting ? null : next;
  const tomorrow = useMemo(() => (resting ? next : next && slotAfter(meso, next)), [meso, next, resting]);
  // This week's other open workouts, for "Do a different workout".
  const others = useMemo(
    () => (next ? workoutsForWeek(meso, next.week).filter((w) => w.id !== next.workout.id && !isSlotClosed(meso, next.week, w.id)) : []),
    [meso, next],
  );

  const start = (workout: Workout, week: number) => requestStart({ ...workout, targetWeek: week } as Stamped);
  const toPlan = () => router.push("/mesocycle");

  if (state.status === "blockComplete" || !next) {
    return (
      <Card as="section" className="p-5">
        <p className="text-sm text-text-muted">{plural(state.totalWeeks, "week")}, all logged</p>
        <h2 className={titleClass}>Plan complete</h2>
        <Button block size="lg" className="mt-5" onClick={toPlan}>
          See your plan
        </Button>
      </Card>
    );
  }

  return (
    <>
      <SectionLabel>Today</SectionLabel>
      {today && state.status !== "rest" ? (
        <WorkoutSlot meso={meso} slot={today} totalWeeks={state.totalWeeks} priority onStart={() => start(today.workout, today.week)} />
      ) : (
        <Card as="section" className="p-5">
          <p className="text-sm text-text-muted">{state.status === "rest" ? `Week ${state.finishedWeek} done` : "Taking today off"}</p>
          <h2 className={titleClass}>Rest day</h2>
        </Card>
      )}

      {today && others.length > 0 && (
        <motion.button
          type="button"
          onClick={() => setPickerOpen(true)}
          className="mt-2 flex min-h-[48px] w-full items-center justify-between rounded-[16px] px-4 text-left text-base text-text-muted transition-colors pointer-fine:hover:text-foreground"
          whileTap={reduce ? undefined : { scale: 0.98 }}
          transition={spring.snappy}
        >
          Do a different workout
          <ChevronRight size={16} aria-hidden="true" />
        </motion.button>
      )}

      {tomorrow && (
        <>
          <SectionLabel>Tomorrow</SectionLabel>
          <WorkoutSlot meso={meso} slot={tomorrow} totalWeeks={state.totalWeeks} onStart={() => start(tomorrow.workout, tomorrow.week)} />
        </>
      )}

      <Sheet open={pickerOpen} onClose={() => setPickerOpen(false)} title="Pick a workout">
        <ul className="divide-y divide-white/[0.07]">
          {others.map((w) => (
            <li key={w.id}>
              <button
                type="button"
                onClick={() => {
                  setPickerOpen(false);
                  start(w, next.week);
                }}
                aria-label={`Start ${w.name}`}
                className="flex min-h-[56px] w-full items-center gap-3 text-left transition-colors pointer-fine:hover:bg-white/[0.04]"
              >
                <span className="min-w-0 flex-1 truncate text-base text-foreground">{w.name}</span>
                <span className="flex min-h-[34px] shrink-0 items-center gap-1.5 rounded-full bg-white/[0.06] px-3.5 text-xs font-semibold text-foreground">
                  <Play size={12} aria-hidden="true" className="fill-current" />
                  Start
                </span>
              </button>
            </li>
          ))}
        </ul>
      </Sheet>
    </>
  );
}

function SectionLabel({ children }: { children: string }) {
  return <h2 className="mb-2 mt-6 px-1 text-sm text-text-muted first:mt-0">{children}</h2>;
}

/** One workout: its week, name, a one-line summary and Start. */
function WorkoutSlot({ meso, slot, totalWeeks, priority, onStart }: {
  meso: Mesocycle; slot: Slot; totalWeeks: number; priority?: boolean; onStart: () => void;
}) {
  const unit = useAppStore((s) => s.profile?.weightUnit ?? DEFAULT_WEIGHT_UNIT);
  const profile = useAppStore((s) => s.profile);
  const summary = useMemo(
    () => previewSummary(previewLines(meso, slot.workout, slot.week, unit, profile)),
    [meso, slot, unit, profile],
  );
  return (
    <Card as="section" className="p-5">
      <p className="text-sm text-text-muted">
        Week {slot.week} of {totalWeeks}
        {isDeloadWeek(slot.week, totalWeeks) && " · Deload"}
      </p>
      <h3 className={titleClass} title={slot.workout.name}>{slot.workout.name}</h3>
      <p className="mt-1 line-clamp-1 text-sm text-text-muted">{summary}</p>
      <Button variant={priority ? "priority" : "secondary"} block size="lg" className="mt-5" onClick={onStart}>
        <Play size={15} fill="currentColor" strokeWidth={0} aria-hidden="true" /> Start workout
      </Button>
    </Card>
  );
}
