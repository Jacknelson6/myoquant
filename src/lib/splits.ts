import type { MuscleGroup, Split } from "./training/types.ts";

export interface SplitTemplate {
  id: Split;
  name: string;
  daysPerWeek: number;
  dayLabels: string[];
  muscleGroupsPerDay: MuscleGroup[][];
}

export const SPLIT_TEMPLATES: SplitTemplate[] = [
  {
    id: "PPL",
    name: "Push / Pull / Legs",
    daysPerWeek: 6,
    dayLabels: ["Push A", "Pull A", "Legs A", "Push B", "Pull B", "Legs B"],
    muscleGroupsPerDay: [
      // Push A
      ["Chest", "Shoulders", "Triceps"],
      // Pull A
      ["Back", "Biceps"],
      // Legs A
      ["Quads", "Hamstrings", "Glutes", "Calves"],
      // Push B
      ["Chest", "Shoulders", "Triceps"],
      // Pull B
      ["Back", "Biceps"],
      // Legs B
      ["Quads", "Hamstrings", "Glutes", "Calves"],
    ],
  },
  {
    id: "Upper/Lower",
    name: "Upper / Lower",
    daysPerWeek: 4,
    dayLabels: ["Upper A", "Lower A", "Upper B", "Lower B"],
    muscleGroupsPerDay: [
      // Upper A
      ["Chest", "Back", "Shoulders", "Biceps", "Triceps"],
      // Lower A
      ["Quads", "Hamstrings", "Glutes", "Calves", "Abs"],
      // Upper B
      ["Chest", "Back", "Shoulders", "Biceps", "Triceps"],
      // Lower B
      ["Quads", "Hamstrings", "Glutes", "Calves", "Abs"],
    ],
  },
  {
    id: "Full Body",
    name: "Full Body",
    daysPerWeek: 3,
    dayLabels: ["Full Body A", "Full Body B", "Full Body C"],
    muscleGroupsPerDay: [
      // Day A — squat pattern emphasis
      [
        "Quads", "Chest", "Back",
        "Shoulders", "Biceps", "Calves", "Abs",
      ],
      // Day B — hinge pattern emphasis
      [
        "Hamstrings", "Glutes", "Shoulders", "Back",
        "Triceps", "Calves", "Abs",
      ],
      // Day C — balanced
      [
        "Quads", "Chest", "Back",
        "Shoulders", "Hamstrings", "Biceps", "Abs",
      ],
    ],
  },
  {
    id: "Bro Split",
    name: "Bro Split",
    daysPerWeek: 5,
    dayLabels: ["Chest", "Back", "Shoulders & Arms", "Legs", "Arms & Abs"],
    muscleGroupsPerDay: [
      // Chest
      ["Chest", "Shoulders"],
      // Back
      ["Back"],
      // Shoulders & Arms
      ["Shoulders", "Biceps", "Triceps"],
      // Legs
      ["Quads", "Hamstrings", "Glutes", "Calves"],
      // Arms & Abs
      ["Biceps", "Triceps", "Abs"],
    ],
  },
];

export function getSplitTemplate(splitId: Split): SplitTemplate | undefined {
  return SPLIT_TEMPLATES.find((s) => s.id === splitId);
}

export function getSplitByDays(availableDays: number): SplitTemplate | undefined {
  // Suggest the best split for available training days
  if (availableDays <= 3) return getSplitTemplate("Full Body");
  if (availableDays === 4) return getSplitTemplate("Upper/Lower");
  if (availableDays === 5) return getSplitTemplate("Bro Split");
  return getSplitTemplate("PPL");
}
