// Ember icons: one glowing ember object per page and concept, the same art family as the rewards, so a page or idea
// is recognised by its picture. Pure so the mapping is tested; the images live in public/art/icons.
/** Every ember icon, by name. Pages first, then concepts. */
export const ICON_NAMES = [
  "home", "plan", "workout", "progress", "settings", "learn", "streak", "exercises", "notes",
  "keep", "grow", "sweet-spot", "limit", "deload", "reps-left", "check-in", "recovery", "pass", "xp", "level", "plan-week",
] as const;
export type IconName = (typeof ICON_NAMES)[number];

export const iconSrc = (name: IconName): string => `/art/icons/${name}.webp`;

/** The icon for each Learn unit. */
export const UNIT_ICON: Readonly<Record<string, IconName>> = {
  landmarks: "sweet-spot", mesocycle: "plan", progression: "level", recovery: "recovery", weights: "workout", data: "progress",
};

/** The icon for each lesson: the idea it teaches. */
export const LESSON_ICON: Readonly<Record<string, IconName>> = {
  "sets-per-week": "plan-week", "keep-grow": "grow", "sweet-limit": "sweet-spot", "your-landmarks": "limit",
  "block-weeks": "plan", "sets-ramp": "progress", deload: "deload", "next-block": "plan-week",
  "reps-left-drops": "reps-left", "reps-then-weight": "level", "five-weeks": "plan", "down-sets": "workout",
  "check-in": "check-in", "fresh-adds": "grow", stimulus: "sweet-spot", "recovery-sessions": "recovery",
  "first-weight": "workout", "counting-reps-left": "reps-left", "rep-ranges": "notes",
  "sets-per-muscle": "progress", "your-lifts": "exercises", "xp-streak": "streak",
};

/** A unit's icon; an unmapped unit falls back to the Learn book. */
export const unitIcon = (unitId: string): IconName => UNIT_ICON[unitId] ?? "learn";

/** A lesson's icon; an unmapped lesson falls back to the Learn book. */
export const lessonIcon = (lessonId: string): IconName => LESSON_ICON[lessonId] ?? "learn";

/** The icon for each pop-up tip's concept. */
export const CONCEPT_ICON: Readonly<Record<string, IconName>> = {
  "pain-pause": "recovery", soreness: "check-in", "picking-weight": "workout", "reps-left": "reps-left", stimulus: "sweet-spot",
  overload: "level", "down-sets": "workout", keep: "keep", grow: "grow", "sweet-spot": "sweet-spot", limit: "limit",
  deload: "deload", "mesocycle-planning": "plan",
};

/** A concept's icon; an unmapped concept falls back to the Learn book. */
export const conceptIcon = (conceptId: string): IconName => CONCEPT_ICON[conceptId] ?? "learn";
