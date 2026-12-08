"use client";

import { useMemo, useState, type ReactNode } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Check, ChevronDown, Lock, Moon } from "lucide-react";
import { useAppStore, type Mesocycle } from "@/lib/store";
import { mesocyclePath, type PathNode, type PathWeek } from "@/lib/progress/path";
import { WEEKDAY_SHORT } from "@/lib/training/day-schedule";
import { expandCollapse, spring, staggerContainer, staggerItem } from "@/lib/motion";
import { cn } from "@/lib/utils";
import { SessionLogSheet, type SessionRef } from "./session-log-sheet";

/**
 * The plan as collapsible weeks; each week lists its Sessions as rows with their day, and the current week starts
 * open. A view of the plan only: workouts start from the Workout tab.
 */
export function MesocyclePath({ meso }: { meso: Mesocycle }) {
  const reduce = useReducedMotion();
  const activeWorkout = useAppStore((s) => s.activeWorkout);
  const path = useMemo(() => mesocyclePath(meso, activeWorkout), [meso, activeWorkout]);
  const currentWeek = path.weeks.find((w) => w.state === "current")?.week ?? null;
  const [open, setOpen] = useState<Set<number>>(() => new Set(currentWeek ? [currentWeek] : []));
  // When the plan moves on (a finished or skipped week), open the new current week too.
  const [seenWeek, setSeenWeek] = useState(currentWeek);
  if (seenWeek !== currentWeek) {
    setSeenWeek(currentWeek);
    if (currentWeek) setOpen((prev) => new Set(prev).add(currentWeek));
  }
  // The opened finished Session; the last one stays rendered while the sheet slides away.
  const [logOpen, setLogOpen] = useState(false);
  const [logSession, setLogSession] = useState<SessionRef | null>(null);
  const openLog = (node: PathNode) => {
    setLogSession({ workoutId: node.workoutId, week: node.week, name: node.name });
    setLogOpen(true);
  };

  const toggle = (week: number) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(week)) next.delete(week);
      else next.add(week);
      return next;
    });

  return (
    <motion.div
      aria-label="Plan path"
      className="space-y-2.5"
      variants={staggerContainer(0.04, 0.02)}
      initial={reduce ? false : "hidden"}
      animate="visible"
    >
      {path.weeks.map((week) => (
        <motion.section key={week.week} variants={staggerItem} aria-labelledby={`path-week-${week.week}`}>
          <WeekCard
            week={week}
            expanded={open.has(week.week)}
            onToggle={() => toggle(week.week)}
          >
            <ul className="divide-y divide-white/[0.07] border-t border-white/[0.07]">
              {week.nodes.map((node) => (
                <li key={node.workoutId}>
                  <SessionRow node={node} date={dateOf(week, node)} resume={!!path.current?.resume} onOpen={() => openLog(node)} />
                </li>
              ))}
            </ul>
          </WeekCard>
        </motion.section>
      ))}
      <SessionLogSheet meso={meso} session={logSession} open={logOpen} onClose={() => setLogOpen(false)} />
    </motion.div>
  );
}

