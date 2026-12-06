"use client";

import { ALL_MUSCLE_GROUPS, type MuscleGroup } from "@/lib/store";
import { useEffectiveLandmarks } from "@/components/use-landmarks";
import type { weeklyVolume } from "@/lib/workout-stats";
import { getVolumeZoneLabel } from "@/lib/volume-calc";
import { Card, EmptyState, TONE_DOT, type Tone } from "@/components/ui";
import { EmberIcon } from "@/components/rewards/ember-icon";
import { cn } from "@/lib/utils";
import { useRouter } from "next/navigation";

const SHORT_LABELS: Record<MuscleGroup, string> = {
  Chest: "Chest",
  Back: "Back",
  Shoulders: "Shoulders",
  Biceps: "Biceps",
  Triceps: "Triceps",
  Quads: "Quads",
  Hamstrings: "Hamstrings",
  Glutes: "Glutes",
  Calves: "Calves",
  Abs: "Abs",
};

/** Zone label from getVolumeZoneLabel, in legend order, mapped to a tone. */
const ZONES: { label: string; tone: Tone }[] = [
  { label: "Too little", tone: "neutral" },
  { label: "Maintain", tone: "ok" },
  { label: "Growing", tone: "good" },
  { label: "Pushing it", tone: "warn" },
  { label: "Too much", tone: "bad" },
];
const toneOf = (zone: string | null): Tone | null => ZONES.find((z) => z.label === zone)?.tone ?? null;

const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

/**
 * Sets per muscle this week: one line per trained muscle, the bar colored by
 * where those sets land for that muscle. Untrained muscles collapse into one line.
 */
export function VolumeBars({ volume }: { volume: ReturnType<typeof weeklyVolume> }) {
  const landmarks = useEffectiveLandmarks();
  const router = useRouter();
  const { perMuscle, logged } = volume;
  const maxSets = Math.max(...Object.values(perMuscle), 1);

  if (logged === 0) {
    return (
      <EmptyState art={<EmberIcon name="progress" size={36} />} title="No sets yet" body="Finish a workout to see your sets."
        action={{ label: "Start a workout", onClick: () => router.push("/workout") }} />
    );
  }

  const rows = ALL_MUSCLE_GROUPS.map((muscle) => {
    const sets = perMuscle[muscle] || 0;
    const lm = landmarks?.[muscle];
    const zone = lm && sets > 0 ? getVolumeZoneLabel(sets, lm) : null;
    return { muscle, sets, zone, tone: toneOf(zone) };
  });
  const trained = rows.filter((r) => r.sets > 0);
  const untrained = rows.filter((r) => r.sets === 0);
  const zonesShown = ZONES.filter((z) => trained.some((r) => r.zone === z.label));

  return (
    <Card className="p-4">
      <ul className="space-y-3.5">
        {trained.map(({ muscle, sets, zone, tone }) => (
          <li
            key={muscle}
            aria-label={`${muscle}: ${fmt(sets)} ${sets === 1 ? "set" : "sets"} this week${zone ? `, ${zone}` : ""}`}
            title={zone ?? undefined}
            className="grid grid-cols-[4.5rem_1fr_2.25rem] items-center gap-3"
          >
            <span className="truncate text-sm text-text-muted" aria-hidden="true">{SHORT_LABELS[muscle]}</span>
            <span className="h-2 overflow-hidden rounded-full bg-white/[0.06]" aria-hidden="true">
              <span
                className={cn("block h-full rounded-full transition-[width] duration-500 ease-out", tone ? TONE_DOT[tone] : "bg-accent-text/80", tone === "neutral" && "bg-white/35")}
                style={{ width: `${Math.max((sets / maxSets) * 100, 4)}%` }}
              />
            </span>
            <span className="num-display text-right text-base tabular-nums" aria-hidden="true">{fmt(sets)}</span>
          </li>
        ))}
      </ul>

      {untrained.length > 0 && (
        <p className="mt-4 text-xs text-text-muted">
          Not trained yet: {untrained.map((r) => SHORT_LABELS[r.muscle]).join(", ")}
        </p>
      )}

      {zonesShown.length > 0 && (
        <ul className="mt-4 flex flex-wrap gap-x-4 gap-y-1.5 border-t border-border pt-3" aria-label="Bar colors">
          {zonesShown.map((z) => (
            <li key={z.label} className="inline-flex items-center gap-1.5 text-xs text-text-muted">
              <span className={cn("h-2 w-2 rounded-full", TONE_DOT[z.tone], z.tone === "neutral" && "bg-white/35")} aria-hidden="true" />
              {z.label}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
