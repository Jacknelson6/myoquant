"use client";

import Link from "next/link";
import { motion, useReducedMotion } from "framer-motion";
import { barFill } from "@/lib/motion";
import { useAppStore } from "@/lib/store";
import { learnPath } from "@/lib/progress/learn";
import { Myo } from "@/components/myo/myo";
import { EmberIcon } from "@/components/rewards/ember-icon";
import { lessonIcon } from "@/lib/progress/icons";

/** Progress page entry to the lesson path: Myo, the current unit and lesson, the unit's progress and Continue. */
export function LearnCard() {
  const learned = useAppStore((s) => s.progressSeen.learned);
  const tips = useAppStore((s) => s.progressSeen.lessons);
  const reduce = useReducedMotion();
  const path = learnPath(learned, tips);
  const unit = path.currentUnit;
  const lesson = path.current;
  const share = unit ? unit.done / unit.total : 1;

  return (
    <section aria-label="Learn" className="card-flat px-4 py-3.5">
      <div className="flex items-center gap-3">
        <Myo pose={lesson ? "idle" : "proud"} size={48} className="shrink-0" />
        <Link href="/progress/learn" className="min-w-0 flex-1">
          <span className="block font-mono text-2xs uppercase tracking-[0.08em] text-text-muted">
            {unit ? `Unit ${unit.index + 1}` : "Learn"}
          </span>
          <span className="flex items-center gap-1.5 text-base text-foreground">
            <EmberIcon name={lesson ? lessonIcon(lesson.id) : "learn"} size={20} />
            <span className="truncate">{lesson ? lesson.title : "All lessons done"}</span>
          </span>
        </Link>
        <Link href={lesson ? `/progress/learn?lesson=${lesson.id}` : "/progress/learn"}
          className="btn-glass inline-flex min-h-[44px] shrink-0 items-center rounded-[16px] px-4 text-sm font-medium text-foreground">
          {lesson ? (path.done === 0 ? "Start" : "Continue") : "Review"}
        </Link>
      </div>
      <div className="mt-3 flex items-center gap-3">
        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/[0.08]">
          <motion.div className="h-full w-full rounded-full bg-ember" initial={reduce ? false : barFill(0)} animate={barFill(share)}
            transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1], delay: 0.2 }} />
        </div>
        <span className="font-mono text-xs tabular-nums text-text-muted">
          {unit ? `${unit.done}/${unit.total}` : `${path.done}/${path.total}`}
        </span>
      </div>
    </section>
  );
}
