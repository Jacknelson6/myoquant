"use client";

import { motion, useReducedMotion } from "framer-motion";
import { Check, X } from "lucide-react";
import type { DayState, WeekDot } from "@/lib/progress/engine";
import { DAY_STATE_LABEL } from "@/lib/progress/day-labels";
import { cn } from "@/lib/utils";

const LETTERS = ["M", "T", "W", "T", "F", "S", "S"];

/**
 * This week, Monday to Sunday, the same on the streak celebration and the streak page. Trained days (bonus days too)
 * fill with ember, a checked-in rest day is an ember check on a soft ember disc, days still planned are outlined, rest
 * days are a short dash, a logged day off is a small neutral dot, a missed day is a dim x, a day a pass covered is an
 * ember ring, and today carries a ring. Letters under each dot and the "This week" caption make it read on its own.
 */
export function WeekRow({ dots, delay = 0, caption = true, fill = false, className }: {
  dots: WeekDot[]; delay?: number; caption?: boolean;
  /** Spread the seven days across the full width (inside a card), instead of a centred cluster. */
  fill?: boolean;
  className?: string;
}) {
  const reduce = useReducedMotion() ?? false;
  return (
    <figure className={cn("flex flex-col", fill ? "items-stretch" : "items-center", className)}>
      <ol className={cn("flex", fill ? "justify-between" : "gap-3")} aria-label="This week">
        {dots.map((d, i) => (
          <li key={d.date} className="flex w-6 flex-col items-center gap-1.5"
            aria-label={`${new Date(d.date).toLocaleDateString(undefined, { weekday: "long" })}, ${DAY_STATE_LABEL[d.state]}${d.isToday ? ", today" : ""}`}>
            <span aria-hidden="true"
              className={cn("relative flex h-6 w-6 items-center justify-center rounded-full",
                d.isToday && "ring-1 ring-foreground/50 ring-offset-2 ring-offset-background")}>
              <Mark state={d.state} delay={reduce ? 0 : delay + i * 0.07} reduce={reduce} />
            </span>
            <span aria-hidden="true" className={cn("font-mono text-3xs", d.isToday ? "text-foreground" : "text-text-muted")}>{LETTERS[i]}</span>
          </li>
        ))}
      </ol>
      {caption && <figcaption className="mt-2 font-mono text-3xs uppercase tracking-[0.14em] text-text-muted">This week</figcaption>}
    </figure>
  );
}

function Mark({ state, delay, reduce }: { state: DayState; delay: number; reduce: boolean }) {
  if (state === "trained" || state === "bonus") {
    return (
      <motion.span className="h-full w-full rounded-full bg-ember shadow-[0_0_8px_var(--color-ember-glow)]"
        initial={reduce ? false : { scale: 0.4, opacity: 0 }} animate={{ scale: 1, opacity: 1 }}
        transition={reduce ? { duration: 0 } : { duration: 0.4, delay, ease: [0.16, 1, 0.3, 1] }} />
    );
  }
  if (state === "checkedIn") {
    return (
      <motion.span className="flex h-full w-full items-center justify-center rounded-full bg-ember/15"
        initial={reduce ? false : { scale: 0.4, opacity: 0 }} animate={{ scale: 1, opacity: 1 }}
        transition={reduce ? { duration: 0 } : { duration: 0.4, delay, ease: [0.16, 1, 0.3, 1] }}>
        <Check size={12} strokeWidth={2.5} className="text-ember" />
      </motion.span>
    );
  }
  if (state === "planned") return <span className="h-full w-full rounded-full border border-border-strong" />;
  if (state === "passed") return <span className="h-full w-full rounded-full border border-ember/70" />;
  if (state === "missed") return <X size={12} strokeWidth={2} className="text-text-muted/60" />;
  if (state === "excused") return <span className="h-2 w-2 rounded-full bg-text-muted/60" />;
  return <span className="h-px w-2.5 rounded-full bg-text-muted/70" />;
}
