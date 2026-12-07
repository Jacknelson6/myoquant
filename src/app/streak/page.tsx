"use client";

import { useState } from "react";
import Link from "next/link";
import { Check, ChevronLeft, ChevronRight } from "lucide-react";
import { motion, useReducedMotion } from "framer-motion";
import { PASS_RULE, type Progress, type WeekDot } from "@/lib/progress/engine";
import { useProgress } from "@/components/use-progress";
import { AuthGuard } from "@/components/auth-guard";
import { PageTransition } from "@/components/page-transition";
import { Explainer } from "@/components/explainer";
import { SectionTitle, Sheet } from "@/components/ui";
import { StreakCalendar } from "@/components/streak/streak-calendar";
import { EmberIcon } from "@/components/rewards/ember-icon";
import { plural } from "@/lib/home-summary";
import { spring } from "@/lib/motion";
import { DAY_STATE_LABEL } from "@/lib/progress/day-labels";
import { cn } from "@/lib/utils";

type Streak = Progress["streak"];

const LETTERS = ["M", "T", "W", "T", "F", "S", "S"];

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

  return (
    <PageTransition>
      <div className="px-4 pb-4 pt-6">
        <header className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-1">
            <Link href="/dashboard" aria-label="Back to Home" className="-ml-2 flex h-11 w-11 items-center justify-center text-text-muted">
              <ChevronLeft size={22} aria-hidden="true" />
            </Link>
            <h1 className="flex items-center gap-2 text-title font-normal tracking-[-0.02em]"><EmberIcon name="streak" size={30} />Streak</h1>
          </div>
          <Explainer compact className="-mr-2">
            <p><strong className="text-foreground">Train or do the rest day check-in every day to grow your streak.</strong> Once you set training days, train on those and rest on the others. A workout on a rest day is a bonus day and counts too. Until you set them, a day is a training day only when your week can&apos;t spare it.</p>
            <p><strong className="text-foreground">A day off</strong> is a training day you skip with a reason: sore, sick, too tired or busy. It won&apos;t add to your streak or break it.</p>
            <p><strong className="text-foreground">A missed day</strong> (a training day with nothing logged, or a rest day with no check-in) holds your streak without adding. Only a whole week with no workouts, check-ins or days off ends it. Today never counts against you.</p>
            <p><strong className="text-foreground">A streak save</strong> covers a missed day, so it still adds to your streak. You earn one every {PASS_RULE.days} streak days and can hold {PASS_RULE.max}. Saves are used automatically.</p>
          </Explainer>
        </header>

        <Hero streak={streak} reduce={reduce} />

        <section className="mt-6" aria-labelledby="streak-week">
          <SectionTitle action={<WeekCount dots={streak.weekDots} />}><span id="streak-week">This week</span></SectionTitle>
          <WeekStrip dots={streak.weekDots} reduce={reduce} />
        </section>

        <section className="mt-6" aria-labelledby="streak-calendar">
          <SectionTitle><span id="streak-calendar">Calendar</span></SectionTitle>
          <StreakCalendar streak={streak} />
        </section>

        <SavesRow passes={streak.passes} reduce={reduce} />
      </div>
    </PageTransition>
  );
}

/** The streak number huge beside the ember flame, "day streak", and the best streak only when it beats this one. */
function Hero({ streak, reduce }: { streak: Streak; reduce: boolean }) {
  const lit = streak.current > 0;
  return (
    <section className="card relative overflow-hidden px-5 pb-5 pt-6" aria-label={`${streak.current} day streak`}>
      <span aria-hidden="true" className={cn("pointer-events-none absolute -right-10 -top-16 h-64 w-64 rounded-full blur-3xl",
        lit ? "bg-ember/20" : "bg-white/[0.04]")} />
      <div className="relative flex items-center justify-between gap-3">
        <div className="min-w-0">
          <motion.p className={cn("text-hero font-semibold leading-[0.85] tracking-[-0.05em] tabular-nums", lit ? "text-ember" : "text-text-muted")}
            initial={reduce ? false : { y: 12, opacity: 0 }} animate={{ y: 0, opacity: 1 }}
            transition={reduce ? { duration: 0 } : { ...spring.bouncy, delay: 0.1 }}>
            {streak.current}
          </motion.p>
          <p className="mt-3 text-2xl font-semibold leading-tight tracking-[-0.01em]">day streak{lit ? "!" : ""}</p>
          {streak.longest > streak.current && (
            <p className="mt-3 inline-flex items-center rounded-full bg-white/[0.06] px-3 py-1 text-sm text-text-muted">
              Best&nbsp;<span className="tabular-nums text-foreground">{streak.longest}</span>
            </p>
          )}
        </div>
        <motion.span className="shrink-0" style={{ originY: 1 }}
          initial={reduce ? false : { scale: 0.85, rotate: -6, opacity: 0 }}
          animate={lit && !reduce ? { scale: [1, 1.03, 1], rotate: 0, opacity: 1 } : { scale: 1, rotate: 0, opacity: 1 }}
          transition={reduce ? { duration: 0 } : lit
            ? { scale: { duration: 3.2, repeat: Infinity, ease: "easeInOut", delay: 0.8 }, default: { duration: 0.8, ease: [0.16, 1, 0.3, 1] } }
            : { duration: 0.8, ease: [0.16, 1, 0.3, 1] }}>
          <EmberIcon name="streak" size={128} dim={!lit} />
        </motion.span>
      </div>
    </section>
  );
}

