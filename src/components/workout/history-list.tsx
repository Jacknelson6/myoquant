"use client";

import React, { useMemo } from "react";
import { History } from "lucide-react";
import { useAppStore, type WorkoutSet } from "@/lib/store";
import { DEFAULT_WEIGHT_UNIT } from "@/lib/settings-logic";

// --- Exercise history sheet ---
export function ExerciseHistoryList({ exerciseId }: { exerciseId: string }) {
  const mesocycles = useAppStore((s) => s.mesocycles);
  const weightUnit = useAppStore((s) => s.profile?.weightUnit ?? DEFAULT_WEIGHT_UNIT);

  const history = useMemo(() => {
    const entries: { mesoName: string; week: number; completedAt: number; sets: WorkoutSet[] }[] = [];
    for (const meso of mesocycles) {
      for (const record of meso.completedWorkouts ?? []) {
        const matchingEx = record.exercises.find((e) => e.exerciseId === exerciseId);
        const realSets = matchingEx?.sets.filter((s) => s.completed && s.reps > 0) ?? [];
        if (realSets.length > 0) {
          entries.push({ mesoName: meso.name, week: record.week, completedAt: record.completedAt, sets: realSets });
        }
      }
    }
    entries.sort((a, b) => b.completedAt - a.completedAt);
    return entries;
  }, [mesocycles, exerciseId]);

  if (history.length === 0) {
    return (
      <div className="py-8 text-center">
        <History size={28} className="mx-auto mb-2 text-text-muted" aria-hidden="true" />
        <p className="text-sm text-foreground">No history yet</p>
        <p className="mt-1 text-sm text-text-muted">Log this exercise once and it shows up here.</p>
      </div>
    );
  }

  return (
    <div className="space-y-2.5 pb-2">
      {history.map((entry, i) => {
        const dateStr = new Date(entry.completedAt).toLocaleDateString(undefined, { month: "short", day: "numeric" });
        const bestSet = entry.sets.reduce(
          (best, s) => (s.weight > best.weight || (s.weight === best.weight && s.reps > best.reps) ? s : best),
          entry.sets[0]
        );
        return (
          <div key={i} className="card-flat p-3">
            <div className="mb-2 flex items-baseline justify-between gap-2">
              <div className="min-w-0">
                <span className="text-sm font-semibold">{dateStr}</span>
                <span className="ml-2 text-xs text-text-muted">
                  {entry.mesoName} · week {entry.week}
                </span>
              </div>
              <span className="shrink-0 text-xs font-medium text-accent-text tabular-nums">
                Best {bestSet.weight > 0 ? `${bestSet.weight} ${weightUnit}` : "bodyweight"} × {bestSet.reps}
              </span>
            </div>
            <div className="grid grid-cols-[auto_1fr_1fr] gap-x-4 gap-y-0.5 text-sm">
              <span className="text-xs text-text-muted">Set</span>
              <span className="text-xs text-text-muted">Weight</span>
              <span className="text-xs text-text-muted">Reps</span>
              {entry.sets.map((s, si) => (
                <React.Fragment key={si}>
                  <span className="text-text-muted tabular-nums">{si + 1}</span>
                  <span className="tabular-nums">{s.weight > 0 ? `${s.weight} ${weightUnit}` : "Bodyweight"}</span>
                  <span className="tabular-nums">{s.reps}</span>
                </React.Fragment>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}
