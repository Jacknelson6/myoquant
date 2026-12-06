// Unlocks: cosmetic rewards that levels open up. Accent themes and trainer outfits only, never a training feature.
// Derived from the level like everything else in the progress engine; only the lifter's chosen look is stored
// (progressSeen.look).
// engine.ts imports this module too; levelStart is only read at call time, so the cycle is safe.
import { levelStart, type Level } from "./engine.ts";

export type UnlockKind = "theme" | "outfit";

export interface Unlock {
  /** "theme:<key>" or "outfit:<key>". */
  id: string;
  kind: UnlockKind;
  key: string;
  name: string;
  /** The level that unlocks it. */
  level: number;
}

/** Every accent theme key, matching the accent themes in globals.css. */
export const THEME_KEYS = ["mono", "teal", "amber", "violet", "rose"] as const;
export type ThemeKey = (typeof THEME_KEYS)[number];

const unlock = (kind: UnlockKind, key: string, name: string, level: number): Unlock => ({ id: `${kind}:${key}`, kind, key, name, level });
const theme = (key: ThemeKey, name: string, level: number) => unlock("theme", key, name, level);

/** Every unlock, in level order. The level 1 entries are the defaults. Change unlock tuning here and nowhere else. */
export const UNLOCKS: readonly Unlock[] = [
  theme("mono", "Mono", 1),
  unlock("outfit", "classic", "Classic", 1),
  theme("teal", "Teal", 2),
  unlock("outfit", "headband", "Sweatband", 3),
  theme("amber", "Amber", 4),
  unlock("outfit", "belt", "Lifting belt", 5),
  theme("violet", "Violet", 6),
  theme("rose", "Rose", 8),
];

export const DEFAULT_LOOK: { theme: ThemeKey; outfit: string } = { theme: "mono", outfit: "classic" };

export interface UnlockProgress {
  /** Ids unlocked at this level, in level order. */
  earned: string[];
  /** The next unlock, the XP still to go and how far along the way from the last unlock (0 to 1). Null when all are open. */
  next: { unlock: Unlock; xpToGo: number; fraction: number } | null;
}

export function unlocksFor(xp: Level): UnlockProgress {
  const earned = UNLOCKS.filter(u => u.level <= xp.level);
  const upcoming = UNLOCKS.find(u => u.level > xp.level);
  if (!upcoming) return { earned: earned.map(u => u.id), next: null };
  const from = levelStart(earned.at(-1)?.level ?? 1), to = levelStart(upcoming.level);
  return {
    earned: earned.map(u => u.id),
    next: { unlock: upcoming, xpToGo: to - xp.total, fraction: Math.min(1, Math.max(0, (xp.total - from) / (to - from))) },
  };
}

/** The look to show: the chosen theme and outfit when unlocked at `level`, else the defaults. */
export function lookFor(choice: { theme: string; outfit: string }, level: number): { theme: string; outfit: string } {
  const open = (kind: UnlockKind, key: string) => UNLOCKS.some(u => u.kind === kind && u.key === key && u.level <= level);
  return {
    theme: open("theme", choice.theme) ? choice.theme : DEFAULT_LOOK.theme,
    outfit: open("outfit", choice.outfit) ? choice.outfit : DEFAULT_LOOK.outfit,
  };
}

export const unlockById = (id: string): Unlock | undefined => UNLOCKS.find(u => u.id === id);

/** Unlock name with its kind, for copy: "Teal theme", "Sweatband outfit". */
export const unlockLabel = (u: Unlock): string => `${u.name} ${u.kind === "theme" ? "theme" : "outfit"}`;
