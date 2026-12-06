"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { useAppStore } from "@/lib/store";
import { useProgress } from "@/components/use-progress";
import { badgeDef, badgeSeenId, type BadgeId, type BadgeProgress } from "@/lib/progress/badges";
import { getExerciseById } from "@/lib/exercises";
import { DEFAULT_WEIGHT_UNIT } from "@/lib/settings-logic";
import { cn } from "@/lib/utils";
import { AuthGuard } from "@/components/auth-guard";
import { PageTransition } from "@/components/page-transition";
import { Explainer } from "@/components/explainer";
import { SectionTitle, Sheet, Stat } from "@/components/ui";
import { BadgeArt, LevelShield, tierColor, tierName } from "@/components/badges/badge-art";
import { XpOrb } from "@/components/rewards/reward-art";
import { motion, useReducedMotion } from "framer-motion";
import { spring } from "@/lib/motion";

export default function BadgesPage() {
  return (
    <AuthGuard>
      <BadgesContent />
    </AuthGuard>
  );
}

/** "New" until the lifter opens the badge's detail at its current tier. */
const isNew = (b: BadgeProgress, opened: string[]) => b.tier > 0 && !opened.includes(badgeSeenId(b.id, b.tier));

function BadgesContent() {
  const profile = useAppStore((s) => s.profile);
  const customExercises = useAppStore((s) => s.customExercises);
  const opened = useAppStore((s) => s.progressSeen.opened);
  const markProgressSeen = useAppStore((s) => s.markProgressSeen);
  const progress = useProgress();
  const [openId, setOpenId] = useState<BadgeId | null>(null);

  const { badges, records, streak, xp } = progress;
  const earned = badges.filter((b) => b.tier > 0).length;
  const heaviest = records.heaviestLift;
  const unit = profile?.weightUnit ?? DEFAULT_WEIGHT_UNIT;
  const heaviestName = heaviest ? (customExercises.find((e) => e.id === heaviest.exerciseId) ?? getExerciseById(heaviest.exerciseId))?.name : undefined;
  const selected = badges.find((b) => b.id === openId);

  const open = (b: BadgeProgress) => {
    setOpenId(b.id);
    if (isNew(b, opened)) markProgressSeen("opened", [badgeSeenId(b.id, b.tier)]);
  };

  return (
    <PageTransition>
      <div className="px-4 pb-4 pt-6">
        <header className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-1">
            <Link href="/progress" aria-label="Back to Progress" className="-ml-2 flex h-11 w-11 items-center justify-center text-text-muted">
              <ChevronLeft size={22} aria-hidden="true" />
            </Link>
            <h1 className="text-[28px] font-normal tracking-[-0.02em]">Badges</h1>
          </div>
          <Explainer compact className="-mr-2">
            <p><strong className="text-foreground">Badges</strong> come from your training history, so a session logged anywhere counts. Most have tiers: bronze, silver, gold, then gem.</p>
            <p><strong className="text-foreground">Locked badges</strong> show how close you are. Tap any badge to see how to earn it.</p>
          </Explainer>
        </header>

        <section className="card-flat relative flex items-center gap-4 overflow-hidden px-4 py-4" aria-label={`Level ${xp.level}`}>
          <span aria-hidden="true" className="pointer-events-none absolute -left-8 -top-10 h-36 w-36 rounded-full bg-[#f5c542]/15 blur-3xl" />
          <LevelShield level={xp.level} size={72} glow className="relative" />
          <div className="relative min-w-0 flex-1">
            <p className="text-[15px] text-foreground">Level {xp.level}</p>
            <p className="mt-1 flex items-center gap-1 text-xs tabular-nums text-text-secondary"><XpOrb size={16} />{xp.total.toLocaleString()} XP</p>
            <p className="mt-1 text-xs text-text-muted">{earned} of {badges.length} badges earned</p>
          </div>
        </section>

        <section className="mt-8" aria-labelledby="records">
          <SectionTitle><span id="records">Personal records</span></SectionTitle>
          <div className="grid grid-cols-3 gap-2">
            <Stat value={streak.longest} label={streak.longest === 1 ? "Week, longest streak" : "Weeks, longest streak"} />
            <Stat value={xp.total.toLocaleString()} label="Total XP" />
            <Stat value={heaviest ? heaviest.weight : "-"} unit={heaviest ? unit : undefined}
              label={heaviest ? `Heaviest lift${heaviestName ? `, ${heaviestName}` : ""}` : "Heaviest lift"} />
          </div>
        </section>

        <section className="mt-8" aria-labelledby="badge-grid">
          <SectionTitle><span id="badge-grid">All badges</span></SectionTitle>
          <ul className="grid grid-cols-3 gap-2">
            {badges.map((b) => {
              const def = badgeDef(b.id);
              const fresh = isNew(b, opened);
              return (
                <li key={b.id}>
                  <button type="button" onClick={() => open(b)}
                    aria-label={`${def.name}, ${b.tier > 0 ? `tier ${b.tier} of ${b.tiers}` : "locked"}${fresh ? ", new" : ""}`}
                    className="card-flat relative flex w-full flex-col items-center px-2 pb-3 pt-4 text-center">
                    {fresh && <span className="new-tag absolute right-1.5 top-1.5 z-10">New</span>}
                    <BadgeArt id={b.id} tier={b.tier} size={76} glow />
                    <span className={cn("mt-2 line-clamp-2 text-xs", b.tier > 0 ? "text-foreground" : "text-text-muted")}>{def.name}</span>
                    {b.tier > 0 && <span className="mt-0.5 text-[10px]" style={{ color: tierColor(b.tier) }}>{tierName(b.tier)}</span>}
                    {b.next !== null && <TierBar badge={b} className="mt-2 w-full" />}
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      </div>

      <Sheet open={!!selected} onClose={() => setOpenId(null)} title={selected ? badgeDef(selected.id).name : undefined}>
        {selected && <BadgeDetail badge={selected} />}
      </Sheet>
    </PageTransition>
  );
}

function TierBar({ badge: b, className }: { badge: BadgeProgress; className?: string }) {
  // Coloured as the tier it fills toward.
  const color = tierColor(b.tier + 1);
  return (
    <div role="progressbar" aria-label="Progress to next tier" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(b.toNext * 100)}
      className={cn("h-1.5 overflow-hidden rounded-full bg-white/[0.08]", className)}>
      <div className="h-full rounded-full" style={{ width: `${Math.round(b.toNext * 100)}%`, background: color }} />
    </div>
  );
}

function BadgeDetail({ badge: b }: { badge: BadgeProgress }) {
  const reduce = useReducedMotion();
  const def = badgeDef(b.id);
  const target = b.next ?? def.thresholds[def.thresholds.length - 1];
  const unit = (n: number) => (n === 1 ? def.unit[0] : def.unit[1]);
  return (
    <div className="flex flex-col items-center pb-2 text-center">
      <motion.span initial={reduce ? false : { scale: 0.5, rotate: -10 }} animate={{ scale: 1, rotate: 0 }}
        transition={reduce ? { duration: 0 } : spring.bouncy}>
        <BadgeArt id={b.id} tier={b.tier} size={176} glow />
      </motion.span>
      <p className="mt-4 text-sm text-text-muted">
        {b.tier > 0 ? `${tierName(b.tier)}, tier ${b.tier} of ${b.tiers}` : `Locked, ${b.tiers === 1 ? "one tier" : `${b.tiers} tiers`}`}
      </p>
      <p className="mt-3 max-w-xs text-base text-foreground">{b.next === null ? "Every tier earned." : def.howToEarn(target)}</p>
      {b.next !== null && (
        <div className="mt-5 w-full max-w-xs">
          <TierBar badge={b} />
          <p className="mt-2 text-xs tabular-nums text-text-muted">{b.value} of {target} {unit(target)}</p>
        </div>
      )}
    </div>
  );
}
