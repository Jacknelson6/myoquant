"use client";

import { useMemo } from "react";
import type { MuscleGroup, VolumeLandmarks } from "@/lib/store";
import { getRIRForWeek } from "@/lib/rir";
import { getVolumeZoneLabel } from "@/lib/volume-calc";

import { StatusDot, type Tone } from "@/components/ui";

/** Volume zone to a status dot tone. Color stays in the small dot; bars are neutral. */
const ZONE_TONE: Record<string, Tone> = {
  "Too little": "neutral",
  Maintain: "ok",
  Growing: "good",
  "Pushing it": "warn",
  "Too much": "bad",
};

interface VolumeChartProps {
  muscle: MuscleGroup;
  progression: number[];
  landmarks: VolumeLandmarks;
  onWeekTap?: (weekIdx: number) => void;
}

export function VolumeChart({
  muscle,
  progression,
  landmarks,
}: VolumeChartProps) {
  const safeProgression = progression ?? [];
  const weeks = safeProgression.length;

  // RIR per week, same targets the workout screen enforces (counts down
  // from the end of the meso; deload week returns 8).
  const rirPerWeek = useMemo(
    () => safeProgression.map((_, i) => getRIRForWeek(i + 1, weeks)),
    [safeProgression, weeks]
  );

  const maxSets = Math.max(...safeProgression, landmarks.mrv, 1);

  return (
    <div className="card p-4">
      {/* Header */}
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-base font-normal">{muscle}</h3>
        <div className="flex items-center gap-3 text-xs text-text-muted tabular-nums">
          <span title="Minimum sets to grow">Grow {landmarks.mev}+</span>
          <span title="Most you can recover from">Limit {landmarks.mrv}</span>
        </div>
      </div>

      {/* Week-by-week breakdown */}
      <ul className="space-y-2">
        {safeProgression.map((sets, i) => {
          const isDeload = i === weeks - 1;
          const rir = rirPerWeek[i];
          const zone = getVolumeZoneLabel(sets, landmarks);
          const barWidth = Math.max(4, (sets / maxSets) * 100);

          return (
            <li key={i} className="flex items-center gap-2" aria-label={`${isDeload ? "Deload week" : `Week ${i + 1}`}: ${sets} ${sets === 1 ? "set" : "sets"}, ${zone}, ${rir} reps in reserve`}>
              <span aria-hidden="true" className={`w-8 shrink-0 text-right text-xs tabular-nums ${isDeload ? "text-text-muted" : "text-foreground"}`}>
                {isDeload ? "DL" : `W${i + 1}`}
              </span>
              <div aria-hidden="true" className="flex-1 h-2 rounded-full bg-white/[0.06] overflow-hidden">
                <div
                  className={`h-full rounded-full transition-[width] duration-300 ${isDeload ? "bg-text-muted/60" : "bg-accent-text/80"}`}
                  style={{ width: `${barWidth}%` }}
                />
              </div>
              <span aria-hidden="true" className="w-7 shrink-0 text-right text-sm tabular-nums">{sets}</span>
              <span aria-hidden="true" className="w-[88px] shrink-0 truncate">
                <StatusDot tone={isDeload ? "neutral" : ZONE_TONE[zone] ?? "neutral"}>{isDeload ? "Deload" : zone}</StatusDot>
              </span>
              <span aria-hidden="true" className="w-12 shrink-0 text-right text-xs tabular-nums text-text-muted">
                {rir >= 8 ? "easy" : `${rir} left`}
              </span>
            </li>
          );
        })}
      </ul>

      {/* Landmark scale */}
      <div className="mt-4 pt-3 border-t border-border">
        <div className="relative h-1.5 rounded-full bg-white/[0.06]" aria-hidden="true">
          <div
            className="absolute top-0 h-full rounded-full bg-accent-text/35"
            style={{
              left: `${(landmarks.mev / maxSets) * 100}%`,
              width: `${((landmarks.mav - landmarks.mev) / maxSets) * 100}%`,
            }}
          />
          {[landmarks.mv, landmarks.mev, landmarks.mav, landmarks.mrv].map((v, i) => (
            <span key={i} className="absolute -top-0.5 h-2.5 w-px bg-foreground/50" style={{ left: `${(v / maxSets) * 100}%` }} />
          ))}
        </div>
        <div className="flex justify-between mt-1.5 text-xs text-text-muted tabular-nums">
          <span>Keep {landmarks.mv}</span>
          <span>Grow {landmarks.mev}</span>
          <span>Sweet spot {landmarks.mav}</span>
          <span>Limit {landmarks.mrv}</span>
        </div>
        <p className="mt-1 text-xs text-text-muted">The lighter band is the growth range (Grow to Sweet spot).</p>
      </div>

      <div className="mt-3 pt-3 border-t border-border">
        <VolumeZoneLegend />
      </div>
    </div>
  );
}

/**
 * Zone legend: what each status dot means. `compact` drops the boundary zones
 * for tight spaces.
 */
export function VolumeZoneLegend({ compact = false }: { compact?: boolean }) {
  const full: { tone: Tone; label: string }[] = [
    { tone: "neutral", label: "Too little" },
    { tone: "ok", label: "Maintain" },
    { tone: "good", label: "Growing" },
    { tone: "warn", label: "Pushing it" },
    { tone: "bad", label: "Too much" },
  ];
  const zones = compact ? full.slice(2) : full;

  return (
    <ul className="flex flex-wrap gap-x-3 gap-y-1.5">
      {zones.map((z) => (
        <li key={z.label}>
          <StatusDot tone={z.tone}>{z.label}</StatusDot>
        </li>
      ))}
    </ul>
  );
}
