import { cn } from "@/lib/utils";
import { BADGE_TIERS, type BadgeId } from "@/lib/progress/badges";
import { badgeArtSrc, levelBand, levelShieldSrc, type LevelBand } from "@/lib/progress/art";

/** One accent per tier, in BADGE_TIERS order: bronze, silver, gold, gem. Used for tier bars and glows. */
export const TIER_COLORS = ["#d98a4e", "#dfe6ee", "#f5c542", "#14b8a6"] as const;

/** Each family's gem colour, so a gem tier glows in its own jewel tone. */
const GEM_COLORS: Record<BadgeId, string> = {
  "first-session": "#3b82f6", sessions: "#10b981", "perfect-weeks": "#a855f7", streak: "#ef4444",
  "personal-bests": "#f97316", mesocycles: "#22d3ee", deloads: "#93c5fd", "every-muscle": "#ec4899", comeback: "#84cc16",
};

/** Tiers count from 1; anything outside the range reads as the nearest tier. */
const tierIndex = (tier: number) => Math.min(BADGE_TIERS.length, Math.max(1, tier)) - 1;

export const tierName = (tier: number) => BADGE_TIERS[tierIndex(tier)];

/** The accent of tier `tier` (1 is bronze). The one place tier colours are indexed. */
export const tierColor = (tier: number) => TIER_COLORS[tierIndex(tier)];

/** The glow behind a badge: its tier colour, or its jewel tone at the gem tier. */
export const badgeGlow = (id: BadgeId, tier: number) => (tierIndex(tier) === 3 ? GEM_COLORS[id] : tierColor(tier));

/**
 * A badge's art at its tier: copper, chrome, gold, then a jewel cut in the family's colour. Locked badges show as a
 * dim grey silhouette of the bronze art. `glow` adds a soft halo in the tier colour.
 */
export function BadgeArt({ id, tier, size = 72, glow = false, className }: { id: BadgeId; tier: number; size?: number; glow?: boolean; className?: string }) {
  const locked = tier === 0;
  return (
    <span aria-hidden="true" className={cn("relative inline-flex shrink-0 items-center justify-center", className)}
      style={{ width: size, height: size }}>
      {glow && !locked && (
        <span className="absolute inset-[-18%] rounded-full blur-xl"
          style={{ background: `radial-gradient(circle, ${badgeGlow(id, tier)}80 0%, transparent 65%)` }} />
      )}
      {/* eslint-disable-next-line @next/next/no-img-element -- small static art, already optimized */}
      <img src={badgeArtSrc(id, tier)} alt="" width={size} height={size} draggable={false}
        className="relative h-full w-full object-contain"
        style={locked
          ? { filter: "grayscale(1) brightness(0.45) contrast(0.9)", opacity: 0.4 }
          : { filter: `drop-shadow(0 ${Math.max(2, size / 24)}px ${Math.max(4, size / 10)}px rgba(0,0,0,0.5))` }} />
    </span>
  );
}

/** Number colour per shield band, picked to sit on that band's plate. */
const BAND_INK: Record<LevelBand, { color: string; stroke: string; glow: string }> = {
  bronze: { color: "#fff4e8", stroke: "#5a2c10", glow: "#d98a4e" },
  silver: { color: "#ffffff", stroke: "#2c3440", glow: "#dfe6ee" },
  gold: { color: "#fffbea", stroke: "#6b4300", glow: "#f5c542" },
  emerald: { color: "#f0fff6", stroke: "#064e2c", glow: "#10b981" },
  diamond: { color: "#ffffff", stroke: "#1e3a8a", glow: "#7dd3fc" },
};

/** The level shield for the lifter's band, with the level number set in bold on its plate. */
export function LevelShield({ level, size = 64, glow = false, className }: { level: number; size?: number; glow?: boolean; className?: string }) {
  const band = levelBand(level);
  const ink = BAND_INK[band];
  const digits = String(level).length;
  return (
    <span aria-hidden="true" className={cn("relative inline-flex shrink-0 items-center justify-center", className)} style={{ width: size, height: size }}>
      {glow && (
        <span className="absolute inset-[-15%] rounded-full blur-xl"
          style={{ background: `radial-gradient(circle, ${ink.glow}70 0%, transparent 65%)` }} />
      )}
      {/* eslint-disable-next-line @next/next/no-img-element -- small static art, already optimized */}
      <img src={levelShieldSrc(level)} alt="" width={size} height={size} draggable={false}
        className="absolute inset-0 h-full w-full object-contain"
        style={{ filter: `drop-shadow(0 ${Math.max(2, size / 24)}px ${Math.max(4, size / 10)}px rgba(0,0,0,0.5))` }} />
      <span className="relative font-sans font-black leading-none tabular-nums"
        style={{
          fontSize: size * (digits > 2 ? 0.26 : digits > 1 ? 0.33 : 0.4),
          color: ink.color,
          WebkitTextStroke: `${Math.max(1, size / 40)}px ${ink.stroke}`,
          paintOrder: "stroke fill",
          textShadow: `0 ${Math.max(1, size / 48)}px ${Math.max(2, size / 20)}px rgba(0,0,0,0.55)`,
        }}>
        {level}
      </span>
    </span>
  );
}
