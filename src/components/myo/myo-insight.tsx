"use client";

import { useEffect, useMemo, useRef } from "react";
import { useInView } from "framer-motion";
import { useAppStore } from "@/lib/store";
import { useNow } from "@/lib/use-now";
import { storeSnapshot } from "@/lib/review/snapshot";
import { myoInsight, type MyoInsight, type MyoSurface } from "@/lib/progress/myo-insights";
import { useProgress, endOfDay } from "@/components/use-progress";
import { MyoCard } from "@/components/trainer/trainer";

/**
 * Insights shown in this app session. They stay on screen until the app closes even though they are already marked
 * seen, so a card never vanishes or swaps under the lifter; next launch they are gone for good.
 */
const shownThisSession = new Set<string>();

/** The one Myo insight for a surface, or null. */
export function useMyoInsight(surface: MyoSurface): MyoInsight | null {
  const mesocycles = useAppStore((s) => s.mesocycles);
  const profile = useAppStore((s) => s.profile);
  const seen = useAppStore((s) => s.progressSeen.insights);
  const streak = useProgress().streak.current;
  const now = endOfDay(useNow());
  return useMemo(() => {
    const snapshot = storeSnapshot(useAppStore.getState());
    return myoInsight({ ...snapshot, mesocycles, profile }, now, surface, seen.filter((k) => !shownThisSession.has(k)), { streak });
  }, [mesocycles, profile, seen, streak, now, surface]);
}

/** Myo perched on a card with his one insight for this surface. Renders nothing when he has nothing worth saying. */
export function MyoInsightCard({ surface, className }: { surface: MyoSurface; className?: string }) {
  const insight = useMyoInsight(surface);
  const markProgressSeen = useAppStore((s) => s.markProgressSeen);
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { amount: 0.6 });
  const key = insight?.key;
  useEffect(() => {
    if (!key || !inView || shownThisSession.has(key)) return;
    shownThisSession.add(key);
    markProgressSeen("insights", [key]);
  }, [key, inView, markProgressSeen]);
  if (!insight) return null;
  return (
    <div ref={ref} className={className}>
      <MyoCard pose={insight.pose} size={52}>
        <p>{insight.line}</p>
      </MyoCard>
    </div>
  );
}
