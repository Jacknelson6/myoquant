"use client";

import { useMemo, useState } from "react";
import { X } from "lucide-react";
import { selectRestCheckin, useAppStore } from "@/lib/store";
import { useProgress } from "@/components/use-progress";
import { useNow } from "@/lib/use-now";
import { useToast } from "@/components/toast";
import { Segmented, Sheet } from "@/components/ui";
import { MyoCard } from "@/components/trainer/trainer";
import { currentTrainingWeek } from "@/lib/training/weeks";
import { restEligibility } from "@/lib/progress/engine";
import { storeSnapshot } from "@/lib/review/snapshot";
import { localDay } from "@/lib/training/recovery";
import { dayOffLines } from "@/lib/progress/myo-voice";
import {
  DAY_OFF_REASONS, dayFromKey, dayKey, followsTrainingDays, nextFreeDay, REASON_LABEL, WEEKDAY_LONG, weekdayOf, workoutsOn,
  type DayOffReason,
} from "@/lib/training/day-schedule";
import { cn } from "@/lib/utils";

const CHIP = "min-h-[44px] rounded-full bg-white/[0.06] px-4 text-sm text-foreground/90 outline-none transition-[background-color,transform] duration-150 active:scale-[0.97] pointer-fine:hover:bg-white/[0.1] focus-visible:ring-2 focus-visible:ring-accent-text";

/**
 * True when today is a training day (not one the lifter can skip), not trained and with no Day off yet: the only time
 * "Take the day off" shows. On a day the lifter can skip, the Rest day check-in shows instead, never both.
 */
function useToday() {
  const now = useNow();
  const day = localDay(now);
  const profile = useAppStore((s) => s.profile);
  const mesocycles = useAppStore((s) => s.mesocycles);
  const daySchedule = useAppStore((s) => s.daySchedule);
  const restCheckin = useAppStore(selectRestCheckin(day));
  const today = useMemo(() => restEligibility(storeSnapshot({ profile, mesocycles, customExercises: [], favoriteExercises: [],
    customSplits: [], onboardingComplete: true, activeWorkout: null, daySchedule }), now.getTime()),
  // Re-derived when Sessions or days off change or the day rolls over, not on every clock tick.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [profile, mesocycles, daySchedule, day]);
  return { today, restCheckedIn: !!restCheckin };
}

/**
 * True once today is settled as a rest day and nothing was trained: the lifter skipped it (Day off) or checked in a
 * rest day. Home then shows tomorrow's workout without a Start button, since the day is already accounted for.
 */
export function useRestingToday(): boolean {
  const { today, restCheckedIn } = useToday();
  return !today.trainedToday && (today.dayOffToday || restCheckedIn);
}

export function useCanTakeDayOff(): boolean {
  const { today, restCheckedIn } = useToday();
  // A flexible day (no Training days, a Session still open) offers it too: "not feeling it" is a real answer.
  return (!today.restEligible || today.flexible) && !today.trainedToday && !today.dayOffToday && !restCheckedIn;
}

/**
 * The quiet "Take the day off" action under the next-action card and its sheet: move today's Workout to the next free
 * day this week or skip it, then one tap on a reason logs it.
 */
export function TakeDayOff({ workoutId }: { workoutId?: string }) {
  const [open, setOpen] = useState(false);
  const show = useCanTakeDayOff();
  if (!show) return null;
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}
        className="mx-auto -mt-1 flex min-h-[44px] items-center px-3 text-sm text-text-muted outline-none pointer-fine:hover:text-foreground focus-visible:ring-2 focus-visible:ring-accent-text">
        Skip today
      </button>
      <DayOffSheet open={open} onClose={() => setOpen(false)} workoutId={workoutId} />
    </>
  );
}

