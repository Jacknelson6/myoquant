"use client";

import { useMemo, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Check, ChevronDown, Lock, Moon, Play } from "lucide-react";
import { useAppStore, type Mesocycle } from "@/lib/store";
import { mesocyclePath, type PathNode, type PathWeek } from "@/lib/progress/path";
import { workoutsForWeek } from "@/lib/training/weeks";
import { expandCollapse, spring, staggerContainer, staggerItem } from "@/lib/motion";
import { cn } from "@/lib/utils";
import { SessionLogSheet, type SessionRef } from "./session-log-sheet";

/** The plan as collapsible weeks; each week lists its Sessions as rows. The current week starts open. */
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
  const router = useRouter();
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

  // Same routes as the dashboard: resume the live Workout, or start the next one.
  const go = () => router.push(path.current?.resume ? "/workout" : "/workout?start=1");
  // This week's other open workouts start directly, the same way Today's picker does. Never while a workout is open.
  const requestStart = useAppStore((s) => s.requestStart);
  const canStartOpen = meso.active && !activeWorkout && !!path.current;
  const startOpen = (node: PathNode) => {
    const workout = workoutsForWeek(meso, node.week).find((w) => w.id === node.workoutId);
    if (!workout) return;
    requestStart({ ...workout, targetWeek: node.week });
    router.push("/workout");
  };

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
                  <SessionRow
                    node={node}
                    xp={path.xp}
                    resume={!!path.current?.resume}
                    onStart={go}
                    onOpen={() => openLog(node)}
                    onStartOpen={canStartOpen && node.state === "open" && node.week === path.current?.week ? () => startOpen(node) : undefined}
                  />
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

function SessionRow({ node, xp, resume, onStart, onOpen, onStartOpen }: {
  node: PathNode; xp: number; resume: boolean; onStart: () => void; onOpen: () => void;
  /** Set for this week's other open workouts when they can start now. */
  onStartOpen?: () => void;
}) {
  const reduce = useReducedMotion();

  if (node.state === "current") {
    return (
      <motion.button
        type="button"
        onClick={onStart}
        aria-label={`${resume ? "Resume" : "Start"} ${node.name}, plus ${xp} XP`}
        className="flex min-h-[52px] w-full items-center gap-3 bg-ember/[0.08] px-4 text-left"
        whileTap={reduce ? undefined : { scale: 0.98 }}
        transition={spring.snappy}
      >
        <span className="min-w-0 flex-1 truncate text-base font-medium text-foreground">{node.name}</span>
        <span className="flex min-h-[34px] shrink-0 items-center gap-1.5 rounded-full bg-gradient-to-b from-ember to-ember-deep px-3.5 text-xs font-semibold text-background shadow-[0_0_16px_var(--color-ember-glow)]">
          {node.deload ? <Moon size={13} aria-hidden="true" /> : <Play size={12} aria-hidden="true" className="fill-current" />}
          {resume ? "Resume" : "Start"}
        </span>
      </motion.button>
    );
  }

  if (node.state === "done") {
    return (
      <button
        type="button"
        onClick={onOpen}
        aria-label={`${node.name}, done. Show what you logged`}
        className="flex min-h-[52px] w-full items-center gap-3 px-4 text-left transition-colors pointer-fine:hover:bg-white/[0.04] active:bg-white/[0.06]"
      >
        <span className="min-w-0 flex-1 truncate text-base text-foreground">{node.name}</span>
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-ember/15 text-ember">
          <Check size={14} aria-hidden="true" />
        </span>
      </button>
    );
  }

  if (onStartOpen) {
    return (
      <motion.button
        type="button"
        onClick={onStartOpen}
        aria-label={`Start ${node.name}`}
        className="flex min-h-[52px] w-full items-center gap-3 px-4 text-left transition-colors pointer-fine:hover:bg-white/[0.04]"
        whileTap={reduce ? undefined : { scale: 0.98 }}
        transition={spring.snappy}
      >
        <span className="min-w-0 flex-1 truncate text-base text-foreground/85">{node.name}</span>
        <span className="flex min-h-[34px] shrink-0 items-center gap-1.5 rounded-full bg-white/[0.06] px-3.5 text-xs font-semibold text-foreground">
          {node.deload ? <Moon size={13} aria-hidden="true" /> : <Play size={12} aria-hidden="true" className="fill-current" />}
          Start
        </span>
      </motion.button>
    );
  }

  if (node.state === "skipped") {
    return (
      <div role="img" aria-label={`${node.name}, skipped`} className="flex min-h-[52px] items-center gap-3 px-4">
        <span className="min-w-0 flex-1 truncate text-base text-text-muted">{node.name}</span>
        <span className="status-label shrink-0 text-text-muted">Skipped</span>
      </div>
    );
  }

  const label = `${node.name}, ${node.deload ? "deload, " : ""}${
    node.state === "locked" ? "not yet" : "to do"
  }`;
  return (
    <div role="img" aria-label={label} className="flex min-h-[52px] items-center gap-3 px-4">
      <span
        className={cn(
          "min-w-0 flex-1 truncate text-base",
          node.state === "locked" ? "text-text-disabled" : "text-text-muted",
        )}
      >
        {node.name}
      </span>
      {node.state === "locked" ? (
        <Lock size={14} className="shrink-0 text-text-disabled" aria-hidden="true" />
      ) : node.deload ? (
        <Moon size={14} className="shrink-0 text-text-muted" aria-hidden="true" />
      ) : null}
    </div>
  );
}
