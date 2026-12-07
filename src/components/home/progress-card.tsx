"use client";

import Link from "next/link";
import type { Progress } from "@/lib/progress/engine";
import { plural } from "@/lib/home-summary";
import { cn } from "@/lib/utils";
import { LevelShield } from "@/components/badges/badge-art";
import { LevelBar, StreakFlame } from "@/components/rewards/reward-art";
import { WeekRow } from "@/components/streak/week-row";

/**
 * Level and streak on Home, drawn like a health metric: the level shield over a real level bar with the exact XP
 * ("250 / 500 XP"), and the day streak as a big number beside the flame, with this week's days under it so the streak
 * and the days that make it read as one thing.
 */
export function ProgressCard({ progress }: { progress: Progress }) {
  const { streak, xp } = progress;
  const lit = streak.current > 0;
  const size = xp.intoLevel + xp.toNextLevel;
  return (
    <Link href="/streak" className="card block overflow-hidden px-4 py-3.5" aria-label="Streak and level, open streak page">
      {lit && <span aria-hidden="true" className="pointer-events-none absolute -right-10 -top-12 h-32 w-32 rounded-full bg-ember/10 blur-3xl" />}
      <div className="relative flex items-center gap-3.5">
        <LevelShield level={xp.level} size={44} />
        <div className="min-w-0 flex-1">
          <span className="block text-base text-foreground">Level {xp.level}</span>
          <LevelBar toXp={xp.intoLevel} fromXp={0} size={size} delay={0.15} label={`Level ${xp.level} progress`} className="mt-2" />
        </div>
        <div className="flex shrink-0 items-center gap-2 border-l border-border pl-3.5" aria-label={`${plural(streak.current, "day")} streak`}>
          <StreakFlame current={streak.current} size={28} live />
          <span aria-hidden="true" className="flex flex-col">
            <span className={cn("font-mono text-title font-light leading-none tracking-[-0.03em] tabular-nums", lit ? "text-foreground" : "text-text-muted")}>{streak.current}</span>
            <span className="mt-1 text-3xs text-text-muted">day streak</span>
          </span>
        </div>
      </div>
      <WeekRow dots={streak.weekDots} caption={false} fill className="relative mt-3.5 border-t border-border pt-3.5" />
    </Link>
  );
}
