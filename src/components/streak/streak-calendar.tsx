"use client";

import { useMemo, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { Progress } from "@/lib/progress/engine";
import { EmberIcon } from "@/components/rewards/ember-icon";
import { useNow } from "@/lib/use-now";
import { DAY_STATE_LABEL } from "@/lib/progress/day-labels";
import { cn } from "@/lib/utils";

type Streak = Progress["streak"];

/** How one calendar day reads: in the streak (trained, checked in or held), missed, covered by a pass, a day off, or still planned. */
type DayMark = "trained" | "checkedIn" | "streak" | "passed" | "missed" | "planned" | "excused";

const LETTERS = ["M", "T", "W", "T", "F", "S", "S"];

const MARK_LABEL: Record<DayMark, string> = {
  trained: DAY_STATE_LABEL.trained, checkedIn: DAY_STATE_LABEL.checkedIn, passed: DAY_STATE_LABEL.passed,
  missed: DAY_STATE_LABEL.missed, planned: DAY_STATE_LABEL.planned, streak: "streak day", excused: DAY_STATE_LABEL.excused,
};

const dayStart = (t: number) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
const addDays = (t: number, n: number) => { const d = new Date(t); d.setDate(d.getDate() + n); return d.getTime(); };
const monthStart = (t: number, offset = 0) => { const d = new Date(t); d.setDate(1); d.setHours(0, 0, 0, 0); d.setMonth(d.getMonth() + offset); return d.getTime(); };

/**
 * Day marks for the calendar from what the streak knows: the current run (counted back from today once trained,
 * else yesterday, stepping over pass-covered days), this week's dots for exact states, and the last trained day.
 */
function dayMarks(streak: Streak, today: number): Map<number, DayMark> {
  const marks = new Map<number, DayMark>();
  const known = new Map(streak.weekDots.map((d) => [dayStart(d.date), d]));
  const todayCounts = (known.get(today)?.trained ?? false) || known.get(today)?.state === "checkedIn";
  let day = todayCounts ? today : addDays(today, -1);
  for (let left = streak.current, guard = 0; left > 0 && guard < 2000; guard++, day = addDays(day, -1)) {
    if (known.get(day)?.state === "passed") { marks.set(day, "passed"); continue; }
    // A logged day off neither adds nor breaks, so the run steps over it.
    if (known.get(day)?.state === "excused") { marks.set(day, "excused"); continue; }
    marks.set(day, "streak");
    left--;
  }
  for (const [date, d] of known) {
    if (d.state === "trained" || d.state === "bonus" || d.trained) marks.set(date, "trained");
    else if (d.state === "checkedIn" || d.state === "missed" || d.state === "passed" || d.state === "planned" || d.state === "excused") marks.set(date, d.state);
  }
  if (streak.lastTrained != null) marks.set(dayStart(streak.lastTrained), "trained");
  return marks;
}

const inRun = (m: DayMark | undefined) => m === "trained" || m === "checkedIn" || m === "streak" || m === "passed";

/**
 * The streak as a month calendar: streak days sit on one ember band so a run reads at a glance, a trained day shows a
 * lit ember flame, a missed day is an open circle, a day off carries a small dot, a saved day is an ember ring and
 * today carries a ring.
 */
export function StreakCalendar({ streak }: { streak: Streak }) {
  const reduce = useReducedMotion() ?? false;
  const today = dayStart(useNow().getTime());
  const marks = useMemo(() => dayMarks(streak, today), [streak, today]);
  const firstMonth = monthStart(streak.weeks[0]?.start ?? today);
  const [offset, setOffset] = useState(0);
  const shown = monthStart(today, offset);
  const canBack = shown > firstMonth;
  const canForward = offset < 0;

  const d = new Date(shown);
  const lead = (d.getDay() + 6) % 7;
  const count = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  const cells: (number | null)[] = [...Array<null>(lead).fill(null), ...Array.from({ length: count }, (_, i) => addDays(shown, i))];
  const title = d.toLocaleDateString("en-US", { month: "long", year: "numeric" });

  return (
    <div className="card px-3 pb-4 pt-2">
      <div className="flex items-center justify-between">
        <button type="button" onClick={() => setOffset((o) => o - 1)} disabled={!canBack} aria-label="Previous month"
          className="flex h-11 w-11 items-center justify-center text-text-muted disabled:opacity-25">
          <ChevronLeft size={20} aria-hidden="true" />
        </button>
        <h3 className="text-base font-medium" aria-live="polite">{title}</h3>
        <button type="button" onClick={() => setOffset((o) => o + 1)} disabled={!canForward} aria-label="Next month"
          className="flex h-11 w-11 items-center justify-center text-text-muted disabled:opacity-25">
          <ChevronRight size={20} aria-hidden="true" />
        </button>
      </div>
      <div className="mt-1 grid grid-cols-7" aria-hidden="true">
        {LETTERS.map((l, i) => <span key={i} className="py-1 text-center font-mono text-3xs text-text-muted">{l}</span>)}
      </div>
      <AnimatePresence mode="wait" initial={false}>
        <motion.ol key={shown} className="grid grid-cols-7 gap-y-1.5" aria-label={title}
          initial={reduce ? false : { opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={reduce ? { opacity: 0, transition: { duration: 0 } } : { opacity: 0, y: -6 }}
          transition={{ duration: reduce ? 0 : 0.2, ease: [0.16, 1, 0.3, 1] }}>
          {cells.map((date, i) => date == null
            ? <li key={`b${i}`} aria-hidden="true" />
            : <DayCell key={date} date={date} col={i % 7} today={today} marks={marks} />)}
        </motion.ol>
      </AnimatePresence>
    </div>
  );
}

function DayCell({ date, col, today, marks }: { date: number; col: number; today: number; marks: Map<number, DayMark> }) {
  const mark = date > today && marks.get(date) !== "planned" ? undefined : marks.get(date);
  const run = inRun(mark);
  const left = run && col > 0 && inRun(marks.get(addDays(date, -1)));
  const right = run && col < 6 && inRun(marks.get(addDays(date, 1)));
  const isToday = date === today;
  const n = new Date(date).getDate();
  const label = `${new Date(date).toLocaleDateString("en-US", { month: "long", day: "numeric" })}${mark ? `, ${MARK_LABEL[mark]}` : ""}${isToday ? ", today" : ""}`;

  return (
    <li className="relative flex h-10 items-center justify-center" aria-label={label}>
      {run && (
        <span aria-hidden="true" className={cn("absolute inset-y-[3px] bg-ember/20", !left && "rounded-l-full", !right && "rounded-r-full")}
          style={{ left: left ? 0 : "calc(50% - 17px)", right: right ? 0 : "calc(50% - 17px)" }} />
      )}
      <span aria-hidden="true" className={cn(
        "relative flex h-[34px] w-[34px] items-center justify-center rounded-full text-sm tabular-nums",
        mark === "trained" && "bg-ember/15 shadow-[0_0_10px_var(--color-ember-glow)]",
        mark === "streak" && "font-medium text-ember",
        mark === "checkedIn" && "bg-ember/10 font-medium text-ember ring-1 ring-ember/40",
        mark === "passed" && "border-2 border-ember bg-background/60 font-medium text-ember",
        mark === "missed" && "border border-white/30 text-text-muted",
        mark === "planned" && "border border-dashed border-white/30 text-foreground/80",
        mark === "excused" && "text-text-muted",
        !mark && (date > today ? "text-text-muted/50" : "text-text-muted"),
        isToday && "ring-2 ring-foreground/70 ring-offset-2 ring-offset-[#141518]",
      )}>
        {mark === "trained" ? <EmberIcon name="streak" size={24} /> : n}
        {mark === "excused" && <span className="absolute bottom-[3px] h-1 w-1 rounded-full bg-text-muted/60" />}
      </span>
    </li>
  );
}
