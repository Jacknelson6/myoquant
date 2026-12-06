"use client";

import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { motion, useReducedMotion } from "framer-motion";
import { PASS_RULE } from "@/lib/progress/engine";
import { useProgress } from "@/components/use-progress";
import { perfectWeeksLine } from "@/lib/home-summary";
import { AuthGuard } from "@/components/auth-guard";
import { PageTransition } from "@/components/page-transition";
import { Explainer } from "@/components/explainer";
import { SectionTitle, Stat } from "@/components/ui";
import { StreakCalendar, streakSentence } from "@/components/streak/streak-calendar";
import { PassToken, StreakFlame } from "@/components/rewards/reward-art";
import { spring } from "@/lib/motion";
import { cn } from "@/lib/utils";

export default function StreakPage() {
  return (
    <AuthGuard>
      <StreakContent />
    </AuthGuard>
  );
}

function StreakContent() {
  const { streak } = useProgress();
  const reduce = useReducedMotion() ?? false;
  const lit = streak.current > 0;

  return (
    <PageTransition>
      <div className="px-4 pb-4 pt-6">
        <header className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-1">
            <Link href="/dashboard" aria-label="Back to Home" className="-ml-2 flex h-11 w-11 items-center justify-center text-text-muted">
              <ChevronLeft size={22} aria-hidden="true" />
            </Link>
            <h1 className="text-[28px] font-normal tracking-[-0.02em]">Streak</h1>
          </div>
          <Explainer compact className="-mr-2">
            <p><strong className="text-foreground">A week counts</strong> once you finish every session planned for it. Rest days never matter, and the week you are in never breaks anything.</p>
            <p><strong className="text-foreground">A pass</strong> covers a week you miss so your streak keeps going. You earn one for every {PASS_RULE.perfectWeeks} perfect weeks and can hold up to {PASS_RULE.max}. Passes are used automatically and are never bought.</p>
          </Explainer>
        </header>

        <section className="card-flat relative flex flex-col items-center overflow-hidden px-4 pb-5 pt-6 text-center" aria-label="Current streak">
          <span aria-hidden="true" className={cn("pointer-events-none absolute left-1/2 top-0 h-56 w-56 -translate-x-1/2 -translate-y-1/4 rounded-full blur-3xl",
            lit ? "bg-[#f97316]/30" : "bg-white/[0.05]")} />
          <motion.span className="relative" initial={reduce ? false : { scale: 0.4, y: 16 }} animate={{ scale: 1, y: 0 }}
            transition={reduce ? { duration: 0 } : spring.bouncy}>
            <StreakFlame current={streak.current} size={132} live />
          </motion.span>
          <span className={cn("relative num-display text-[64px] leading-none", lit ? "text-foreground" : "text-text-muted")}
            style={lit ? { textShadow: "0 0 24px rgba(249,115,22,0.45)" } : undefined}>{streak.current}</span>
          <span className="relative mt-1 text-sm text-text-muted">week streak</span>
          <ol className="relative mt-5 flex gap-2.5" aria-label="This week">
            {streak.weekDots.map((d, i) => (
              <li key={d.date} className="flex flex-col items-center gap-1.5"
                aria-label={`${new Date(d.date).toLocaleDateString(undefined, { weekday: "long" })}${d.trained ? ", trained" : ""}`}>
                <span aria-hidden="true" className="text-[10px] text-text-muted">{new Date(d.date).toLocaleDateString(undefined, { weekday: "narrow" })}</span>
                <span className={cn("relative h-6 w-6 rounded-full bg-white/[0.08]", d.isToday && "ring-2 ring-white/40 ring-offset-2 ring-offset-surface")}>
                  {d.trained && (
                    <motion.span className="absolute inset-0 rounded-full bg-gradient-to-b from-[#fde047] to-[#f97316] shadow-[0_0_10px_rgba(249,115,22,0.6)]"
                      initial={reduce ? false : { scale: 0 }} animate={{ scale: 1 }}
                      transition={reduce ? { duration: 0 } : { ...spring.bouncy, delay: 0.25 + i * 0.06 }} />
                  )}
                </span>
              </li>
            ))}
          </ol>
          <p className="relative mt-5 max-w-xs text-sm text-text-secondary">{streakSentence(streak)}</p>
        </section>

        <div className="mt-3 grid grid-cols-3 gap-2">
          <Stat value={streak.longest} label="Longest" />
          <Stat value={<span className="inline-flex items-center gap-1.5"><PassToken size={24} className={streak.passes === 0 ? "opacity-40 grayscale" : undefined} />{streak.passes}</span>}
            label={streak.passes === 1 ? "Pass" : "Passes"} />
          <Stat value={`${streak.towardPass}/${PASS_RULE.perfectWeeks}`} label="To next pass" />
        </div>

        <section className="mt-8" aria-labelledby="streak-weeks">
          <SectionTitle>
            <span id="streak-weeks">Your weeks</span>
          </SectionTitle>
          <StreakCalendar weeks={streak.weeks} />
          <p className="mt-3 text-xs text-text-muted">{perfectWeeksLine(streak.weeks.filter((w) => w.status === "perfect").length)}</p>
        </section>
      </div>
    </PageTransition>
  );
}
