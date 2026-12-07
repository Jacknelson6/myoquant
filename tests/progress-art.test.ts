import assert from "node:assert/strict";
import test from "node:test";
import {
  BAND_GLOW, badgeArtSrc, bandGlow, LEVEL_BANDS, levelBand, levelFraction, levelShieldSrc, REWARD_ACCENT,
  TIER_GLOW, tierGlow, tierKey, TIER_KEYS, tint,
} from "../src/lib/progress/art.ts";
import { BADGE_TIERS, BADGES } from "../src/lib/progress/badges.ts";
import { levelBarFill, levelSize } from "../src/lib/progress/engine.ts";

test("every badge tier maps to its own art file, in tier order", () => {
  assert.equal(TIER_KEYS.length, BADGE_TIERS.length);
  assert.deepEqual([1, 2, 3, 4].map(tierKey), ["bronze", "silver", "gold", "gem"]);
  for (const b of BADGES) {
    const srcs = [1, 2, 3, 4].map(t => badgeArtSrc(b.id, t));
    assert.equal(new Set(srcs).size, 4);
    assert.equal(srcs[0], `/badges/${b.id}-bronze.webp`);
    assert.equal(srcs[3], `/badges/${b.id}-gem.webp`);
  }
});

test("a locked or out of range tier reads as the nearest tier", () => {
  assert.equal(tierKey(0), "bronze");
  assert.equal(tierKey(-3), "bronze");
  assert.equal(tierKey(9), "gem");
  assert.equal(badgeArtSrc("streak", 0), "/badges/streak-bronze.webp");
});

test("level shields escalate by band", () => {
  const cases: [number, string][] = [
    [1, "bronze"], [4, "bronze"], [5, "silver"], [9, "silver"], [10, "gold"], [14, "gold"],
    [15, "emerald"], [19, "emerald"], [20, "diamond"], [57, "diamond"],
  ];
  for (const [level, band] of cases) assert.equal(levelBand(level), band, `level ${level}`);
  assert.equal(levelBand(0), "bronze");
  assert.equal(levelShieldSrc(12), "/levels/shield-gold.webp");
  assert.equal(new Set(LEVEL_BANDS.map(b => b.key)).size, LEVEL_BANDS.length);
});

test("the level bar fraction stays between 0 and 1", () => {
  assert.equal(levelFraction({ intoLevel: 0, toNextLevel: 300 }), 0);
  assert.equal(levelFraction({ intoLevel: 150, toNextLevel: 150 }), 0.5);
  assert.equal(levelFraction({ intoLevel: 0, toNextLevel: 0 }), 0);
});

test("the claim bar fills forward inside a level and restarts empty after a level up", () => {
  const size = levelSize(1);
  assert.deepEqual(levelBarFill(0, size / 2), { level: 1, from: 0, to: 0.5, fromXp: 0, toXp: size / 2, size });
  const within = levelBarFill(size / 4, size / 4);
  assert.equal(within.level, 1);
  assert.equal(within.from, 0.25);
  assert.equal(within.to, 0.5);
  const crossed = levelBarFill(size - 10, 20);
  assert.equal(crossed.level, 2);
  assert.equal(crossed.from, 0);
  assert.ok(crossed.to > 0 && crossed.to < 1);
  assert.equal(crossed.fromXp, 0);
  assert.equal(crossed.toXp, 10);
  assert.equal(crossed.size, levelSize(2));
  assert.deepEqual(levelBarFill(100, -50), { level: 1, from: 100 / size, to: 100 / size, fromXp: 100, toXp: 100, size });
});

test("rewards use one accent, the ember token, and escalate only through glow strength", () => {
  assert.equal(REWARD_ACCENT, "var(--color-ember)");
  const tiers = TIER_KEYS.map(k => TIER_GLOW[k]);
  assert.deepEqual(tiers, [...tiers].sort((a, b) => a - b));
  assert.equal(new Set(tiers).size, tiers.length);
  const bands = LEVEL_BANDS.map(b => BAND_GLOW[b.key]);
  assert.deepEqual(bands, [...bands].sort((a, b) => a - b));
  assert.equal(new Set(bands).size, bands.length);
  assert.equal(tierGlow(0), TIER_GLOW.bronze);
  assert.equal(tierGlow(9), TIER_GLOW.gem);
  assert.equal(bandGlow(22), BAND_GLOW.diamond);
});

test("a tint mixes a token toward transparent within 0 to 100 percent", () => {
  assert.equal(tint("var(--color-ember)", 30), "color-mix(in oklab, var(--color-ember) 30%, transparent)");
  assert.equal(tint("var(--color-ember)", 140), "color-mix(in oklab, var(--color-ember) 100%, transparent)");
  assert.equal(tint("var(--color-ember)", -5), "color-mix(in oklab, var(--color-ember) 0%, transparent)");
});
