import type { LocalDate } from "./types.ts";

export const PRESET_TARGETS = [
  "energy drink or pre-workout",
  "a cup of coffee",
  "a full glass of water",
  "a toothbrush with toothpaste on it",
  "the sky, from outside",
  "running shoes on your feet",
];

function fnv1a(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}

/** Same target all morning for a seed, different across days. The server seeds it with a secret, so only it can know the pick. */
export function pickTarget(seed: string, d: LocalDate, targets: string[]): string | null {
  if (targets.length === 0) return null;
  return targets[fnv1a(`${seed}:${d}`) % targets.length];
}
