"use client";

import { useState } from "react";
import { X } from "lucide-react";
import { StaggerItem } from "@/components/page-transition";
import { MyoCard } from "@/components/trainer/trainer";
import { Button, Sheet } from "@/components/ui";
import { WeeklyReviewDetails } from "@/components/weekly-review-card";
import { useAppStore } from "@/lib/store";
import { plural } from "@/lib/home-summary";
import { useWeeklyReview } from "./use-weekly-review";

/**
 * Last week's recap as one line from Ember at the top of Home. "See recap" opens the full review (sets vs target,
 * suggestions to apply); the X puts it away for that week. Its own module so the review logic loads after Home.
 */
export function WeeklyReviewSection() {
  const review = useWeeklyReview();
  const meso = useAppStore((s) => s.mesocycles.find((m) => m.active));
  const opened = useAppStore((s) => s.progressSeen.opened);
  const markProgressSeen = useAppStore((s) => s.markProgressSeen);
  const [open, setOpen] = useState(false);
  if (!review.visible || review.week === null || !meso) return null;
  const seenId = `recap:${meso.id}:${review.week}`;
  // Nothing to say yet (still loading or it failed): Ember waits rather than showing an empty line.
  if (opened.includes(seenId) || !review.verdict) return null;
  const dismiss = () => { setOpen(false); markProgressSeen("opened", [seenId]); };

  return (
    <StaggerItem>
      <MyoCard pose="proud" size={44}
        action={
          <button type="button" aria-label="Dismiss recap" onClick={dismiss}
            className="-mr-1 flex h-11 w-11 shrink-0 items-center justify-center self-start rounded-full text-text-muted">
            <X size={16} aria-hidden="true" />
          </button>
        }>
        <p className="text-sm text-text-muted">Week {review.week} recap</p>
        <p className="mt-0.5">{review.verdict.sentence}</p>
        <Button size="sm" variant="secondary" className="mt-2.5" onClick={() => setOpen(true)}>
          {review.pending > 0 ? `See recap · ${plural(review.pending, "suggestion")}` : "See recap"}
        </Button>
      </MyoCard>
      <Sheet open={open} onClose={() => setOpen(false)} title={`Week ${review.week} recap`}>
        <WeeklyReviewDetails review={review} />
        <Button variant="ghost" block className="mt-4" onClick={dismiss}>Done with this recap</Button>
      </Sheet>
    </StaggerItem>
  );
}
