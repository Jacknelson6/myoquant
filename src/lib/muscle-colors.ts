import type { MuscleGroup } from "./store";

/**
 * Monochrome muscle group shades: each muscle gets a distinct grey
 * so charts stay readable while the app stays mono.
 */
export const MUSCLE_COLORS: Record<string, string> = {
  Chest: "#d4d6db",     // light purple
  Back: "#a3a6ad",      // brand purple
  Shoulders: "#e6e7ea", // lavender
  Biceps: "#b8bbc1",    // medium purple
  Triceps: "#c9cbd0",   // soft purple
  Quads: "#83868d",     // deep purple
  Glutes: "#bfc1c7",    // purple
  Hamstrings: "#9a9da4", // dark medium purple
  Calves: "#aeb1b7",    // muted purple
  Abs: "#eceef1",       // light lavender
};

export type MuscleCategory = "Upper Push" | "Upper Pull" | "Legs";

export const MUSCLE_CATEGORIES: { category: MuscleCategory; color: string; muscles: MuscleGroup[] }[] = [
  { category: "Upper Push", color: "#d4d6db", muscles: ["Chest", "Triceps", "Shoulders"] },
  { category: "Upper Pull", color: "#a3a6ad", muscles: ["Back", "Biceps"] },
  { category: "Legs", color: "#83868d", muscles: ["Quads", "Glutes", "Hamstrings", "Calves"] },
];

export function getMuscleColor(muscle: string): string {
  return MUSCLE_COLORS[muscle] ?? "#a3a6ad";
}

export function getMuscleCategory(muscle: string): MuscleCategory | null {
  for (const cat of MUSCLE_CATEGORIES) {
    if (cat.muscles.includes(muscle as MuscleGroup)) {
      return cat.category;
    }
  }
  return null;
}
