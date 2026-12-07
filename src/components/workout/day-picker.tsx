"use client";

import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useAppStore, type Mesocycle, type Workout } from "@/lib/store";
import { dayTakenBy, followsTrainingDays, WEEKDAY_LONG, WEEKDAY_SHORT } from "@/lib/training/day-schedule";
import { expandCollapse } from "@/lib/motion";
import { isBlockComplete } from "@/lib/training/weeks";
import { Button, Sheet } from "@/components/ui";
import { SELECTED_CHIP } from "@/components/ui/chip";
import { cn } from "@/lib/utils";
import { ChevronRight } from "lucide-react";

const LETTERS = ["M", "T", "W", "T", "F", "S", "S"];

/**
 * Seven day chips that set a Workout's Training day. A day another Workout already has asks first; two Workouts
 * share a day only after the lifter says so.
 */
export function DayPicker({ meso, workout }: { meso: Mesocycle; workout: Workout }) {
  const setWorkoutDay = useAppStore((s) => s.setWorkoutDay);
  const [pending, setPending] = useState<{ day: number; other: Workout } | null>(null);

  function pick(day: number) {
    const other = day === workout.dayOfWeek ? undefined : dayTakenBy(meso, workout.id, day);
    if (other) { setPending({ day, other }); return; }
    setPending(null);
    setWorkoutDay(meso.id, workout.id, day);
  }

  return (
    <div className="pt-3">
      <div role="radiogroup" aria-label={`${workout.name} training day`} className="grid grid-cols-7 gap-1">
        {LETTERS.map((letter, day) => {
          const on = workout.dayOfWeek === day;
          const taken = !on && !!dayTakenBy(meso, workout.id, day);
          return (
            <button key={day} type="button" role="radio" aria-checked={on} onClick={() => pick(day)}
              aria-label={`${WEEKDAY_LONG[day]}${taken ? ", has another workout" : ""}`}
              className={cn("relative flex min-h-[44px] items-center justify-center rounded-[16px] font-mono text-xs outline-none transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-accent-text",
                on ? SELECTED_CHIP : "bg-white/[0.04] text-text-muted")}>
              {letter}
              {taken && <span aria-hidden="true" className="absolute bottom-1.5 h-1 w-1 rounded-full bg-text-muted/60" />}
            </button>
          );
        })}
      </div>
      <AnimatePresence initial={false}>
        {pending && (
          <motion.div key="share" {...expandCollapse} className="overflow-hidden">
            <div className="flex items-center gap-2 pt-2">
              <p className="min-w-0 flex-1 text-sm text-text-muted">{pending.other.name} is on {WEEKDAY_SHORT[pending.day]}.</p>
              <Button size="sm" variant="ghost" onClick={() => setPending(null)}>Cancel</Button>
              <Button size="sm" variant="secondary" onClick={() => { setWorkoutDay(meso.id, workout.id, pending.day); setPending(null); }}>
                Both on {WEEKDAY_SHORT[pending.day]}
              </Button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/** The plan's Training days: a row under the path that opens each Workout's day chips. Only for an active, unfinished plan. */
export function TrainingDays({ meso }: { meso: Mesocycle }) {
  const [open, setOpen] = useState(false);
  const following = useAppStore((s) => followsTrainingDays(s.daySchedule, meso.id));
  if (!meso.active || isBlockComplete(meso)) return null;
  const days = [...new Set(meso.workouts.map((w) => w.dayOfWeek))].sort((a, b) => a - b);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}
        className="list-row mt-3 flex min-h-[44px] w-full items-center gap-3 rounded-[16px] px-3 text-left outline-none focus-visible:ring-2 focus-visible:ring-accent-text">
        <span className="min-w-0 flex-1 text-sm">Training days</span>
        <span className="text-sm text-text-muted">
          {following ? days.map((d) => WEEKDAY_SHORT[d]).join(", ") : "Not set"}
        </span>
        <ChevronRight size={16} className="shrink-0 text-text-muted" aria-hidden="true" />
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Training days"
        description="Pick a day for each workout. Other days are rest days." subtext>
        <div className="space-y-4 pb-2">
          {meso.workouts.map((w) => (
            <div key={w.id}>
              <p className="text-sm">{w.name}</p>
              <DayPicker meso={meso} workout={w} />
            </div>
          ))}
        </div>
      </Sheet>
    </>
  );
}
