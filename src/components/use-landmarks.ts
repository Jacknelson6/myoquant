"use client";

import { onUserDataCleared, useAppStore } from "@/lib/store";
import { automaticLandmarksOf, clearDerived, effectiveLandmarksOf } from "@/lib/derived";
import type { MuscleGroup, VolumeLandmarks } from "@/lib/training/types";

onUserDataCleared(clearDerived);

/**
 * The landmarks the coach uses right now (experience, learned Limit, overrides, eating phase), from the same
 * function the AI connector calls. Null before the profile exists.
 */
export function useEffectiveLandmarks(): Record<MuscleGroup, VolumeLandmarks> | null {
  const profile = useAppStore((s) => s.profile);
  const mesocycles = useAppStore((s) => s.mesocycles);
  return effectiveLandmarksOf(profile, mesocycles); // computed once per change, shared by every caller
}

/** Experience defaults plus the learned Limit, before overrides and the eating phase (Settings > Advanced). */
export function useAutomaticLandmarks(): Record<MuscleGroup, VolumeLandmarks> | null {
  const profile = useAppStore((s) => s.profile);
  const mesocycles = useAppStore((s) => s.mesocycles);
  return automaticLandmarksOf(profile, mesocycles);
}
