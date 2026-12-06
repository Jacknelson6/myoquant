// Eating phase effects on volume and progression. The one table for these numbers; nothing else hard-codes them.
import type { UserProfile, VolumeLandmarks } from "../types.ts";

export type DietPhase = UserProfile["dietPhase"];

export interface PhaseEffect {
  /** Multipliers on the lifter's landmarks: Keep (mv), Grow (mev), Sweet spot (mav), Limit (mrv). */
  mv: number; mev: number; mav: number; mrv: number;
  /** Which end of a weekly set change range to take (SoHT Tables 2.2 and 2.3). */
  setStep: "low" | "middle" | "high";
  /** Extra reps above the rep range a lift climbs before load goes up (0 = add load as soon as reps pass the top). */
  loadRepBuffer: number;
}

/**
 * Source: Renaissance Periodization (Israetel, Hoffmann and Smith, Scientific Principles of Hypertrophy Training,
 * the volume landmark chapters, VL 75-79; and RP's published volume landmark guides). In a calorie deficit recovery
 * capacity drops, so the most a muscle can recover from (Limit) and the sweet spot come down, weekly sets climb more
 * slowly and holding load is favoured over adding it. In a surplus recovery improves, so the Limit can sit higher and
 * sets can climb at the high end. RP gives the direction, not exact percentages; these are modest, fixed picks:
 * - Cutting: Sweet spot and Limit -15%. Keep and Grow stay. Low end of every set change. Reps climb 2 past the
 *   top of the range before load goes up.
 * - Maintaining: the baseline.
 * - Gaining: Sweet spot +5%, Limit +10%. Keep and Grow stay. High end of every set change.
 */
export const PHASE_EFFECTS: Record<DietPhase, PhaseEffect> = {
  hypocaloric: { mv: 1, mev: 1, mav: 0.85, mrv: 0.85, setStep: "low", loadRepBuffer: 2 },
  maintenance: { mv: 1, mev: 1, mav: 1, mrv: 1, setStep: "middle", loadRepBuffer: 0 },
  hypercaloric: { mv: 1, mev: 1, mav: 1.05, mrv: 1.1, setStep: "high", loadRepBuffer: 0 },
};

/** The lifter's landmarks shifted for the eating phase. Results stay in order: mv <= mev <= mav <= mrv. */
export function landmarksFor(base: VolumeLandmarks, dietPhase: DietPhase): VolumeLandmarks {
  const e = PHASE_EFFECTS[dietPhase] ?? PHASE_EFFECTS.maintenance;
  let mv = Math.round(base.mv * e.mv), mev = Math.round(base.mev * e.mev);
  let mav = Math.round(base.mav * e.mav), mrv = Math.round(base.mrv * e.mrv);
  mev = Math.min(mev, mav);
  mav = Math.max(mav, mev);
  mrv = Math.max(mrv, mav);
  mv = Math.min(mv, mev);
  return { mv, mev, mav, mrv };
}

/** Picks from a [low, high] set change range by phase; maintaining takes the middle, rounded down. */
export function pickForPhase([lo, hi]: [number, number], dietPhase: DietPhase): number {
  const step = (PHASE_EFFECTS[dietPhase] ?? PHASE_EFFECTS.maintenance).setStep;
  return step === "high" ? hi : step === "low" ? lo : Math.floor((lo + hi) / 2);
}
