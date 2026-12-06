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
import { BadgeArt, LevelShield, tierName } from "@/components/badges/badge-art";
import { LevelBar } from "@/components/rewards/reward-art";
import { bandGlow, REWARD_ACCENT, tint } from "@/lib/progress/art";
import { motion, useReducedMotion } from "framer-motion";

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
            <h1 className="text-title font-normal tracking-[-0.02em]">Badges</h1>
          </div>
          <Explainer compact className="-mr-2">
            <p><strong className="text-foreground">Badges</strong> come from your training history, so a session logged anywhere counts. Most have tiers: bronze, silver, gold, then gem.</p>
            <p><strong className="text-foreground">Locked badges</strong> show how close you are. Tap any badge to see how to earn it.</p>
          </Explainer>
        </header>

        <section className="card-flat relative flex items-center gap-4 overflow-hidden px-4 py-4" aria-label={`Level ${xp.level}`}>
          <span aria-hidden="true" className="pointer-events-none absolute -left-8 -top-10 h-36 w-36 rounded-full blur-3xl" style={{ background: tint(REWARD_ACCENT, bandGlow(xp.level) / 2) }} />
          <LevelShield level={xp.level} size={60} className="relative" />
          <div className="relative min-w-0 flex-1">
            <p className="text-base text-foreground">Level {xp.level}</p>
            <LevelBar fromXp={0} toXp={xp.intoLevel} size={xp.intoLevel + xp.toNextLevel} label={`Level ${xp.level} progress`} className="mt-2" />
            <p className="mt-1.5 text-xs text-text-muted">{earned} of {badges.length} badges earned</p>
          </div>
        </section>

        <section className="mt-8" aria-labelledby="records">
          <SectionTitle><span id="records">Personal records</span></SectionTitle>
          <div className="grid grid-cols-3 gap-2">
            <Stat value={streak.longest} label={streak.longest === 1 ? "Day, longest streak" : "Days, longest streak"} />
            <Stat value={xp.total.toLocaleString()} label="Total XP" />
            <Stat value={heaviest ? heaviest.weight : "-"} unit={heaviest ? unit : undefined}
              label={heaviest ? `Heaviest lift${heaviestName ? `, ${heaviestName}` : ""}` : "Heaviest lift"} />
          </div>
        </section>

        <section className="mt-8" aria-labelledby="badge-grid">
          <SectionTitle><span id="badge-grid">All badges</span></SectionTitle>
          <ul className="grid auto-rows-fr grid-cols-3 gap-2">
            {badges.map((b) => {
              const def = badgeDef(b.id);
              const fresh = isNew(b, opened);
              return (
                <li key={b.id}>
                  <button type="button" onClick={() => open(b)}
                    aria-label={`${def.name}, ${b.tier > 0 ? `tier ${b.tier} of ${b.tiers}` : "locked"}${fresh ? ", new" : ""}`}
                    className="card-flat relative flex h-full w-full flex-col items-center px-2 pb-3 pt-4 text-center">
                    {fresh && <span className="new-tag absolute right-1.5 top-1.5 z-10">New</span>}
                    <BadgeArt id={b.id} tier={b.tier} size={76} glow />
                    <span className={cn("mt-2 line-clamp-2 text-xs", b.tier > 0 ? "text-foreground" : "text-text-muted")}>{def.name}</span>
                    {b.tier > 0 && <span className="mt-0.5 font-mono text-3xs uppercase tracking-[0.12em] text-text-muted">{tierName(b.tier)}</span>}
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

  return (
    <div role="progressbar" aria-label="Progress to next tier" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(b.toNext * 100)}
      className={cn("h-0.5 overflow-hidden rounded-full bg-border", className)}>
      <div className="h-full rounded-full bg-ember" style={{ width: `${Math.round(b.toNext * 100)}%` }} />
    </div>
  );
}

/**
 * One badge, swipeable through every tier: earned tiers in full colour, the next tier and beyond as a dark silhouette
 * so the lifter can see what is coming. Opens on the next tier to earn (or the top tier once all are earned).
 */
function BadgeDetail({ badge: b }: { badge: BadgeProgress }) {
  const reduce = useReducedMotion();
  const def = badgeDef(b.id);
  const unit = (n: number) => (n === 1 ? def.unit[0] : def.unit[1]);
  const tiers = Array.from({ length: b.tiers }, (_, i) => i + 1);
  const start = Math.min(b.tier + 1, b.tiers);
  const [index, setIndex] = useState(start - 1);
  const scrollTo = (el: HTMLDivElement | null) => {
    // Land on the starting tier once, without animating.
    if (el && !el.dataset.placed) {
      el.scrollLeft = (start - 1) * el.clientWidth;
      el.dataset.placed = "1";
    }
  };
  const t = tiers[index];
  const earned = t <= b.tier;
  const isNext = t === b.tier + 1;
  const target = def.thresholds[t - 1];
  return (
    <div className="flex flex-col items-center pb-2 text-center">
      <div
        ref={scrollTo}
        onScroll={(e) => setIndex(Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth))}
        className="flex w-full snap-x snap-mandatory overflow-x-auto overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        aria-label={`${def.name} tiers`}
      >
        {tiers.map((tier) => {
          const lit = tier <= b.tier;
          return (
            <div key={tier} className="flex w-full shrink-0 snap-center justify-center py-2" aria-label={`${tierName(tier)}${lit ? ", earned" : ", locked"}`}>
              <motion.span initial={reduce ? false : { scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }}
                transition={reduce ? { duration: 0 } : { duration: 0.6, ease: [0.16, 1, 0.3, 1] }}
                style={lit ? undefined : { filter: "brightness(0) saturate(0)", opacity: 0.55 }}>
                <BadgeArt id={b.id} tier={tier} size={176} glow={lit} />
              </motion.span>
            </div>
          );
        })}
      </div>
      {tiers.length > 1 && (
        <div className="mt-2 flex gap-1.5" aria-hidden="true">
          {tiers.map((tier, i) => (
            <span key={tier} className={cn("h-1.5 rounded-full transition-all duration-200", i === index ? "w-4 bg-foreground" : "w-1.5 bg-white/25")} />
          ))}
        </div>
      )}
      <p className="mt-4 text-sm text-text-muted">{tierName(t)}{earned ? ", earned" : ""}</p>
      <p className="mt-2 max-w-xs text-base text-foreground">{earned ? def.earnedLine(target) : def.howToEarn(target)}</p>
      {isNext && (
        <div className="mt-5 w-full max-w-xs text-left">
          <div className="mb-2 flex items-baseline justify-between text-sm">
            <span className="text-foreground">Until {tierName(t)}</span>
            <span className="tabular-nums text-text-muted">{b.value} / {target} {unit(target)}</span>
          </div>
          <TierBar badge={b} className="h-2.5 bg-white/[0.08]" />
        </div>
      )}
    </div>
  );
}
