// Which reward art to show: badge tier art, level crest bands (files keep the shield- names) and the XP icon. Pure so the
// mapping is tested; the images live in public/ (badges, levels, xp).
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
export function levelBarFill(beforeTotal: number, gained: number): {
  level: number; from: number; to: number; /** XP into the level before and after, and the level's size, for the exact readout. */ fromXp: number; toXp: number; size: number;
} {
  const before = levelFor(beforeTotal), after = levelFor(beforeTotal + Math.max(0, gained));
  const same = after.level === before.level;
  const to = levelFraction(after);
  const from = same ? levelFraction(before) : 0;
  const fromXp = same ? before.intoLevel : 0;
  return { level: after.level, from, to: Math.max(from, to), fromXp, toXp: Math.max(fromXp, after.intoLevel), size: after.intoLevel + after.toNextLevel };
}

export const XP_ART = "/xp/xp.webp";


/**
 * One reward accent: the ember token, heat rather than a hue choice. Every reward image is one glowing ember object
 * and tiers and bands escalate only through heat, so the UI escalates only through how hot the ember glows (a percent for `tint`), never through another hue.
 */
export const REWARD_ACCENT = "var(--color-ember)";

/** Ember glow strength per badge tier, in percent: dim coal, warm ember, hot, white-hot. */
export const TIER_GLOW: Record<TierKey, number> = { bronze: 10, silver: 16, gold: 26, gem: 40 };

/** The glow strength for badge tier `tier` (1 is bronze; out of range reads as the nearest tier). */
export const tierGlow = (tier: number): number => TIER_GLOW[tierKey(tier)];

/** Ember glow strength per level band, in percent, richer per band. */
export const BAND_GLOW: Record<LevelBand, number> = { bronze: 10, silver: 16, gold: 24, emerald: 32, diamond: 42 };

/** The glow strength for a level's shield band. */
export const bandGlow = (level: number): number => BAND_GLOW[levelBand(level)];

/** A token colour at `percent` strength over transparent, for glows and tints. */
export const tint = (color: string, percent: number): string =>
  `color-mix(in oklab, ${color} ${Math.min(100, Math.max(0, Math.round(percent)))}%, transparent)`;
