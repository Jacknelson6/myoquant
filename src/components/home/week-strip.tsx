"use client";

import { Check } from "lucide-react";
import type { StripDay } from "@/lib/home-summary";
import { cn } from "@/lib/utils";

/** Mon to Sun with today circled, logged days checked, and a dot on today when a session is waiting. */
export function WeekStrip({ days }: { days: StripDay[] }) {
  const doneCount = days.filter((d) => d.done).length;
  return (
    <ol className="grid grid-cols-7 gap-1" aria-label={`This week: ${doneCount} training ${doneCount === 1 ? "day" : "days"} logged`}>
      {days.map((d) => {
        const label = new Date(d.key).toLocaleDateString("en-US", { weekday: "long" });
        return (
          <li key={d.key} className="flex flex-col items-center gap-1.5" aria-label={`${label} ${d.date}${d.isToday ? ", today" : ""}${d.done ? ", trained" : ""}${d.next ? ", next session" : ""}`}>
            <span className={cn("text-xs", d.isToday ? "text-foreground" : "text-text-muted")} aria-hidden="true">{d.letter}</span>
            <span
              aria-hidden="true"
              className={cn(
                "flex h-9 w-9 items-center justify-center rounded-full text-sm tabular-nums",
                d.done ? "bg-white/[0.1] text-foreground" : "text-text-muted",
                d.isToday && "ring-1 ring-foreground/70 text-foreground"
              )}
            >
              {d.done ? <Check size={15} strokeWidth={2.5} /> : d.date}
            </span>
            <span aria-hidden="true" className={cn("h-1 w-1 rounded-full", d.next ? "bg-accent-text" : "bg-transparent")} />
          </li>
        );
      })}
    </ol>
  );
}
