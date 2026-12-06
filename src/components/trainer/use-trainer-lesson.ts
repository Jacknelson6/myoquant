"use client";

import { useEffect, useMemo, useState } from "react";
import { useAppStore } from "@/lib/store";
import { useNow } from "@/lib/use-now";
import { endOfDay } from "@/components/use-progress";
import { storeSnapshot } from "@/lib/review/snapshot";
import { progressFor } from "@/lib/progress/engine";
import { conceptById, nextLesson, type Concept } from "@/lib/progress/curriculum";
import { lessonMemory } from "@/lib/progress/lesson-memory";
import type { Workout } from "@/lib/training/types";


/** One key per Session: the Workout slot and its block week (the Check-in and the Workout share it). */
export function sessionKey(workout: Pick<Workout, "id" | "targetWeek"> | null | undefined): string | null {
  return workout ? `${workout.id}:${workout.targetWeek ?? ""}` : null;
}

/**
 * The trainer's bubble for a Session: at most one unseen Lesson, picked the moment it comes due, recorded as seen
 * when it shows, and kept until dismissed. `workout` stands in as the active Workout (the Check-in passes the
 * Workout about to start). Null when trainer tips are off.
 */
export function useTrainerLesson(workout: Workout | null): { concept: Concept | null; dismiss: () => void } {
  const profile = useAppStore((s) => s.profile);
  const mesocycles = useAppStore((s) => s.mesocycles);
  const customExercises = useAppStore((s) => s.customExercises);
  const seen = useAppStore((s) => s.progressSeen);
  const markProgressSeen = useAppStore((s) => s.markProgressSeen);
  const key = sessionKey(workout);
  const [, rerender] = useState(0);
  // Day-granular, so the due Lessons are not rebuilt on every clock tick.
  const now = endOfDay(useNow());

  const due = useMemo(
    () => (workout ? progressFor(storeSnapshot({ profile, mesocycles, customExercises, activeWorkout: workout,
      favoriteExercises: [], customSplits: [], onboardingComplete: true }), now).lessonsDue : []),
    [workout, mesocycles, profile, customExercises, now],
  );

  // Read from sessionStorage, so a reload in the middle of a Session keeps its one Lesson.
  const memory = lessonMemory();
  const already = key ? memory.shown(key) : undefined;
  const id = already ?? (key ? nextLesson(due, seen, already) : null);

  useEffect(() => {
    if (!key || !id || already) return;
    lessonMemory().remember(key, id);
    markProgressSeen("lessons", [id]);
  }, [key, id, already, markProgressSeen]);

  const visible = !!id && !!key && seen.tips.on && !memory.dismissed(key);
  return {
    concept: visible ? conceptById(id) ?? null : null,
    dismiss: () => {
      if (!key) return;
      lessonMemory().dismiss(key);
      rerender((n) => n + 1);
    },
  };
}
