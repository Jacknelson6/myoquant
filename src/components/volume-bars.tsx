"use client";

import { useAppStore, ALL_MUSCLE_GROUPS, type MuscleGroup } from "@/lib/store";
import type { VolumeLandmarks } from "@/lib/training/types";
import type { weeklyVolume } from "@/lib/workout-stats";
import { getVolumeZoneLabel } from "@/lib/volume-calc";
import { Card, StatusDot, type Tone } from "@/components/ui";

const SHORT_LABELS: Record<MuscleGroup, string> = {
  Chest: "Chest",
  Back: "Back",
  Shoulders: "Shoulders",
  Biceps: "Biceps",
  Triceps: "Triceps",
  Quads: "Quads",
  Hamstrings: "Hams",
  Glutes: "Glutes",
  Calves: "Calves",
  Abs: "Abs",
};

/** Zone label from getVolumeZoneLabel mapped to a status dot tone. */
const ZONE_TONE: Record<string, Tone> = {
  "Too little": "neutral",
  Maintain: "ok",
  Growing: "good",
  "Pushing it": "warn",
  "Too much": "bad",
};

const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

export function VolumeBars({ volume }: { volume: ReturnType<typeof weeklyVolume> }) {
  const landmarks = useAppStore((s) => s.profile?.volumeLandmarks) as Record<MuscleGroup, VolumeLandmarks> | undefined;
  const { perMuscle, logged, muscleTotal } = volume;
  const maxSets = Math.max(...Object.values(perMuscle), 1);
  const hasData = logged > 0;

  return (
    <Card className="p-4">
      {!hasData ? (
        <p className="py-6 text-center text-sm text-text-muted">Complete a workout to see your volume</p>
      ) : (
        <>
          <p className="mb-4 text-sm leading-relaxed text-text-muted">
            {fmt(muscleTotal)} muscle sets from {logged} {logged === 1 ? "set" : "sets"} logged this week. Working muscles count fully; helper muscles count as half a set.
          </p>
          <ul className="space-y-3">
            {ALL_MUSCLE_GROUPS.map((muscle) => {
              const sets = perMuscle[muscle] || 0;
              const pct = (sets / maxSets) * 100;
              const lm = landmarks?.[muscle];
              const zone = lm && sets > 0 ? getVolumeZoneLabel(sets, lm) : null;
              return (
                <li key={muscle} aria-label={`${muscle}: ${fmt(sets)} ${sets === 1 ? "set" : "sets"} this week${zone ? `, ${zone}` : ""}`}>
                  <div className="flex items-center gap-3" aria-hidden="true">
                    <span className="w-16 shrink-0 text-sm text-text-muted">{SHORT_LABELS[muscle]}</span>
                    <div className="h-2 flex-1 overflow-hidden rounded-full bg-white/[0.06]">
                      <div
                        className="h-full rounded-full bg-accent-text/80 transition-[width] duration-500"
                        style={{ width: `${sets > 0 ? Math.max(pct, 4) : 0}%` }}
                      />
                    </div>
                    <span className="num-display w-9 text-right text-base tabular-nums">{sets > 0 ? fmt(sets) : "0"}</span>
                  </div>
                  {zone && (
                    <div className="ml-[76px] mt-1" aria-hidden="true">
                      <StatusDot tone={ZONE_TONE[zone] ?? "neutral"}>{zone}</StatusDot>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      )}
    </Card>
  );
}
