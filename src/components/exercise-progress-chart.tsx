"use client";

import { useState, useMemo, useEffect, useRef } from "react";
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import { ChevronDown, TrendingUp } from "lucide-react";
import { useAppStore, type Mesocycle, type WorkoutExercise } from "@/lib/store";
import { getExerciseById } from "@/lib/exercises";

interface DataPoint {
  date: string;
  timestamp: number;
  weight: number;
}

interface CustomTooltipProps {
  active?: boolean;
  payload?: Array<{ value: number }>;
  label?: string | number;
}

const formatDay = (ts: number) =>
  new Date(ts).toLocaleDateString("en-US", { month: "short", day: "numeric" });

/** One tick per unique calendar day, thinned to at most `max` so labels never collide. */
function uniqueDayTicks(points: DataPoint[], max = 5): number[] {
  const seen = new Set<string>();
  const ticks: number[] = [];
  for (const p of points) {
    if (seen.has(p.date)) continue;
    seen.add(p.date);
    ticks.push(p.timestamp);
  }
  if (ticks.length <= max) return ticks;
  const step = (ticks.length - 1) / (max - 1);
  return Array.from({ length: max }, (_, i) => ticks[Math.round(i * step)]);
}

type WorkoutRecord = { exercises: WorkoutExercise[]; completedAt: number };

/**
 * Flatten a mesocycle into completed-workout records, preferring the
 * `completedWorkouts` history (the single source of truth) with a fallback
 * to `workouts` for older mesocycles. Mirrors ExerciseProgress so both
 * surfaces aggregate from the same data and never disagree.
 */
function getCompletedRecords(meso: Mesocycle): WorkoutRecord[] {
  const history = meso.completedWorkouts ?? [];
  if (history.length > 0) {
    return history.map((r) => ({ exercises: r.exercises, completedAt: r.completedAt }));
  }
  const records: WorkoutRecord[] = [];
  for (const workout of meso.workouts) {
    if (!workout.completed || !workout.completedAt) continue;
    records.push({ exercises: workout.exercises, completedAt: workout.completedAt });
  }
  return records;
}

function ChartTooltipWithUnit({ active, payload, label, unit }: CustomTooltipProps & { unit?: string }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-sm bg-surface border border-border-strong p-2 text-xs shadow-lg">
      <p className="text-text-muted mb-0.5">{typeof label === "number" ? formatDay(label) : label}</p>
      <p className="text-accent-text font-medium tabular-nums">{payload[0].value} {unit ?? "lbs"}</p>
    </div>
  );
}

