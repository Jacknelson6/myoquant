import type { MuscleGroup, MusclePriority, VolumeLandmarks } from "./training/types.ts";

/**
 * Get the volume ceiling for a given priority level.
 * - top: ramp to MRV (push limits for emphasized muscles)
 * - high: ramp to midpoint between MAV and MRV
 * - normal: ramp to MAV (the productive sweet spot)
 * - maintenance: stay at MV (just enough to maintain)
 * - none: 0 sets
 */
function getVolumeCeiling(landmarks: VolumeLandmarks, priority: MusclePriority): number {
  switch (priority) {
    case "top": return landmarks.mrv;
    case "high": return Math.round((landmarks.mav + landmarks.mrv) / 2);
    case "normal": return landmarks.mav;
    case "maintenance": return landmarks.mv;
    case "none": return 0;
  }
}

function getVolumeFloor(landmarks: VolumeLandmarks, priority: MusclePriority): number {
  switch (priority) {
    case "top": return landmarks.mev;
    case "high": return landmarks.mev;
    case "normal": return landmarks.mev;
    case "maintenance": return landmarks.mv;
    case "none": return 0;
  }
}

/**
 * Calculate volume progression for a mesocycle.
 * Ramps from floor to ceiling based on priority, deload drops to MV.
 */
export function calculateVolumeProgression(
  landmarks: VolumeLandmarks,
  durationWeeks: number,
  priority: MusclePriority = "top"
): number[] {
  const { mv } = landmarks;
  const floor = getVolumeFloor(landmarks, priority);
  const ceiling = getVolumeCeiling(landmarks, priority);
  const progression: number[] = [];

  if (priority === "none") {
    return new Array(durationWeeks).fill(0);
  }

  if (priority === "maintenance") {
    // Flat at MV, deload slightly lower
    for (let i = 0; i < durationWeeks - 1; i++) progression.push(mv);
    progression.push(Math.max(1, Math.round(mv * 0.6)));
    return progression;
  }

  // Training weeks (all except last)
  const trainingWeeks = durationWeeks - 1;

  for (let i = 0; i < trainingWeeks; i++) {
    const ratio = trainingWeeks > 1 ? i / (trainingWeeks - 1) : 0;
    const sets = Math.round(floor + (ceiling - floor) * ratio);
    progression.push(sets);
  }

  // Deload week (last week) - drop to MV
  progression.push(mv);

  return progression;
}

/**
 * Calculate volume progressions for all muscle groups.
 * When priorities are provided, each muscle's ceiling is capped appropriately.
 */
export function calculateAllVolumeProgressions(
  volumeLandmarks: Record<MuscleGroup, VolumeLandmarks>,
  durationWeeks: number,
  priorities?: Record<MuscleGroup, MusclePriority>
): Record<MuscleGroup, number[]> {
  const result = {} as Record<MuscleGroup, number[]>;
  for (const muscle of Object.keys(volumeLandmarks) as MuscleGroup[]) {
    const priority = priorities?.[muscle] ?? "normal";
    result[muscle] = calculateVolumeProgression(
      volumeLandmarks[muscle],
      durationWeeks,
      priority
    );
  }
  return result;
}

/**
 * Recalculate a single muscle's ramp given custom start/end values.
 */
export function recalculateRamp(
  startSets: number,
  endSets: number,
  deloadSets: number,
  durationWeeks: number
): number[] {
  const progression: number[] = [];
  const trainingWeeks = durationWeeks - 1;

  for (let i = 0; i < trainingWeeks; i++) {
    const ratio = trainingWeeks > 1 ? i / (trainingWeeks - 1) : 0;
    const sets = Math.round(startSets + (endSets - startSets) * ratio);
    progression.push(sets);
  }

  progression.push(deloadSets);
  return progression;
}

/**
 * Get the zone color for a given volume level relative to landmarks.
 */
export function getVolumeZoneColor(sets: number, landmarks: VolumeLandmarks): string {
  if (sets < landmarks.mv) return "#ef4444"; // Below MV - red
  if (sets < landmarks.mev) return "#f59e0b"; // MV-MEV - yellow
  if (sets <= landmarks.mav) return "#22c55e"; // MEV-MAV - green (optimal)
  if (sets <= landmarks.mrv) return "#f97316"; // MAV-MRV - orange
  return "#ef4444"; // Above MRV - red
}

/**
 * Get zone label for a volume level.
 */
export function getVolumeZoneLabel(sets: number, landmarks: VolumeLandmarks): string {
  if (sets < landmarks.mv) return "Too little";
  if (sets < landmarks.mev) return "Maintain";
  if (sets <= landmarks.mav) return "Growing";
  if (sets <= landmarks.mrv) return "Pushing it";
  return "Too much";
}
