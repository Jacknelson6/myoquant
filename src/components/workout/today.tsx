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
import { Button, Card, Sheet } from "@/components/ui";
import { ExercisePreview, previewLines } from "@/components/exercise-preview";

type Stamped = Workout & { targetWeek?: number };

const titleClass = "mt-1 line-clamp-1 text-title font-normal leading-tight tracking-[-0.02em]";

/**
 * Today, when no workout is open: one card for the next workout and one quiet way to pick another
 * from this week. The week by week view lives on the plan.
 */
export function TodayCard({ meso }: { meso: Mesocycle }) {
  const router = useRouter();
  const reduce = useReducedMotion();
  const dayKey = localDayKey(useNow());
  const unit = useAppStore((s) => s.profile?.weightUnit ?? DEFAULT_WEIGHT_UNIT);
  const profile = useAppStore((s) => s.profile);
  const requestStart = useAppStore((s) => s.requestStart);
  const [pickerOpen, setPickerOpen] = useState(false);

  const state = weekStateOf(meso, dayKey);
  const target = useMemo(() => startTarget(meso), [meso]);
  const next = target.kind === "workout" ? target : null;
  const lines = useMemo(
    () => (next ? previewLines(meso, next.workout, next.week, unit, profile) : []),
    [meso, next, unit, profile],
  );
  // This week's other workouts still to do, for "Do a different workout".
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

  if (state.status === "rest") {
    return (
      <Card as="section" className="p-5">
        <p className="text-sm text-text-muted">Next up, Monday</p>
        <h2 className={titleClass}>Week {state.finishedWeek} done</h2>
        <Button block size="lg" variant="secondary" className="mt-5" onClick={toPlan}>
          See your plan
        </Button>
      </Card>
    );
  }

  return (
    <>
      <Card as="section" className="p-5">
        <p className="text-sm text-text-muted">
          Week {next.week} of {state.totalWeeks}
          {state.isDeload && " · Deload"}
        </p>
        <h2 className={titleClass} title={next.workout.name}>{next.workout.name}</h2>
        <ExercisePreview lines={lines} max={8} />
        <Button variant="priority" block size="lg" className="mt-5" onClick={() => start(next.workout, next.week)}>
          <Play size={15} fill="currentColor" strokeWidth={0} aria-hidden="true" /> Start workout
        </Button>
      </Card>

      {others.length > 0 && (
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
