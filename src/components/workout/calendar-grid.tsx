"use client";

import { Check, Plus, Minus } from "lucide-react";
import { useAppStore, type Mesocycle } from "@/lib/store";
import { resizeMesocycle, resizedFields, MIN_BLOCK_WEEKS, MAX_BLOCK_WEEKS } from "@/lib/training/plan";
import { IconButton, SELECTED_CHIP } from "@/components/ui";
import { useEffectiveLandmarks } from "@/components/use-landmarks";
import { useToast } from "@/components/toast";
import { cn } from "@/lib/utils";
import { getRIRForWeek } from "@/lib/rir";

// --- Mesocycle calendar (weeks across, days down, day names spelled out) ---
export function MesoCalendarGrid({
  mesocycle,
  currentWorkoutId,
  currentWeek,
  onPick,
}: {
  mesocycle: Mesocycle;
  currentWorkoutId: string;
  currentWeek: number;
  onPick: (workoutIdx: number, weekNum: number) => void;
}) {
  const updateMesocycle = useAppStore((s) => s.updateMesocycle);
  const volumeLandmarks = useEffectiveLandmarks() ?? undefined;
  const weeks = mesocycle.durationWeeks;

  const { showToast } = useToast();

  // Resizing reconciles the ramp, decided weeks, recovery sessions and per-week overrides in one place.
  function resizeTo(newWeeks: number) {
    try {
      const resized = resizeMesocycle(mesocycle, newWeeks, volumeLandmarks);
      updateMesocycle(mesocycle.id, resizedFields(resized));
    } catch (e) {
      showToast(e instanceof Error ? e.message : "Couldn't change the plan length.", "error");
    }
  }

  const handleAddWeek = () => resizeTo(weeks + 1);
  const handleRemoveWeek = () => resizeTo(weeks - 1);

  const currentWorkoutIdx = mesocycle.workouts.findIndex((w) => w.id === currentWorkoutId);
  const cols = `minmax(52px,1fr) repeat(${weeks}, minmax(44px,1fr))`;
  // Long blocks keep 44px cells and scroll sideways instead of squeezing day names.
  const gridStyle = { gridTemplateColumns: cols, minWidth: 52 + weeks * 46 };

  return (
    <div className="overflow-x-auto pb-2">
      <div className="sticky left-0 mb-3 flex items-center justify-between gap-2">
        <p className="hidden text-sm text-text-muted md:block">
          {weeks} weeks, last one is the deload
        </p>
        <div className="ml-auto flex items-center gap-1">
          <IconButton label="Remove a week" onClick={handleRemoveWeek} disabled={weeks <= MIN_BLOCK_WEEKS} className="disabled:opacity-30">
            <Minus size={16} />
          </IconButton>
          <IconButton label="Add a week" onClick={handleAddWeek} disabled={weeks >= MAX_BLOCK_WEEKS} className="disabled:opacity-30">
            <Plus size={16} />
          </IconButton>
        </div>
      </div>

      <div className="grid items-end gap-0.5 pb-1.5" style={gridStyle}>
        <span />
        {Array.from({ length: weeks }, (_, w) => {
          const isDeload = w === weeks - 1;
          return (
            <div key={w} className="text-center">
              <p className="text-sm font-semibold">{isDeload ? "DL" : w + 1}</p>
              <p className="text-2xs text-text-muted tabular-nums">{getRIRForWeek(w + 1, weeks) >= 8 ? "easy" : `${getRIRForWeek(w + 1, weeks)} left`}</p>
            </div>
          );
        })}
      </div>

      <div className="space-y-1">
        {mesocycle.workouts.map((day, dayIdx) => (
          <div key={day.id} className="grid items-center gap-0.5" style={gridStyle}>
            <p className="truncate pr-1 text-sm font-medium" title={day.name}>
              {day.name}
            </p>
            {Array.from({ length: weeks }, (_, weekIdx) => {
              const weekNum = weekIdx + 1;
              const isCurrent = dayIdx === currentWorkoutIdx && weekNum === currentWeek;
              const isCompleted = (mesocycle.completedWorkouts ?? []).some(
                (cw) => cw.workoutId === day.id && cw.week === weekNum
              );
              return (
                <button
                  key={weekIdx}
                  type="button"
                  onClick={() => onPick(dayIdx, weekNum)}
                  aria-label={`${day.name}, week ${weekNum}${isCompleted ? ", done" : ""}${isCurrent ? ", in progress" : ""}`}
                  aria-current={isCurrent ? "true" : undefined}
                  className={cn(
                    "flex h-11 min-w-[44px] items-center justify-center rounded-[16px] transition-colors",
                    isCurrent
                      ? SELECTED_CHIP
                      : "bg-white/[0.05] text-text-muted pointer-fine:hover:bg-white/[0.09]"
                  )}
                >
                  {isCompleted ? (
                    <Check size={14} className={isCurrent ? "text-foreground" : "text-success"} aria-hidden="true" />
                  ) : isCurrent ? (
                    <span className="h-1.5 w-1.5 rounded-full bg-foreground" aria-hidden="true" />
                  ) : null}
                </button>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