function DayOffSheet({ open, onClose, workoutId }: { open: boolean; onClose: () => void; workoutId?: string }) {
  const meso = useAppStore((s) => s.mesocycles.find((m) => m.active));
  const daySchedule = useAppStore((s) => s.daySchedule);
  const logDay = useAppStore((s) => s.logDay);
  const { showToast } = useToast();
  const today = useMemo(() => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime(); }, []);
  // Moving only means something when the block follows its Training days; otherwise any later day already works.
  const freeDay = useMemo(() => {
    if (!meso || !followsTrainingDays(daySchedule, meso.id)) return undefined;
    const trained = new Set((meso.completedWorkouts ?? []).map((r) => dayKey(r.completedAt)));
    return nextFreeDay({ meso, week: currentTrainingWeek(meso), schedule: daySchedule, today, trained });
  }, [meso, daySchedule, today]);
  const [plan, setPlan] = useState<"move" | "skip">("move");
  const moving = !!freeDay && plan === "move";
  const todaysWorkout = meso && followsTrainingDays(daySchedule, meso.id)
    ? workoutsOn(meso, currentTrainingWeek(meso), weekdayOf(today))[0]?.id ?? workoutId : workoutId;

  function log(reason: DayOffReason) {
    logDay({ date: dayKey(today), reason, ...(moving ? { movedTo: freeDay } : {}),
      ...(meso ? { mesocycleId: meso.id } : {}), ...(todaysWorkout ? { workoutId: todaysWorkout } : {}) });
    onClose();
    showToast(moving ? dayOffLines.moved(WEEKDAY_LONG[weekdayOf(dayFromKey(freeDay!))]) : dayOffLines[reason], "success");
  }

  return (
    <Sheet open={open} onClose={onClose} title="Skip today">
      {freeDay && (
        <Segmented id="day-off-plan" label="Today's workout" value={plan} onChange={setPlan} className="mb-4"
          options={[{ value: "move", label: `Move to ${WEEKDAY_LONG[weekdayOf(dayFromKey(freeDay))].slice(0, 3)}` }, { value: "skip", label: "Skip it" }]} />
      )}
      <p className="mb-2 text-sm text-text-muted">Why?</p>
      <div className="flex flex-wrap gap-2 pb-2">
        {DAY_OFF_REASONS.map((r) => (
          <button key={r} type="button" className={CHIP} onClick={() => log(r)}>{REASON_LABEL[r]}</button>
        ))}
      </div>
    </Sheet>
  );
}

/**
 * Asks once about the latest missed training day with nothing logged: "What happened Tuesday?". A reason excuses the
 * day (restoring the streak when it was the only miss); "Just missed it" keeps it missed. Closing it never asks again.
 */
export function DayAskCard({ className }: { className?: string }) {
  const toExplain = useProgress().streak.toExplain;
  const opened = useAppStore((s) => s.progressSeen.opened);
  const markProgressSeen = useAppStore((s) => s.markProgressSeen);
  const logDay = useAppStore((s) => s.logDay);
  const meso = useAppStore((s) => s.mesocycles.find((m) => m.active));
  const { showToast } = useToast();
  const now = useNow();
  if (toExplain === null) return null;
  const date = dayKey(toExplain);
  const askId = `day-ask:${date}`;
  if (opened.includes(askId)) return null;
  const weekday = weekdayOf(toExplain);
  const yesterday = dayKey(toExplain + 36 * 3600e3) === dayKey(now.getTime());
  const workoutId = meso?.workouts.find((w) => w.dayOfWeek === weekday)?.id;

  function answer(reason: DayOffReason) {
    logDay({ date, reason, ...(meso ? { mesocycleId: meso.id } : {}), ...(workoutId ? { workoutId } : {}) });
    markProgressSeen("opened", [askId]);
    showToast(dayOffLines[reason], "success");
  }

  return (
    <MyoCard pose="thinking" size={44} className={className}
      action={
        <button type="button" aria-label="Close" onClick={() => markProgressSeen("opened", [askId])}
          className="-mr-1 flex h-11 w-11 shrink-0 items-center justify-center self-start rounded-full text-text-muted">
          <X size={16} aria-hidden="true" />
        </button>
      }>
      <p>{dayOffLines.ask(yesterday ? "yesterday" : WEEKDAY_LONG[weekday])}</p>
      <div className="mt-2.5 flex flex-wrap gap-1.5">
        {[...DAY_OFF_REASONS, "missed" as const].map((r) => (
          <button key={r} type="button" onClick={() => answer(r)}
            className={cn(CHIP, "px-3 text-sm", r === "missed" && "bg-transparent text-text-muted")}>
            {REASON_LABEL[r]}
          </button>
        ))}
      </div>
    </MyoCard>
  );
}
