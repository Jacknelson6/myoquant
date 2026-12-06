"use client";

import { useMemo } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { barFill } from "@/lib/motion";
import type { MuscleGroup, VolumeLandmarks } from "@/lib/store";
import { getRIRForWeek } from "@/lib/rir";
import { getVolumeZoneLabel } from "@/lib/volume-calc";

import { StatusDot, type Tone } from "@/components/ui";

/** Volume zone to a status tone. Shared by the chart, the muscle tiles and the editor. */
export const ZONE_TONE: Record<string, Tone> = {
  "Too little": "neutral",
  Maintain: "ok",
  Growing: "good",
  "Pushing it": "warn",
  "Too much": "bad",
};

/** Tone for one week of a plan: the deload week is always neutral. */
export function weekTone(sets: number, landmarks: VolumeLandmarks, isDeload: boolean): Tone {
  return isDeload ? "neutral" : ZONE_TONE[getVolumeZoneLabel(sets, landmarks)] ?? "neutral";
}

const BAR_EASE = [0.32, 0.72, 0, 1] as const;

interface VolumeChartProps {
  muscle: MuscleGroup;
  progression: number[];
  landmarks: VolumeLandmarks;
  /** 1-based week to mark as this week. */
  currentWeek?: number;
}

/** Week-by-week sets for one muscle, then the Keep / Grow / Sweet spot / Limit scale. Bare: the caller owns the surface. */
export function VolumeChart({ muscle, progression, landmarks, currentWeek }: VolumeChartProps) {
  const reduce = useReducedMotion();
  const safeProgression = progression ?? [];
  const weeks = safeProgression.length;

  // RIR per week, same targets the workout screen enforces (counts down
  // from the end of the plan; deload week returns 8).
  const rirPerWeek = useMemo(
    () => Array.from({ length: weeks }, (_, i) => getRIRForWeek(i + 1, weeks)),
    [weeks]
  );

  const maxSets = Math.max(...safeProgression, landmarks.mrv, 1);
  const pct = (v: number) => `${Math.min(100, (v / maxSets) * 100)}%`;

  return (
    <div aria-label={`${muscle} sets by week`} role="group">
      <ul className="space-y-2.5">
        {safeProgression.map((sets, i) => {
          const isDeload = i === weeks - 1;
          const isNow = currentWeek === i + 1;
          const rir = rirPerWeek[i];
          const zone = getVolumeZoneLabel(sets, landmarks);
          const barWidth = Math.max(4, (sets / maxSets) * 100);

          return (
            <li
              key={i}
              className="flex items-center gap-2"
              aria-label={`${isDeload ? "Deload week" : `Week ${i + 1}`}${isNow ? ", this week" : ""}: ${sets} ${sets === 1 ? "set" : "sets"}, ${zone}, ${rir} reps in reserve`}
            >
              <span
                aria-hidden="true"
                className={`w-7 shrink-0 text-right text-xs tabular-nums ${isNow ? "text-ember" : isDeload ? "text-text-muted" : "text-foreground"}`}
              >
                {isDeload ? "DL" : `W${i + 1}`}
              </span>
              <div aria-hidden="true" className="flex-1 h-2 rounded-full bg-white/[0.06] overflow-hidden">
                <motion.div
                  className={`h-full w-full rounded-full ${isDeload ? "bg-text-muted/60" : isNow ? "bg-foreground" : "bg-accent-text/70"}`}
                  initial={reduce ? false : barFill(0)}
                  animate={barFill(barWidth / 100)}
                  transition={reduce ? { duration: 0 } : { duration: 0.5, ease: BAR_EASE, delay: 0.08 + i * 0.04 }}
                />
              </div>
              <span aria-hidden="true" className="w-6 shrink-0 text-right text-sm tabular-nums">{sets}</span>
              <span aria-hidden="true" className="w-[84px] shrink-0 truncate">
                <StatusDot tone={weekTone(sets, landmarks, isDeload)}>{isDeload ? "Deload" : zone}</StatusDot>
              </span>
              <span aria-hidden="true" className="w-11 shrink-0 text-right text-xs tabular-nums text-text-muted">
                {rir >= 8 ? "easy" : `${rir} left`}
              </span>
            </li>
          );
        })}
      </ul>

      {/* Landmark scale */}
      <div className="mt-5 pt-4 border-t border-border">
        <div className="relative h-1.5 rounded-full bg-white/[0.06]" aria-hidden="true">
          <motion.div
            className="absolute top-0 h-full rounded-full bg-accent-text/35 origin-left"
            style={{ left: pct(landmarks.mev), width: pct(landmarks.mav - landmarks.mev) }}
            initial={reduce ? false : { scaleX: 0, opacity: 0 }}
            animate={{ scaleX: 1, opacity: 1 }}
            transition={reduce ? { duration: 0 } : { duration: 0.6, ease: BAR_EASE, delay: 0.2 }}
          />
          {[landmarks.mv, landmarks.mev, landmarks.mav, landmarks.mrv].map((v, i) => (
            <span key={i} className="absolute -top-0.5 h-2.5 w-px bg-foreground/50" style={{ left: pct(v) }} />
          ))}
        </div>
        <div className="flex justify-between mt-2 text-xs text-text-muted tabular-nums">
          <span>Keep {landmarks.mv}</span>
          <span>Grow {landmarks.mev}</span>
          <span>Sweet spot {landmarks.mav}</span>
          <span>Limit {landmarks.mrv}</span>
        </div>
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
