"use client";

import { useState } from "react";
import { ChevronRight } from "lucide-react";
import { Sheet, StatusDot, type Tone } from "@/components/ui";
import type { MuscleVolumeRow, VolumeStatus } from "@/lib/training/draft";
import { plural } from "./labels";

export const VOLUME_STATUS: Record<VolumeStatus, { tone: Tone; label: string }> = {
  missing: { tone: "bad", label: "No exercises" },
  capped: { tone: "warn", label: "Needs another exercise" },
  low: { tone: "warn", label: "Low" },
  good: { tone: "good", label: "On target" },
  high: { tone: "warn", label: "High" },
  over: { tone: "bad", label: "Too much" },
};

/**
 * Live sets per muscle while building: what Ember will program each week, updating as muscles and exercises change.
 * Tap it for the full list: week 1, the hardest week, and days a week.
 */
export function VolumeStrip({ rows }: { rows: MuscleVolumeRow[] }) {
  const [open, setOpen] = useState(false);
  if (rows.length === 0) return null;
  const flagged = rows.filter((r) => r.status && r.status !== "good").length;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-label={`Weekly sets per muscle${flagged ? `, ${plural(flagged, "muscle")} to check` : ""}`}
        className="sticky top-0 z-10 -mx-4 mb-4 flex w-[calc(100%+2rem)] items-center gap-2 border-b border-white/[0.06] bg-background/95 px-4 py-2.5 backdrop-blur"
      >
        <span className="flex min-w-0 flex-1 gap-3 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {rows.map((r) => (
            <span key={r.muscle} className="flex shrink-0 items-center gap-1.5 text-xs">
              {r.status && <StatusDot tone={VOLUME_STATUS[r.status].tone} className="normal-case tracking-normal"><span className="sr-only">{VOLUME_STATUS[r.status].label}</span></StatusDot>}
              <span className="text-text-muted">{r.muscle}</span>
              <span className="tabular-nums text-foreground">{r.startSets}</span>
            </span>
          ))}
        </span>
        <ChevronRight size={16} className="shrink-0 text-text-muted" aria-hidden="true" />
      </button>

      <Sheet open={open} onClose={() => setOpen(false)} title="Sets per week, week 1">
        <ul className="divide-y divide-white/[0.06]">
          {rows.map((r) => (
            <li key={r.muscle} className="flex items-center gap-3 py-3">
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium">{r.muscle}</span>
                <span className="block text-xs text-text-muted">
                  {r.days === 0 ? "Add an exercise for it" : `${plural(r.days, "day")} a week · up to ${r.peakSets}`}
                </span>
              </span>
              <span className="flex shrink-0 flex-col items-end gap-1">
                <span className="text-base tabular-nums">{plural(r.startSets, "set")}</span>
                {r.status && (
                  <StatusDot tone={VOLUME_STATUS[r.status].tone} className="normal-case tracking-normal">{VOLUME_STATUS[r.status].label}</StatusDot>
                )}
              </span>
            </li>
          ))}
        </ul>
      </Sheet>
    </>
  );
}
