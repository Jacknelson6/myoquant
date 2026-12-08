"use client";

import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { changeLabel, type LiftSummary } from "@/lib/lifts/summary";
import { Sheet, StatusDot, Stat } from "@/components/ui";
import { LiftCompare } from "./lift-compare";
import { useAppStore } from "@/lib/store";
import { getExerciseById } from "@/lib/exercises";
import { demoFor } from "@/lib/exercise-library";
import { MyoDemo } from "@/components/exercises/myo-demo";
import { FormCues } from "@/components/exercises/exercise-detail";

const RECENT = 8;
const formatDay = (ts: number) => new Date(ts).toLocaleDateString("en-US", { month: "short", day: "numeric" });

interface TooltipProps { active?: boolean; payload?: { name?: string; value?: number }[]; label?: number; unit: string }
function ChartTooltip({ active, payload, label, unit }: TooltipProps) {
  if (!active || !payload?.length || typeof label !== "number") return null;
  return (
    <div className="rounded-[16px] border border-border-strong bg-surface p-2 text-xs shadow-lg">
      <p className="mb-0.5 text-text-muted">{formatDay(label)}</p>
      {payload.map((p) => (
        <p key={p.name} className="tabular-nums">{p.name} <span className="font-medium">{p.value} {unit}</span></p>
      ))}
    </div>
  );
}

/** Estimated max and top set over time, one point per session. */
function ProgressionChart({ lift, unit }: { lift: LiftSummary; unit: string }) {
  if (lift.history.length < 2) return <p className="py-2 text-sm text-text-muted">Log it again to see a trend.</p>;
  const data = lift.history.map((h) => ({ t: h.date, e1rm: h.e1rm, top: h.topWeight, reps: h.reps }));
  return (
    <div>
      <div role="img" aria-label={lift.bodyweightOnly ? "Best reps per session" : "Estimated max and top set per session"}>
        <ResponsiveContainer width="100%" height={180}>
          <LineChart data={data} margin={{ top: 6, right: 6, left: 0, bottom: 0 }}>
            <CartesianGrid stroke="var(--color-border)" vertical={false} />
            <XAxis dataKey="t" type="number" scale="time" domain={["dataMin", "dataMax"]} tickFormatter={formatDay}
              tickCount={4} minTickGap={24} padding={{ left: 8, right: 8 }}
              tick={{ fontSize: 11, fill: "var(--color-text-muted)" }} axisLine={false} tickLine={false} />
            <YAxis tick={{ fontSize: 11, fill: "var(--color-text-muted)" }} axisLine={false} tickLine={false} width={36}
              tickCount={4} domain={["dataMin - 5", "dataMax + 5"]} allowDecimals={false} />
            <Tooltip content={<ChartTooltip unit={lift.bodyweightOnly ? "reps" : unit} />} cursor={{ stroke: "var(--color-border-strong)", strokeWidth: 1 }} />
            {lift.bodyweightOnly ? (
              <Line type="monotone" dataKey="reps" name="Best reps" stroke="var(--color-accent-text)" strokeWidth={2}
                dot={{ r: 2.5, strokeWidth: 0, fill: "var(--color-accent-text)" }} isAnimationActive={false} />
            ) : (
              <>
                {/* TODO(ember): the estimated max line takes the ember accent once PR #55 lands. */}
                <Line type="monotone" dataKey="e1rm" name="Est. max" stroke="var(--color-accent-text)" strokeWidth={2}
                  dot={{ r: 2.5, strokeWidth: 0, fill: "var(--color-accent-text)" }} isAnimationActive={false} />
                <Line type="monotone" dataKey="top" name="Top set" stroke="var(--color-text-muted)" strokeWidth={1.5}
                  strokeDasharray="4 3" dot={false} isAnimationActive={false} />
              </>
            )}
          </LineChart>
        </ResponsiveContainer>
      </div>
      {!lift.bodyweightOnly && (
        <div className="mt-2 flex gap-4 text-xs text-text-muted" aria-hidden="true">
          <span className="inline-flex items-center gap-1.5"><span className="h-0.5 w-3 rounded-full bg-accent-text" />Est. max</span>
          <span className="inline-flex items-center gap-1.5"><span className="h-0 w-3 border-t border-dashed border-text-muted" />Top set</span>
        </div>
      )}
    </div>
  );
}

/** Ember doing the lift and its form cues, so progress and technique sit together. */
function HowTo({ id }: { id: string }) {
  const custom = useAppStore((s) => s.customExercises);
  const exercise = getExerciseById(id) ?? custom.find((e) => e.id === id);
  if (!exercise) return null;
  return (
    <section aria-labelledby="lift-how-to">
      <h3 id="lift-how-to" className="mb-2 text-sm font-medium">How to do it</h3>
      <MyoDemo demo={demoFor(exercise)} label={`Ember demonstrating ${exercise.name}`} className="mx-auto mb-3 w-full max-w-[180px]" />
      <FormCues exercise={exercise} />
    </section>
  );
}

export function LiftDetail({ lift, unit, year, onClose }: { lift: LiftSummary | null; unit: string; year: number; onClose: () => void }) {
  return (
    <Sheet
      open={!!lift}
      onClose={onClose}
      title={lift?.name}
      description={lift ? `${lift.muscle} · ${lift.sessions} session${lift.sessions === 1 ? "" : "s"}` : undefined}
    >
      {lift && (
        <div className="space-y-5">
          <div className="grid grid-cols-3 gap-2">
            {lift.bodyweightOnly
              ? <Stat value={lift.best.reps} unit="reps" label="Best reps" />
              : <Stat value={lift.best.e1rm} unit={unit} label="Est. max" />}
            <Stat value={lift.best.weight} unit={`× ${lift.best.reps}`} label="Best set" />
            <Stat value={changeLabel(lift, unit) ?? "None yet"} label="Last 4 weeks" />
          </div>

          <ProgressionChart lift={lift} unit={unit} />

          <LiftCompare lift={lift} year={year} />

          <HowTo id={lift.id} />

          <section aria-labelledby="recent-sessions">
            <h3 id="recent-sessions" className="mb-2 text-sm font-medium">Recent sessions</h3>
            <ul className="space-y-1.5">
              {[...lift.history].reverse().slice(0, RECENT).map((h, i) => (
                <li key={`${h.date}-${i}`} className="flex items-center justify-between gap-2 text-sm">
                  <span className="tabular-nums text-text-muted">{formatDay(h.date)}</span>
                  <span className="flex items-center gap-3">
                    <span className="tabular-nums">{h.weight} {unit} × {h.reps}</span>
                    {!lift.bodyweightOnly && <span className="w-[72px] text-right text-xs tabular-nums text-text-muted">est. {h.e1rm}</span>}
                    {h.isBest ? <StatusDot tone="accent" className="w-[84px] whitespace-nowrap">New best</StatusDot> : <span className="w-[84px]" aria-hidden="true" />}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        </div>
      )}
    </Sheet>
  );
}
