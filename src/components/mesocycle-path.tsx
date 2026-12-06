"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { motion, useReducedMotion } from "framer-motion";
import { BookOpen, Check, Dumbbell, Lock, Moon } from "lucide-react";
import { useAppStore, type Mesocycle } from "@/lib/store";
import { mesocyclePath, type PathNode, type PathWeek } from "@/lib/progress/path";
import { conceptById, type ConceptId } from "@/lib/progress/curriculum";
import { spring } from "@/lib/motion";
import { cn } from "@/lib/utils";
import { LessonSheet } from "./trainer/trainer";

/** Gentle zig-zag so the nodes read as a path rather than a list. */
const OFFSETS = [0, 36, 0, -36];

/** The Mesocycle as a path of Session nodes, one group per week. */
export function MesocyclePath({ meso }: { meso: Mesocycle }) {
  const activeWorkout = useAppStore((s) => s.activeWorkout);
  const path = useMemo(() => mesocyclePath(meso, activeWorkout), [meso, activeWorkout]);
  const [guide, setGuide] = useState<ConceptId | null>(null);
  const router = useRouter();

  // Same routes as the dashboard: resume the live Workout, or start the next one.
  const go = () => router.push(path.current?.resume ? "/workout" : "/workout?start=1");

  return (
    <div aria-label="Mesocycle path">
      {path.weeks.map((week) => (
        <section key={week.week} aria-labelledby={`path-week-${week.week}`} className="mb-6">
          <WeekHeader week={week} onOpen={() => setGuide(week.guide)} />
          <ol className="flex flex-col items-center gap-5 py-4">
            {week.nodes.map((node, i) => (
              <li key={node.workoutId} style={{ transform: `translateX(${OFFSETS[i % OFFSETS.length]}px)` }}>
                <Node node={node} xp={path.xp} resume={!!path.current?.resume} onStart={go} />
              </li>
            ))}
          </ol>
        </section>
      ))}
      <LessonSheet id={guide} onClose={() => setGuide(null)} />
    </div>
  );
}

function WeekHeader({ week, onOpen }: { week: PathWeek; onOpen: () => void }) {
  const concept = conceptById(week.guide);
  const future = week.state === "future";
  return (
    <button
      type="button"
      onClick={onOpen}
      className={cn(
        "glass sticky top-0 z-[var(--z-sticky)] flex min-h-[56px] w-full items-center gap-3 rounded-2xl px-4 py-2.5 text-left",
        future && "opacity-60",
      )}
    >
      <span className="min-w-0 flex-1">
        <span id={`path-week-${week.week}`} className="block text-[15px] font-medium text-foreground">
          {week.deload ? `Week ${week.week}: deload` : `Week ${week.week}`}
        </span>
        {concept && <span className="block truncate text-xs text-text-muted">Guide: {concept.title}</span>}
      </span>
      {week.state === "done" && <Check size={16} className="shrink-0 text-success" aria-label="Week done" />}
      <BookOpen size={18} className="shrink-0 text-text-muted" aria-hidden="true" />
    </button>
  );
}

function Node({ node, xp, resume, onStart }: { node: PathNode; xp: number; resume: boolean; onStart: () => void }) {
  const reduce = useReducedMotion();
  const shape = node.deload ? "rounded-[20px]" : "rounded-full";
  const Icon = node.state === "done" ? Check : node.state === "locked" ? Lock : node.deload ? Moon : Dumbbell;
  const label = `${node.name}, ${node.deload ? "deload, " : ""}${
    node.state === "done" ? "done" : node.state === "locked" ? "not yet" : node.state === "current" ? "next up" : "to do"
  }`;

  if (node.state === "current") {
    return (
      <div className="flex flex-col items-center gap-2">
        <div className="relative">
          {!reduce && (
            <motion.span
              aria-hidden="true"
              className={cn("absolute inset-0 border-2 border-accent/60", shape)}
              initial={{ scale: 1, opacity: 0.7 }}
              animate={{ scale: 1.25, opacity: 0 }}
              transition={{ duration: 1.8, repeat: Infinity, ease: "easeOut" }}
            />
          )}
          <motion.button
            type="button"
            onClick={onStart}
            aria-label={`${resume ? "Resume" : "Start"} ${node.name}, plus ${xp} XP`}
            className={cn("relative flex h-[72px] w-[72px] items-center justify-center bg-accent text-background shadow-lg", shape)}
            whileTap={reduce ? undefined : { scale: 0.94 }}
            transition={spring.snappy}
          >
            <Icon size={26} aria-hidden="true" />
          </motion.button>
        </div>
        <span className="max-w-[160px] truncate text-sm font-medium text-foreground">{node.name}</span>
        <button
          type="button"
          onClick={onStart}
          tabIndex={-1}
          aria-hidden="true"
          className="min-h-[36px] rounded-full bg-accent px-4 text-xs font-semibold text-background"
        >
          {resume ? "Resume" : "Start"} +{xp} XP
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center gap-1.5" role="img" aria-label={label}>
      <span
        className={cn(
          "flex h-14 w-14 items-center justify-center border",
          shape,
          node.state === "done" && "border-success/40 bg-success/15 text-success",
          node.state === "open" && "border-border-strong bg-white/[0.06] text-foreground/80",
          node.state === "locked" && "border-border bg-white/[0.03] text-text-disabled",
        )}
      >
        <Icon size={20} aria-hidden="true" />
      </span>
      <span className={cn("max-w-[140px] truncate text-xs", node.state === "locked" ? "text-text-disabled" : "text-text-muted")}>
        {node.name}
      </span>
    </div>
  );
}
