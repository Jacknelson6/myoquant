"use client";

import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { useAppStore } from "@/lib/store";
import { useNow } from "@/lib/use-now";
import { dayBefore, hrvBaseline, LEVEL_WORDS, levelFor, localDay, type RecoveryDay } from "@/lib/training/recovery";
import type { RecoveryLevel } from "@/lib/training/types";
import { StatusDot, type Tone } from "@/components/ui";

const TONE: Record<RecoveryLevel, Tone> = { good: "good", normal: "neutral", low: "warn", very_low: "bad", none: "neutral" };

function hours(minutes: number): string {
  const h = Math.floor(minutes / 60), m = Math.round(minutes % 60);
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

/**
 * Today's Oura reading on Home in one row: readiness level and score, sleep, HRV against the lifter's own 14-day
 * average. Before Oura publishes today, the last night it has (labelled). A broken connection shows one fix-it row
 * instead. Nothing shows without a wearable. Oura data stays on the device side (it never reaches AI).
 */
export function RecoveryCard() {
  const recovery = useAppStore((s) => s.recovery);
  const now = useNow();
  const connection = recovery?.connection;
  if (!connection) return null;

  if (connection.status !== "connected") {
    return (
      <Link href="/settings" className="card flex min-h-[52px] items-center gap-3 px-4 py-3">
        <StatusDot tone="warn">{connection.status === "needs_reconnect" ? "Oura needs reconnecting" : "Oura isn't sharing data"}</StatusDot>
        <ChevronRight size={18} className="ml-auto shrink-0 text-text-muted" aria-hidden="true" />
      </Link>
    );
  }

  const today = localDay(now);
  const byDay = new Map((recovery.days ?? []).map((d) => [d.day, d]));
  const todays = byDay.get(today);
  const shown: RecoveryDay | undefined = todays ?? byDay.get(dayBefore(today, 1));
  if (!shown) return null;
  const hrvAvg = hrvBaseline(recovery.days ?? [], shown.day);
  const level = levelFor(shown, hrvAvg);
  const hrvDelta = typeof shown.hrvMs === "number" && hrvAvg ? Math.round(((shown.hrvMs - hrvAvg) / hrvAvg) * 100) : undefined;

  return (
    <Link href="/settings" className="card block px-4 py-3" aria-label={`Recovery ${LEVEL_WORDS[level]}`}>
      <div className="flex items-center gap-3">
        <StatusDot tone={TONE[level]}>
          Recovery {LEVEL_WORDS[level].toLowerCase()}
          {typeof shown.readinessScore === "number" && <span className="ml-1.5 font-mono tabular-nums text-text-muted">{shown.readinessScore}</span>}
        </StatusDot>
        {!todays && <span className="text-xs text-text-muted">last night</span>}
        <ChevronRight size={18} className="ml-auto shrink-0 text-text-muted" aria-hidden="true" />
      </div>
      <p className="mt-1 flex gap-3 font-mono text-xs tabular-nums text-text-muted">
        {typeof shown.sleepMinutes === "number" && <span>Sleep {hours(shown.sleepMinutes)}</span>}
        {typeof shown.hrvMs === "number" && (
          <span>HRV {Math.round(shown.hrvMs)} ms{hrvDelta !== undefined && hrvDelta !== 0 ? ` (${hrvDelta > 0 ? "+" : ""}${hrvDelta}%)` : ""}</span>
        )}
        {typeof shown.restingHr === "number" && <span>RHR {Math.round(shown.restingHr)}</span>}
      </p>
    </Link>
  );
}
