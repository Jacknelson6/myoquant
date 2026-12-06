"use client";

import { useEffect, useMemo } from "react";
import { useAppStore } from "@/lib/store";
import { useNow } from "@/lib/use-now";
import { endOfDay } from "@/components/use-progress";
import { storeSnapshot } from "@/lib/review/snapshot";
import { progressFor } from "@/lib/progress/engine";
import { nextLesson } from "@/lib/progress/curriculum";
import { queueLesson } from "@/lib/progress/lesson-queue";
import { lessonMemory } from "@/lib/progress/lesson-memory";
import type { Workout } from "@/lib/training/types";


/** One key per Session: the Workout slot and its block week (the Check-in and the Workout share it). */
export function sessionKey(workout: Pick<Workout, "id" | "targetWeek"> | null | undefined): string | null {
  return workout ? `${workout.id}:${workout.targetWeek ?? ""}` : null;
}

/**
 * The Session's lesson: at most one unseen concept, picked the moment it comes due and recorded as seen (so it lands
 * in Learn under Past tips). Its short pop-up lesson then comes up on its own as a drawer, queued so it never opens
 * over another sheet. `workout` stands in as the active Workout (the Check-in passes the Workout about to
 * start). Nothing happens with Ember's tips off.
 */
export function useTrainerLesson(workout: Workout | null): void {
  const profile = useAppStore((s) => s.profile);
  const mesocycles = useAppStore((s) => s.mesocycles);
  const customExercises = useAppStore((s) => s.customExercises);
  const seen = useAppStore((s) => s.progressSeen);
  const markProgressSeen = useAppStore((s) => s.markProgressSeen);
  const key = sessionKey(workout);
  // Day-granular, so the due Lessons are not rebuilt on every clock tick.
  const now = endOfDay(useNow());

  const due = useMemo(
    () => (workout ? progressFor(storeSnapshot({ profile, mesocycles, customExercises, activeWorkout: workout,
      favoriteExercises: [], customSplits: [], onboardingComplete: true }), now).lessonsDue : []),
    [workout, mesocycles, profile, customExercises, now],
  );

  // Read from sessionStorage, so a reload in the middle of a Session never brings up a second lesson.
  const already = key ? lessonMemory().shown(key) : undefined;
  const id = already ? null : key ? nextLesson(due, seen, already) : null;

  useEffect(() => {
    if (!key || !id) return;
    lessonMemory().remember(key, id);
    markProgressSeen("lessons", [id]);
    queueLesson(id);
  }, [key, id, markProgressSeen]);
}
