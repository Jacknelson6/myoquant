// Which reward art to show: badge tier art, level shield bands, streak flames, XP and unlock icons. Pure so the
// mapping is tested; the images live in public/ (badges, levels, streak, xp, unlocks).
import { levelFor, type Level } from "./engine.ts";
import type { BadgeId } from "./badges.ts";

/** Asset keys for the badge tiers, in BADGE_TIERS order. */
export const TIER_KEYS = ["bronze", "silver", "gold", "gem"] as const;
export type TierKey = (typeof TIER_KEYS)[number];

/** Tiers count from 1; anything outside the range reads as the nearest tier. Locked (0) reads as bronze. */
export const tierKey = (tier: number): TierKey => TIER_KEYS[Math.min(TIER_KEYS.length, Math.max(1, Math.floor(tier))) - 1];

/** The art for one badge at one tier. A locked badge uses its bronze art, drawn as a silhouette. */
export const badgeArtSrc = (id: BadgeId, tier: number): string => `/badges/${id}-${tierKey(tier)}.webp`;

/** Level shield bands, lowest first: each starts at `from`. */
export const LEVEL_BANDS = [
  { key: "bronze", from: 1 },
  { key: "silver", from: 5 },
  { key: "gold", from: 10 },
  { key: "emerald", from: 15 },
  { key: "diamond", from: 20 },
] as const;
export type LevelBand = (typeof LEVEL_BANDS)[number]["key"];

/** The shield band for a level: 1 to 4 bronze, 5 to 9 silver, 10 to 14 gold, 15 to 19 emerald, 20 and up diamond. */
export function levelBand(level: number): LevelBand {
  let band: LevelBand = LEVEL_BANDS[0].key;
  for (const b of LEVEL_BANDS) if (level >= b.from) band = b.key;
  return band;
}

export const levelShieldSrc = (level: number): string => `/levels/shield-${levelBand(level)}.webp`;

/** How full the level bar is, 0 to 1. */
export function levelFraction(xp: Pick<Level, "intoLevel" | "toNextLevel">): number {
  const size = xp.intoLevel + xp.toNextLevel;
  return size > 0 ? Math.min(1, Math.max(0, xp.intoLevel / size)) : 0;
}

/**
 * The level bar before and after gaining `gained` XP on top of `before` total, for the claim animation. When a
 * level is crossed the bar starts empty in the new level, so it always fills forward.
 */
export function levelBarFill(beforeTotal: number, gained: number): { level: number; from: number; to: number } {
  const before = levelFor(beforeTotal), after = levelFor(beforeTotal + Math.max(0, gained));
  const to = levelFraction(after);
  const from = after.level === before.level ? levelFraction(before) : 0;
  return { level: after.level, from, to: Math.max(from, to) };
}

export const STREAK_ART = {
  /** A live streak. */
  lit: "/streak/flame.webp",
  /** No streak, or a broken one. */
  out: "/streak/flame-out.webp",
  /** A streak pass. */
  pass: "/streak/pass.webp",
} as const;

export const streakFlameSrc = (current: number): string => (current > 0 ? STREAK_ART.lit : STREAK_ART.out);

export const XP_ART = "/xp/xp.webp";

export const UNLOCK_ART = {
  /** The next unlock, still closed. */
  closed: "/unlocks/chest.webp",
  /** An unlock just opened. */
  open: "/unlocks/chest-open.webp",
} as const;
