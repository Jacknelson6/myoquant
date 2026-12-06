"use client";

import { DEFAULT_WEIGHT_UNIT } from "@/lib/settings-logic";
import { useMemo } from "react";
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import { useAppStore, type Mesocycle, type WorkoutExercise } from "@/lib/store";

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
    <div className="rounded-[16px] bg-surface border border-border-strong p-2 text-xs shadow-lg">
      <p className="text-text-muted mb-0.5">{typeof label === "number" ? formatDay(label) : label}</p>
      <p className="text-accent-text font-medium tabular-nums">{payload[0].value} {unit ?? DEFAULT_WEIGHT_UNIT}</p>
    </div>
  );
}

/** Heaviest weight per session for one lift, as a small line chart. Shown inside an opened lift row. */
export function LiftTrendChart({ exerciseId }: { exerciseId: string }) {
  const mesocycles = useAppStore((s) => s.mesocycles);
  const weightUnit = useAppStore((s) => s.profile?.weightUnit ?? DEFAULT_WEIGHT_UNIT);

  const chartData = useMemo(() => {
    const points: DataPoint[] = [];
    for (const meso of mesocycles) {
      for (const record of getCompletedRecords(meso)) {
        for (const ex of record.exercises) {
          if (ex.exerciseId !== exerciseId) continue;
          const completed = ex.sets.filter((s) => s.completed && s.weight > 0);
          if (completed.length === 0) continue;
          const best = completed.reduce((b, s) => (s.weight > b.weight ? s : b));
          points.push({ date: formatDay(record.completedAt), timestamp: record.completedAt, weight: best.weight });
        }
      }
    }
    return points.sort((a, b) => a.timestamp - b.timestamp);
  }, [exerciseId, mesocycles]);

  if (chartData.length < 2) {
    return <p className="py-2 text-xs text-text-muted">Log it again to see a trend.</p>;
  }

  return (
    <div aria-label="Heaviest weight per session" role="img">
      <ResponsiveContainer width="100%" height={140}>
        <LineChart data={chartData} margin={{ top: 6, right: 6, left: 0, bottom: 0 }}>
          <CartesianGrid stroke="var(--color-border)" vertical={false} />
          <XAxis
            dataKey="timestamp"
            type="number"
            scale="time"
            domain={["dataMin", "dataMax"]}
            ticks={uniqueDayTicks(chartData, 4)}
            tickFormatter={formatDay}
            interval="preserveStartEnd"
            minTickGap={24}
            padding={{ left: 8, right: 8 }}
            tick={{ fontSize: 11, fill: "var(--color-text-muted)" }}
            axisLine={false}
            tickLine={false}
          />
          <YAxis
            tick={{ fontSize: 11, fill: "var(--color-text-muted)" }}
            axisLine={false}
            tickLine={false}
            width={36}
            tickCount={3}
            domain={["dataMin - 5", "dataMax + 5"]}
            allowDecimals={false}
          />
          <Tooltip content={<ChartTooltipWithUnit unit={weightUnit} />} cursor={{ stroke: "var(--color-border-strong)", strokeWidth: 1 }} />
          <Line
            type="monotone"
            dataKey="weight"
            name="Heaviest weight"
            stroke="var(--color-accent-text)"
            strokeWidth={2}
            dot={{ fill: "var(--color-accent-text)", r: 3, strokeWidth: 0 }}
            activeDot={{ r: 5, fill: "var(--color-accent-text)", stroke: "var(--color-background)", strokeWidth: 2 }}
            isAnimationActive={false}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
