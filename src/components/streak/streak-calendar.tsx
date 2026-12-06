import type { Progress, StreakWeek } from "@/lib/progress/engine";
import { PASS_RULE } from "@/lib/progress/engine";
import { plural } from "@/lib/home-summary";
import { cn } from "@/lib/utils";

const LABEL: Record<StreakWeek["status"], string> = {
  perfect: "Every session done",
  passed: "Covered by a pass",
  missed: "Missed",
  open: "This week",
};

const TILE: Record<StreakWeek["status"], string> = {
  perfect: "bg-teal/25 text-teal",
  passed: "bg-info/20 text-info",
  missed: "bg-white/[0.06] text-text-muted",
  open: "border border-dashed border-white/25 text-text-secondary",
};

const dateLabel = (t: number) => new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric" });

/** One calm sentence about where the streak stands. No countdowns, no pressure. */
export function streakSentence(streak: Progress["streak"]): string {
  if (streak.weeks.length === 0) return "Finish a session to start your streak.";
  if (streak.current === 0) return "Any week you finish every session starts a new streak.";
  const toGo = PASS_RULE.perfectWeeks - streak.towardPass;
  if (streak.passes >= PASS_RULE.max) return `You hold ${plural(streak.passes, "pass", "passes")}, the most you can keep.`;
  return `${plural(toGo, "more perfect week")} earns a pass.`;
}

/** Calendar of training weeks, oldest first, wrapping into rows of four. */
export function StreakCalendar({ weeks }: { weeks: StreakWeek[] }) {
  if (weeks.length === 0) {
    return <p className="card-flat px-4 py-5 text-sm text-text-secondary">Your weeks show up here after your first session.</p>;
  }
  return (
    <ol className="grid grid-cols-4 gap-2">
      {weeks.map((w) => (
        <li
          key={w.start}
          className={cn("flex flex-col items-center justify-center rounded-xl px-1 py-3 text-center", TILE[w.status])}
          aria-label={`Week of ${dateLabel(w.start)}: ${LABEL[w.status]}${w.earnedPass ? ", earned a pass" : ""}`}
        >
          <span className="text-xs tabular-nums">{dateLabel(w.start)}</span>
          <span className="mt-1 text-[11px] leading-tight">{LABEL[w.status]}</span>
          {w.earnedPass && <span className="mt-1 text-[11px] font-medium text-foreground">+1 pass</span>}
        </li>
      ))}
    </ol>
  );
}