/** Sessions trained so far this week. */
function WeekCount({ dots }: { dots: WeekDot[] }) {
  const n = dots.filter((d) => d.trained).length;
  return <span className="pb-0.5 text-sm text-text-muted">{plural(n, "session")}</span>;
}

/**
 * This week, Monday to Sunday: a lit flame for each day trained, an ember check for a checked-in rest day, a dim dot
 * for a rest day before the daily rule or before the streak, an ember
 * ring for a saved day, an open circle for a miss, a dashed ring for a training day still planned. Today is ringed.
 */
function WeekStrip({ dots, reduce }: { dots: WeekDot[]; reduce: boolean }) {
  const todayIndex = dots.findIndex((d) => d.isToday);
  return (
    <ol className="card grid grid-cols-7 px-2 py-4" aria-label="This week">
      {dots.map((d, i) => {
        const future = todayIndex >= 0 && i > todayIndex;
        const state = d.trained ? "trained" : d.state;
        const day = new Date(d.date).toLocaleDateString("en-US", { weekday: "long" });
        const label = future && state === "rest" ? day : `${day}, ${DAY_STATE_LABEL[state]}`;
        return (
          <li key={d.date} className="flex flex-col items-center gap-2" aria-label={`${label}${d.isToday ? ", today" : ""}`}>
            <motion.span aria-hidden="true"
              className={cn("flex h-10 w-10 items-center justify-center rounded-full",
                state === "trained" && "bg-ember/15 ring-1 ring-ember/40 shadow-[0_0_12px_var(--color-ember-glow)]",
                state === "checkedIn" && "bg-ember/10 ring-1 ring-ember/40",
                state === "passed" && "border-2 border-ember",
                state === "missed" && "border border-white/30",
                state === "planned" && "border border-dashed border-white/30",
                state === "rest" && (future ? "border border-white/10" : "bg-white/[0.04]"),
                d.isToday && "ring-2 ring-foreground/70 ring-offset-2 ring-offset-[#141518]")}
              initial={reduce ? false : { scale: 0.7, opacity: 0 }} animate={{ scale: 1, opacity: 1 }}
              transition={reduce ? { duration: 0 } : { ...spring.bouncy, delay: 0.15 + i * 0.04 }}>
              {state === "trained" && <EmberIcon name="streak" size={26} />}
              {state === "checkedIn" && <Check size={18} strokeWidth={2.5} className="text-ember" />}
              {state === "passed" && <EmberIcon name="pass" size={24} />}
              {state === "rest" && !future && <span className="h-1.5 w-1.5 rounded-full bg-white/25" />}
            </motion.span>
            <span aria-hidden="true" className={cn("font-mono text-3xs", d.isToday ? "text-foreground" : "text-text-muted")}>{LETTERS[i]}</span>
          </li>
        );
      })}
    </ol>
  );
}

/** One row: the saves held as round tokens and a count. Tapping opens a small sheet that says what a save does. */
function SavesRow({ passes, reduce }: { passes: number; reduce: boolean }) {
  const [open, setOpen] = useState(false);
  const label = passes > 0 ? `${plural(passes, "streak save")} ready` : "No streak saves yet";
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}
        className="card mt-6 flex w-full items-center gap-3 px-4 py-3.5 text-left transition-transform duration-150 ease-out active:scale-[0.98]">
        <span className="flex shrink-0 gap-1.5" aria-hidden="true">
          {Array.from({ length: PASS_RULE.max }, (_, i) => i < passes ? (
            <motion.span key={i} className="flex h-10 w-10 items-center justify-center rounded-full bg-ember/10 ring-1 ring-ember/40 shadow-[0_0_12px_var(--color-ember-glow)]"
              initial={reduce ? false : { scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }}
              transition={reduce ? { duration: 0 } : { ...spring.bouncy, delay: 0.3 + i * 0.08 }}>
              <EmberIcon name="pass" size={32} />
            </motion.span>
          ) : (
            <span key={i} className="h-10 w-10 rounded-full border-2 border-dashed border-white/15" />
          ))}
        </span>
        <span className="min-w-0 flex-1 text-base font-semibold">{label}</span>
        <ChevronRight size={18} className="shrink-0 text-text-muted" aria-hidden="true" />
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Streak saves">
        <p className="text-sm text-text-muted">
          A save covers a missed day so it still adds to your streak, and you earn one every {PASS_RULE.days} streak days, up to {PASS_RULE.max}.
        </p>
      </Sheet>
    </>
  );
}
