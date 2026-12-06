"use client";

import type { ReactNode } from "react";
import { useAppStore } from "@/lib/store";
import { cn } from "@/lib/utils";
import { queueLesson } from "@/lib/progress/lesson-queue";
import type { ConceptId, TrainerPose } from "@/lib/progress/curriculum";
import { Myo } from "@/components/myo/myo";

/** Myo at a fixed size, no line. Kept as the trainer's avatar wherever he only needs to show up. */
export function TrainerAvatar({ pose = "idle", size = 64, className }: { pose?: TrainerPose; size?: number; className?: string }) {
  return <Myo pose={pose} size={size} className={className} />;
}

/**
 * Myo perched on the top edge of a card, his line in the card's own type: no bubble, no tail. The card is the
 * surface it sits in, so he reads as part of it. `action` is a trailing control, such as a dismiss button.
 */
export function MyoCard({
  pose = "idle",
  children,
  action,
  size = 48,
  flat = false,
  avatar = true,
  className,
}: {
  pose?: TrainerPose;
  children: ReactNode;
  action?: ReactNode;
  size?: number;
  /** The quieter flat card, for lines inside a busier screen. */
  flat?: boolean;
  /** Off when Myo is already on screen nearby: the line stays, he does not repeat. */
  avatar?: boolean;
  className?: string;
}) {
  return (
    <section aria-label="Ember" className={cn("relative", className)}>
      {/* Myo sits inside the card, left of his line, so nothing hangs outside the section. */}
      <div className={cn(flat ? "card-flat" : "card", "flex items-center gap-3 py-3 pr-3", avatar ? "pl-3" : "pl-3.5")}>
        {avatar && <Myo pose={pose} size={size} className="shrink-0" />}
        <div className="min-w-0 flex-1 text-base leading-snug text-foreground/90">{children}</div>
        {action}
      </div>
    </section>
  );
}

/** Myo beside a line, both sitting inside whatever surface holds them. For sheets and screens that already frame the line. */
export function MyoLine({ pose = "idle", children, size = 44, className }: { pose?: TrainerPose; children: ReactNode; size?: number; className?: string }) {
  return (
    <div className={cn("flex items-center gap-3", className)}>
      <Myo pose={pose} size={size} />
      <div className="min-w-0 flex-1 text-base leading-snug text-foreground/90">{children}</div>
    </div>
  );
}

/**
 * Bring up a concept's pop-up lesson as a drawer (queued, so it never opens over another sheet). Counts as seeing
 * its tip, so it lands in Learn under Past tips and Ember never brings it up again on his own.
 */
export function openConceptLesson(id: ConceptId): void {
  useAppStore.getState().markProgressSeen("lessons", [id]);
  queueLesson(id, 0);
}
