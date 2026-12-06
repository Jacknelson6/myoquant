import { cn } from "@/lib/utils";
import { BADGE_TIERS, type BadgeId } from "@/lib/progress/badges";
import { artSources } from "@/lib/progress/art-sources";
import { badgeArtSrc, bandGlow, levelShieldSrc, REWARD_ACCENT, tierGlow, tint } from "@/lib/progress/art";

/** Tiers count from 1; anything outside the range reads as the nearest tier. */
const tierIndex = (tier: number) => Math.min(BADGE_TIERS.length, Math.max(1, tier)) - 1;

export const tierName = (tier: number) => BADGE_TIERS[tierIndex(tier)];

/** A soft ember bloom so the glowing art floats on the dark background, like the streak flame. */
const lift = (size: number) => `drop-shadow(0 0 ${Math.max(2, size / 14)}px ${tint(REWARD_ACCENT, 30)})`;

/**
 * A badge's art at its tier: its symbol as a glowing ember object, from dim coal red through ember orange and bright
 * orange to white-hot. Locked badges show as a dim desaturated silhouette. `glow` adds an ember halo that grows with the tier.
 */
export function BadgeArt({ id, tier, size = 72, glow = false, className }: { id: BadgeId; tier: number; size?: number; glow?: boolean; className?: string }) {
  const locked = tier === 0;
  return (
    <span aria-hidden="true" className={cn("relative inline-flex shrink-0 items-center justify-center", className)}
      style={{ width: size, height: size }}>
      {glow && !locked && (
        <span className="absolute inset-[-10%] rounded-full blur-xl"
          style={{ background: `radial-gradient(circle, ${tint(REWARD_ACCENT, tierGlow(tier))} 0%, transparent 65%)` }} />
      )}
      {/* eslint-disable-next-line @next/next/no-img-element -- small static art, already optimized */}
      <img {...artSources(badgeArtSrc(id, tier), size)} alt="" width={size} height={size} draggable={false} loading="lazy" decoding="async"
        className="relative h-full w-full object-contain"
        style={locked ? { filter: "grayscale(1) brightness(0.45) contrast(0.85)", opacity: 0.3 } : { filter: lift(size) }} />
    </span>
  );
}

/** The level crest (an ember flame that grows per band), with the level set in Geist Mono, light and tabular, on its calm centre. */
export function LevelShield({ level, size = 64, glow = false, className }: { level: number; size?: number; glow?: boolean; className?: string }) {
  const digits = String(level).length;
  return (
    <span aria-hidden="true" className={cn("relative inline-flex shrink-0 items-center justify-center", className)} style={{ width: size, height: size }}>
      {glow && (
        <span className="absolute inset-[-10%] rounded-full blur-xl"
          style={{ background: `radial-gradient(circle, ${tint(REWARD_ACCENT, bandGlow(level))} 0%, transparent 65%)` }} />
      )}
      {/* eslint-disable-next-line @next/next/no-img-element -- small static art, already optimized */}
      <img {...artSources(levelShieldSrc(level), size)} alt="" width={size} height={size} draggable={false} loading="lazy" decoding="async"
        className="absolute inset-0 h-full w-full object-contain" style={{ filter: lift(size) }} />
      <span className="relative font-mono font-light leading-none tracking-[-0.04em] text-foreground tabular-nums"
        style={{
          fontSize: size * (digits > 2 ? 0.24 : digits > 1 ? 0.3 : 0.36),
          // The crest's calm centre sits a little below the middle, under its flame tongues.
          transform: `translateY(${size * 0.08}px)`,
          textShadow: `0 ${Math.max(1, size / 64)}px ${Math.max(2, size / 24)}px rgba(0,0,0,0.6)`,
        }}>
        {level}
      </span>
    </span>
  );
}