export function ExerciseProgressChart() {
  const mesocycles = useAppStore((s) => s.mesocycles);
  const weightUnit = useAppStore((s) => s.profile?.weightUnit ?? "lbs");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const selectorRef = useRef<HTMLDivElement>(null);

  // Close the selector on Escape or outside click.
  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    function onPointerDown(e: PointerEvent) {
      if (selectorRef.current && !selectorRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [open]);

  const exerciseOptions = useMemo(() => {
    const map = new Map<string, { id: string; name: string; count: number }>();
    for (const meso of mesocycles) {
      for (const record of getCompletedRecords(meso)) {
        for (const ex of record.exercises) {
          const completed = ex.sets.filter((s) => s.completed && s.weight > 0);
          if (completed.length === 0) continue;
          const exercise = getExerciseById(ex.exerciseId);
          if (!exercise) continue;
          const existing = map.get(ex.exerciseId);
          map.set(ex.exerciseId, {
            id: ex.exerciseId,
            name: exercise.name,
            count: (existing?.count || 0) + 1,
          });
        }
      }
    }
    return Array.from(map.values()).sort((a, b) => b.count - a.count);
  }, [mesocycles]);

  const activeId = selectedId ?? exerciseOptions[0]?.id ?? null;

  const { chartData, exerciseName } = useMemo(() => {
    if (!activeId) return { chartData: [], exerciseName: "" };
    const exercise = getExerciseById(activeId);
    const points: DataPoint[] = [];

    for (const meso of mesocycles) {
      for (const record of getCompletedRecords(meso)) {
        for (const ex of record.exercises) {
          if (ex.exerciseId !== activeId) continue;
          const completed = ex.sets.filter((s) => s.completed && s.weight > 0);
          if (completed.length === 0) continue;
          const best = completed.reduce((b, s) => (s.weight > b.weight ? s : b));
          points.push({
            date: new Date(record.completedAt).toLocaleDateString("en-US", {
              month: "short",
              day: "numeric",
            }),
            timestamp: record.completedAt,
            weight: best.weight,
          });
        }
      }
    }

    points.sort((a, b) => a.timestamp - b.timestamp);
    return { chartData: points, exerciseName: exercise?.name || "" };
  }, [activeId, mesocycles]);

  if (exerciseOptions.length === 0) {
    return (
      <div className="card p-6 text-center">
        <TrendingUp size={28} className="mx-auto mb-3 text-text-muted opacity-50" aria-hidden="true" />
        <p className="text-sm text-text-muted">No exercise data yet</p>
        <p className="text-xs text-text-muted mt-1">Complete workouts to track progression</p>
      </div>
    );
  }

  return (
    <div className="card p-4">
      <p className="mb-3 text-sm leading-relaxed text-text-muted">
        Heaviest weight you used each session. A line that climbs means you are getting stronger. Pick an exercise below.
      </p>
      {/* Exercise Selector */}
      <div ref={selectorRef} className="relative mb-4">
        <button
          type="button"
          onClick={() => setOpen(!open)}
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-label={`Select exercise${exerciseName ? `, ${exerciseName} selected` : ""}`}
          className="w-full flex items-center justify-between rounded-xl bg-white/[0.05] border border-border px-3 min-h-[44px] active:scale-[0.99] transition-transform"
        >
          <span className="text-sm font-medium truncate">
            {exerciseName || "Select exercise"}
          </span>
          <ChevronDown
            size={16}
            aria-hidden="true"
            className={`text-text-muted transition-transform ${open ? "rotate-180" : ""}`}
          />
        </button>

        {open && (
          <ul
            role="listbox"
            aria-label="Exercises"
            className="absolute top-full mt-1 left-0 right-0 bg-surface border border-border-strong rounded-xl shadow-xl max-h-60 overflow-y-auto"
            style={{ zIndex: "var(--z-overlay)" }}
          >
            {exerciseOptions.map((ex) => {
              const isSelected = ex.id === activeId;
              return (
                <li key={ex.id} role="option" aria-selected={isSelected}>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedId(ex.id);
                      setOpen(false);
                    }}
                    className={`w-full text-left px-3 py-2.5 min-h-[44px] text-sm hover:bg-surface-hover transition-colors first:rounded-t-xl last:rounded-b-xl ${
                      isSelected ? "text-accent-text font-medium" : ""
                    }`}
                  >
                    <span className="block truncate">{ex.name}</span>
                    <span className="text-xs text-text-muted">
                      {ex.count} session{ex.count !== 1 ? "s" : ""}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* Chart */}
      {chartData.length >= 2 ? (
        <ResponsiveContainer width="100%" height={220}>
          <LineChart
            data={chartData}
            margin={{ top: 4, right: 8, left: -16, bottom: 0 }}
          >
            <CartesianGrid stroke="var(--color-border)" vertical={false} />
            <XAxis
              dataKey="timestamp"
              type="number"
              scale="time"
              domain={["dataMin", "dataMax"]}
              ticks={uniqueDayTicks(chartData)}
              tickFormatter={formatDay}
              interval="preserveStartEnd"
              minTickGap={24}
              padding={{ left: 8, right: 8 }}
              tick={{ fontSize: 12, fill: "var(--color-text-muted)" }}
              axisLine={false}
              tickLine={false}
            />
            <YAxis
              tick={{ fontSize: 12, fill: "var(--color-text-muted)" }}
              axisLine={false}
              tickLine={false}
              domain={["dataMin - 5", "dataMax + 5"]}
            />
            <Tooltip content={<ChartTooltipWithUnit unit={weightUnit} />} cursor={{ stroke: "var(--color-border-strong)", strokeWidth: 1 }} />
            <Line
              type="monotone"
              dataKey="weight"
              name="Best weight"
              stroke="var(--color-accent-text)"
              strokeWidth={2.5}
              dot={{ fill: "var(--color-accent-text)", r: 3.5, strokeWidth: 0 }}
              activeDot={{ r: 6, fill: "var(--color-accent-text)", stroke: "var(--color-background)", strokeWidth: 2 }}
            />
          </LineChart>
        </ResponsiveContainer>
      ) : (
        <div className="text-center py-6 text-text-muted text-sm">
          {chartData.length === 1
            ? "One session so far. Log this exercise again to see a trend."
            : "No data for this exercise"}
        </div>
      )}
    </div>
  );
}
