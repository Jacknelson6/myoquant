// Badge catalog: what each Badge counts and the thresholds of its tiers. Like XP, a Badge is derived from Session
// history (see engine.ts), never stored; only "claimed" and "opened" ids live in progressSeen.

export type BadgeId =
  | "first-session" | "sessions" | "perfect-weeks" | "streak" | "personal-bests"
  | "mesocycles" | "deloads" | "every-muscle" | "comeback";

/** Tier colours, in order. A Badge with fewer tiers uses the first ones. */
export const BADGE_TIERS = ["Bronze", "Silver", "Gold", "Gem"] as const;

export interface BadgeDef {
  id: BadgeId;
  name: string;
  /** What `value` counts, singular and plural, for "3 of 4 perfect weeks". */
  unit: [string, string];
  /** Value needed for each tier, ascending. */
  thresholds: number[];
  /** One line: how to earn the tier that needs `n`. */
  howToEarn: (n: number) => string;
  /** One line about what the lifter did to earn the tier that needs `n`, for the unlock screen. */
  earnedLine: (n: number) => string;
}

/** A break this long or longer before a Session makes it a comeback. */
export const COMEBACK_DAYS = 14;

const times = (n: number, one: string, many: string) => (n === 1 ? one : `${n} ${many}`);

/** Every Badge, in grid order. Change badge tuning here and nowhere else. */
export const BADGES: readonly BadgeDef[] = [
  { id: "first-session", name: "First session", unit: ["session", "sessions"], thresholds: [1],
    howToEarn: () => "Finish your first session.", earnedLine: () => "You finished your first session." },
  { id: "sessions", name: "Regular", unit: ["session", "sessions"], thresholds: [10, 25, 50, 100],
    howToEarn: n => `Finish ${n} sessions.`, earnedLine: n => `You finished ${n} sessions.` },
  { id: "perfect-weeks", name: "Perfect week", unit: ["perfect week", "perfect weeks"], thresholds: [1, 4, 12, 26],
    howToEarn: n => `Finish every planned session in ${times(n, "a week", "weeks")}.`,
    earnedLine: n => (n === 1 ? "You finished every planned session in a week." : `You had ${n} perfect weeks.`) },
  { id: "streak", name: "On a roll", unit: ["week", "weeks"], thresholds: [2, 4, 8, 16],
    howToEarn: n => `Reach a ${n} week streak.`, earnedLine: n => `You reached a ${n} week streak.` },
  { id: "personal-bests", name: "Personal best", unit: ["personal best", "personal bests"], thresholds: [1, 10, 25, 50],
    howToEarn: n => (n === 1 ? "Beat your best on any lift." : `Set ${n} personal bests.`),
    earnedLine: n => (n === 1 ? "You beat your best on a lift." : `You set ${n} personal bests.`) },
  { id: "mesocycles", name: "Block finisher", unit: ["block", "blocks"], thresholds: [1, 3, 6, 10],
    howToEarn: n => `Finish every session of ${times(n, "a mesocycle", "mesocycles")}.`,
    earnedLine: n => (n === 1 ? "You finished every session of a mesocycle." : `You finished ${n} mesocycles.`) },
  { id: "deloads", name: "Recharged", unit: ["deload", "deloads"], thresholds: [1, 3, 6, 10],
    howToEarn: n => `Finish every session of ${times(n, "a deload week", "deload weeks")}.`,
    earnedLine: n => (n === 1 ? "You finished a deload week." : `You finished ${n} deload weeks.`) },
  { id: "every-muscle", name: "Full coverage", unit: ["week", "weeks"], thresholds: [1, 4, 12],
    howToEarn: n => `Train every muscle group in ${times(n, "one week", "weeks")}.`,
    earnedLine: n => `You trained every muscle group in ${times(n, "one week", "weeks")}.` },
  { id: "comeback", name: "Comeback", unit: ["comeback", "comebacks"], thresholds: [1, 3, 5],
    howToEarn: n => `Train again after a break of ${COMEBACK_DAYS} days or more${n === 1 ? "" : `, ${n} times`}.`,
    earnedLine: n => `You came back after a break of ${COMEBACK_DAYS} days or more${n === 1 ? "" : `, ${n} times`}.` },
];

export interface BadgeProgress {
  id: BadgeId;
  /** Tiers earned: 0 is locked. */
  tier: number;
  tiers: number;
  /** What the Badge counts so far. */
  value: number;
  /** Value the next tier needs, or null when every tier is earned. */
  next: number | null;
  /** 0 to 1 toward the next tier from the last one earned; 1 when every tier is earned. */
  toNext: number;
  /** When the current tier was earned: the finish time of the Session that crossed it. Null while locked. */
  earnedAt: number | null;
}

/** Each Badge's progress for the values it counts. The engine fills in `earnedAt`. */
export function badgesFor(values: Record<BadgeId, number>): Omit<BadgeProgress, "earnedAt">[] {
  return BADGES.map(({ id, thresholds }) => {
    const value = values[id];
    const tier = thresholds.filter(t => value >= t).length;
    const next = thresholds[tier] ?? null;
    const floor = tier > 0 ? thresholds[tier - 1] : 0;
    const toNext = next === null ? 1 : Math.max(0, Math.min(1, (value - floor) / (next - floor)));
    return { id, tier, tiers: thresholds.length, value, next, toNext };
  });
}

export const badgeDef = (id: BadgeId): BadgeDef => BADGES.find(b => b.id === id)!;

/** The progressSeen id for one earned tier. */
export const badgeSeenId = (id: BadgeId, tier: number) => `badge:${id}:${tier}`;