function WeekCard({
  week,
  expanded,
  onToggle,
  children,
}: {
  week: PathWeek;
  expanded: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  const reduce = useReducedMotion();
  const done = week.nodes.filter((n) => n.state === "done").length;
  return (
    <div className={cn("card overflow-hidden", week.state === "future" && "opacity-70")}>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={expanded}
        aria-controls={`path-week-body-${week.week}`}
        className="flex min-h-[56px] w-full items-center gap-2.5 px-4 text-left"
      >
        <span id={`path-week-${week.week}`} className="text-base font-medium text-foreground">
          {week.deload ? `Week ${week.week}: deload` : `Week ${week.week}`}
        </span>
        {week.dates && <span className="text-sm tabular-nums text-text-muted">{rangeLabel(week.dates)}</span>}
        {week.state === "done" ? (
          <Check size={16} className="shrink-0 text-ember" aria-label="Week done" />
        ) : week.state === "current" ? (
          <span className="status-label text-ember">Now</span>
        ) : null}
        <span className="ml-auto text-xs tabular-nums text-text-muted" aria-label={`${done} of ${week.nodes.length} done`}>
          {done}/{week.nodes.length}
        </span>
        <motion.span
          aria-hidden="true"
          animate={{ rotate: expanded ? 180 : 0 }}
          transition={reduce ? { duration: 0 } : spring.snappy}
          className="flex shrink-0 text-text-muted"
        >
          <ChevronDown size={18} />
        </motion.span>
      </button>
      <AnimatePresence initial={false}>
        {expanded && (
          <motion.div id={`path-week-body-${week.week}`} {...expandCollapse} className="overflow-hidden">
            {children}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

const MONTH_DAY = { month: "short", day: "numeric" } as const;

/** "Dec 7 – 13", or "Nov 30 – Dec 6" across a month, or "Dec 7" for one day. */
function rangeLabel({ from, to }: { from: number; to: number }): string {
  const a = new Date(from), b = new Date(to);
  if (from === to) return a.toLocaleDateString("en-US", MONTH_DAY);
  const end = a.getMonth() === b.getMonth() ? String(b.getDate()) : b.toLocaleDateString("en-US", MONTH_DAY);
  return `${a.toLocaleDateString("en-US", MONTH_DAY)} – ${end}`;
}

/** The calendar date a row stands for: when it was logged, or its day in a week that has dates. */
function dateOf(week: PathWeek, node: PathNode): number | null {
  if (node.doneAt) return node.doneAt;
  if (!week.dates || node.state === "skipped") return null;
  const d = new Date(week.dates.from);
  d.setDate(d.getDate() + node.day);
  return d.getTime();
}

/** The day column: weekday, and the date under it when known. */
function DayCell({ day, date, muted }: { day: number; date: number | null; muted?: boolean }) {
  return (
    <span className={cn("flex w-9 shrink-0 flex-col items-center leading-none", muted ? "text-text-disabled" : "text-text-muted")}>
      <span className="text-xs font-medium uppercase tracking-[0.06em]">{WEEKDAY_SHORT[date ? (new Date(date).getDay() + 6) % 7 : day]}</span>
      {date && <span className="mt-1 text-base tabular-nums text-foreground/85">{new Date(date).getDate()}</span>}
    </span>
  );
}

function SessionRow({ node, date, resume, onOpen }: { node: PathNode; date: number | null; resume: boolean; onOpen: () => void }) {
  if (node.state === "done") {
    return (
      <button
        type="button"
        onClick={onOpen}
        aria-label={`${node.name}, done${date ? ` ${new Date(date).toLocaleDateString("en-US", { weekday: "long", ...MONTH_DAY })}` : ""}. Show what you logged`}
        className="flex min-h-[56px] w-full items-center gap-3 px-4 text-left transition-colors pointer-fine:hover:bg-white/[0.04] active:bg-white/[0.06]"
      >
        <DayCell day={node.day} date={date} />
        <span className="min-w-0 flex-1 truncate text-base text-foreground">{node.name}</span>
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-ember/15 text-ember">
          <Check size={14} aria-hidden="true" />
        </span>
      </button>
    );
  }

  const current = node.state === "current";
  const label = `${node.name}, ${node.deload ? "deload, " : ""}${
    current ? (resume ? "in progress" : "up next") : node.state === "skipped" ? "skipped" : node.state === "locked" ? "not yet" : "to do"
  }`;
  return (
    <div role="img" aria-label={label} className={cn("flex min-h-[56px] items-center gap-3 px-4", current && "bg-ember/[0.08]")}>
      <DayCell day={node.day} date={date} muted={node.state === "locked"} />
      <span
        className={cn(
          "min-w-0 flex-1 truncate text-base",
          current ? "font-medium text-foreground" : node.state === "locked" ? "text-text-disabled" : "text-text-muted",
        )}
      >
        {node.name}
      </span>
      {current ? (
        <span className="status-label shrink-0 text-ember">{resume ? "In progress" : "Up next"}</span>
      ) : node.state === "skipped" ? (
        <span className="status-label shrink-0 text-text-muted">Skipped</span>
      ) : node.state === "locked" ? (
        <Lock size={14} className="shrink-0 text-text-disabled" aria-hidden="true" />
      ) : node.deload ? (
        <Moon size={14} className="shrink-0 text-text-muted" aria-hidden="true" />
      ) : null}
    </div>
  );
}
