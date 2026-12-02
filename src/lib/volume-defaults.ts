import type { MuscleGroup, TrainingAge, VolumeLandmarks } from "./training/types.ts";

type VolumeDefaults = Record<TrainingAge, Record<MuscleGroup, VolumeLandmarks>>;

/**
 * Default volume landmarks (sets/week) per muscle group × training age.
 * Based on Renaissance Periodization guidelines:
 * - MV  = Maintenance Volume (minimum to avoid regression)
 * - MEV = Minimum Effective Volume (minimum to drive growth)
 * - MAV = Maximum Adaptive Volume (sweet spot ceiling)
 * - MRV = Maximum Recoverable Volume (upper limit before overtraining)
 */
export const VOLUME_DEFAULTS: VolumeDefaults = {
  beginner: {
    "Chest":      { mv: 4, mev: 6, mav: 12, mrv: 16 },
    "Back":       { mv: 4, mev: 6, mav: 12, mrv: 16 },
    "Shoulders":  { mv: 4, mev: 6, mav: 12, mrv: 16 },
    "Quads":      { mv: 4, mev: 6, mav: 12, mrv: 16 },
    "Hamstrings": { mv: 2, mev: 4, mav: 10, mrv: 14 },
    "Glutes":     { mv: 2, mev: 4, mav: 10, mrv: 14 },
    "Biceps":     { mv: 2, mev: 4, mav: 10, mrv: 14 },
    "Triceps":    { mv: 2, mev: 4, mav: 10, mrv: 14 },
    "Calves":     { mv: 4, mev: 6, mav: 10, mrv: 14 },
    "Abs":        { mv: 2, mev: 4, mav: 10, mrv: 14 },
  },
  intermediate: {
    "Chest":      { mv: 4, mev: 8, mav: 16, mrv: 20 },
    "Back":       { mv: 4, mev: 8, mav: 16, mrv: 20 },
    "Shoulders":  { mv: 4, mev: 8, mav: 16, mrv: 22 },
    "Quads":      { mv: 6, mev: 10, mav: 18, mrv: 25 },
    "Hamstrings": { mv: 4, mev: 6, mav: 14, mrv: 20 },
    "Glutes":     { mv: 4, mev: 6, mav: 14, mrv: 20 },
    "Biceps":     { mv: 4, mev: 6, mav: 14, mrv: 18 },
    "Triceps":    { mv: 4, mev: 6, mav: 14, mrv: 18 },
    "Calves":     { mv: 4, mev: 8, mav: 16, mrv: 22 },
    "Abs":        { mv: 4, mev: 6, mav: 14, mrv: 18 },
  },
  advanced: {
    "Chest":      { mv: 6, mev: 10, mav: 18, mrv: 24 },
    "Back":       { mv: 6, mev: 10, mav: 18, mrv: 24 },
    "Shoulders":  { mv: 6, mev: 10, mav: 20, mrv: 26 },
    "Quads":      { mv: 8, mev: 12, mav: 22, mrv: 28 },
    "Hamstrings": { mv: 4, mev: 8, mav: 16, mrv: 22 },
    "Glutes":     { mv: 6, mev: 8, mav: 16, mrv: 22 },
    "Biceps":     { mv: 4, mev: 8, mav: 16, mrv: 22 },
    "Triceps":    { mv: 4, mev: 8, mav: 16, mrv: 22 },
    "Calves":     { mv: 6, mev: 10, mav: 18, mrv: 24 },
    "Abs":        { mv: 4, mev: 8, mav: 16, mrv: 20 },
  },
};

/**
 * Get volume landmarks for a specific muscle group and training age.
 */
export function getVolumeDefaults(
  muscle: MuscleGroup,
  trainingAge: TrainingAge
): VolumeLandmarks {
  return VOLUME_DEFAULTS[trainingAge][muscle];
}

/**
 * Get all volume landmarks for a training age.
 */
export function getAllVolumeDefaults(
  trainingAge: TrainingAge
): Record<MuscleGroup, VolumeLandmarks> {
  return VOLUME_DEFAULTS[trainingAge];
}
