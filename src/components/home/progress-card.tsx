"use client";

import Link from "next/link";
import { motion, useReducedMotion } from "framer-motion";
import type { Progress } from "@/lib/progress/engine";
import { unlockLabel } from "@/lib/progress/unlocks";
import { levelFraction } from "@/lib/progress/art";
import { plural } from "@/lib/home-summary";
import { spring } from "@/lib/motion";
import { cn } from "@/lib/utils";
import { LevelShield } from "@/components/badges/badge-art";
import { StreakFlame, UnlockChest, XpOrb } from "@/components/rewards/reward-art";

/**
 * The game HUD on Home: the level shield with its bar and XP to go, the streak flame with its count, and the next
 * unlock. The week dots sit just below on Home.
 */
export function ProgressCard({ progress }: { progress: Progress }) {
  const reduce = useReducedMotion();
  const { streak, xp, unlocks } = progress;
  const pct = Math.round(levelFraction(xp) * 100);
  const lit = streak.current > 0;
  return (
    <Link href="/streak" className="card-flat relative block overflow-hidden px-4 py-3.5" aria-label="Streak and level, open streak page">
      <span aria-hidden="true" className="pointer-events-none absolute -left-10 -top-12 h-36 w-36 rounded-full bg-teal/20 blur-3xl" />
      {lit && <span aria-hidden="true" className="pointer-events-none absolute -right-8 -top-10 h-32 w-32 rounded-full bg-[#f97316]/20 blur-3xl" />}
      <div className="relative flex items-center gap-3">
        <motion.span initial={reduce ? false : { scale: 0.6, rotate: -10 }} animate={{ scale: 1, rotate: 0 }}
          transition={reduce ? { duration: 0 } : spring.bouncy}>
          <LevelShield level={xp.level} size={56} />
        </motion.span>
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-[15px] text-foreground">Level {xp.level}</span>
            <span className="flex items-center gap-1 text-xs tabular-nums text-text-secondary">
              <XpOrb size={16} />
              {xp.toNextLevel.toLocaleString()} XP to go
            </span>
          </div>
          <div
            role="progressbar"
            aria-label={`Level ${xp.level} progress`}
            aria-valuemin={0}
            aria-valuemax={xp.intoLevel + xp.toNextLevel}
            aria-valuenow={xp.intoLevel}
            className="mt-2 h-3 overflow-hidden rounded-full bg-white/[0.08] shadow-[inset_0_1px_2px_rgba(0,0,0,0.4)]"
          >
            <motion.div
              className="h-full rounded-full bg-gradient-to-r from-teal to-[#5eead4] shadow-[0_0_10px_rgba(20,184,166,0.55)]"
              initial={reduce ? false : { width: 0 }}
              animate={{ width: `${pct}%` }}
              transition={reduce ? { duration: 0 } : { ...spring.gentle, delay: 0.15 }}
            />
          </div>
        </div>
        <div className="flex shrink-0 flex-col items-center border-l border-white/[0.08] pl-3" aria-label={`${plural(streak.current, "week")} streak`}>
          <StreakFlame current={streak.current} size={34} live />
          <span aria-hidden="true" className={cn("num-display -mt-0.5 text-[22px] leading-none", lit ? "text-foreground" : "text-text-muted")}>{streak.current}</span>
          <span aria-hidden="true" className="mt-0.5 text-[10px] text-text-muted">week streak</span>
        </div>
      </div>
      {unlocks.next && (
        <span className="relative mt-2.5 flex items-center gap-2 border-t border-white/[0.06] pt-2.5 text-xs text-text-muted">
          <UnlockChest size={22} />
          <span className="truncate">Next unlock: {unlockLabel(unlocks.next.unlock)} at level {unlocks.next.unlock.level}</span>
        </span>
      )}
    </Link>
  );
}
