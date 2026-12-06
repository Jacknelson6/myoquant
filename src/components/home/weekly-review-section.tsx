"use client";

import { StaggerItem } from "@/components/page-transition";
import { WeeklyReviewCard } from "@/components/weekly-review-card";
import { useWeeklyReview } from "./use-weekly-review";

/** Home's weekly review line. Its own module so the review logic (and the shared engine it uses) loads after Home. */
export function WeeklyReviewSection() {
  const review = useWeeklyReview();
  if (!review.visible) return null;
  return (
    <StaggerItem>
      <WeeklyReviewCard review={review} />
    </StaggerItem>
  );
}
