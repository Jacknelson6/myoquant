import type { MusclePriority } from "@/lib/store";
import type { Tone } from "@/components/ui";

/** The five Muscle priorities, highest first, with the plain-English line each tier shows. */
export const TIERS: { priority: MusclePriority; label: string; desc: string; dot: string }[] = [
  { priority: "top", label: "Emphasize", desc: "Most sets, trained most often", dot: "bg-foreground" },
  { priority: "high", label: "Grow", desc: "Above-average sets", dot: "bg-foreground/75" },
  { priority: "normal", label: "Train", desc: "Standard sets, still growing week to week", dot: "bg-foreground/50" },
  { priority: "maintenance", label: "Maintain", desc: "Just enough to keep what you have", dot: "bg-foreground/25" },
  { priority: "none", label: "Skip", desc: "Not trained this block", dot: "bg-text-disabled" },
];

export const PRIORITY_LABEL: Record<MusclePriority, string> = {
  top: "Emphasize",
  high: "Grow",
  normal: "Train",
  maintenance: "Maintain",
  none: "Skip",
};

/** Tap order on the priorities board: Skip, then up one tier per tap, back to Skip after Emphasize. */
export const PRIORITY_CYCLE: MusclePriority[] = ["none", "maintenance", "normal", "high", "top"];

export const ZONE_TONE: Record<string, Tone> = {
  "Too little": "neutral",
  Maintain: "ok",
  Growing: "good",
  "Pushing it": "warn",
  "Too much": "bad",
};

export const TRAINING_DAY_OPTIONS = [2, 3, 4, 5, 6, 7];
export const DURATION_OPTIONS = [4, 5, 6, 7, 8];

export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
