import type { TrainingAge, UserProfile, WeightUnit } from "../training/types";
import data from "./standards/openpowerlifting.json";

/**
 * "How you compare": where a lift sits among competitive raw powerlifters of the same sex, bodyweight class and
 * age band. Numbers come only from the precomputed OpenPowerlifting table (see standards/README.md); a lift or a
 * group without data gets no comparison, never an invented one.
 */

export type LiftKey = "squat" | "bench" | "deadlift";
export type StandardSex = "male" | "female";
export type BandName = "Beginner" | "Novice" | "Intermediate" | "Advanced" | "Elite";

export interface StandardsCell { n: number; p: number[] }
export interface StandardsTable {
  source: string;
  snapshot: string;
  /** The percentiles each cell's `p` lists, ascending. */
  percentiles: number[];
  /** Cells with fewer lifters than this are skipped (the all-ages cell is tried next). */
  minSample: number;
  /** Bodyweight class upper bounds in kg; above the last one is `<last>+`. */
  classes: Record<StandardSex, number[]>;
  /** Age bands by inclusive upper age, ascending. */
  ageBands: { key: string; max: number }[];
  /** lift -> sex -> weight class -> age band (or "all") -> kg at each percentile. */
  cells: Record<LiftKey, Record<StandardSex, Record<string, Record<string, StandardsCell>>>>;
}

export const STANDARDS = data as StandardsTable;

/** Only lifts performed the way they are in a meet. Variations (close grip, front squat, RDL) have no standard. */
const LIFT_KEYS: Record<string, LiftKey> = {
  "bb-back-squat": "squat",
  "bb-flat-bench": "bench",
  "bb-conventional-deadlift": "deadlift",
  "bb-sumo-deadlift": "deadlift",
};
export const liftKeyOf = (exerciseId: string): LiftKey | null => LIFT_KEYS[exerciseId] ?? null;

/** Band floors on the competitive percentile. Our own convention, documented in standards/README.md. */
export const BANDS: { name: BandName; floor: number }[] = [
  { name: "Beginner", floor: 0 },
  { name: "Novice", floor: 5 },
  { name: "Intermediate", floor: 20 },
  { name: "Advanced", floor: 50 },
  { name: "Elite", floor: 80 },
];

export function bandFor(percentile: number): BandName {
  let band = BANDS[0].name;
  for (const b of BANDS) if (percentile >= b.floor) band = b.name;
  return band;
}

const bandIndex = (name: BandName) => BANDS.findIndex((b) => b.name === name);

/** The bands a lifter of this training experience usually sits in. Experience never moves the percentile. */
export function expectedBands(age: TrainingAge): [BandName, BandName] {
  if (age === "beginner") return ["Beginner", "Novice"];
  if (age === "advanced") return ["Intermediate", "Advanced"];
  return ["Novice", "Intermediate"];
}

export interface Percentile { value: number; below: boolean; above: boolean }

/** Linear interpolation on the percentile curve; outside the table it clamps and says so. */
export function percentileOf(kg: number, p: number[], percentiles: number[]): Percentile {
  const last = p.length - 1;
  if (kg < p[0]) return { value: percentiles[0], below: true, above: false };
  if (kg > p[last]) return { value: percentiles[last], below: false, above: true };
  for (let i = 0; i < last; i++) {
    if (kg <= p[i + 1]) {
      const span = p[i + 1] - p[i];
      const t = span > 0 ? (kg - p[i]) / span : 0;
      return { value: Math.round((percentiles[i] + t * (percentiles[i + 1] - percentiles[i])) * 10) / 10, below: false, above: false };
    }
  }
  return { value: percentiles[last], below: false, above: false };
}

/** The weight (kg) at a given percentile, interpolated. */
function kgAtPercentile(target: number, p: number[], percentiles: number[]): number | null {
  for (let i = 0; i < percentiles.length; i++) {
    if (percentiles[i] === target) return p[i];
    if (i > 0 && percentiles[i] > target) {
      const t = (target - percentiles[i - 1]) / (percentiles[i] - percentiles[i - 1]);
      return p[i - 1] + t * (p[i] - p[i - 1]);
    }
  }
  return null;
}

const KG_PER_LB = 0.45359237;
export const toKg = (w: number, unit: WeightUnit) => (unit === "lbs" ? w * KG_PER_LB : w);
/** Round a target up to a loadable jump: 2.5 kg or 5 lb. */
const fromKgRoundedUp = (kg: number, unit: WeightUnit) =>
  unit === "lbs" ? Math.ceil(kg / KG_PER_LB / 5 - 1e-9) * 5 : Math.ceil(kg / 2.5 - 1e-9) * 2.5;

export type ComparisonFields = Pick<UserProfile, "bodyweight" | "sex" | "birthYear">;
export type MissingField = "bodyweight" | "sex" | "birthYear";
export type ComparisonState =
  | { kind: "no-data" }
  | { kind: "hidden" }
  | { kind: "needs-profile"; missing: MissingField[] }
  | { kind: "ready"; lift: LiftKey };

/** What the comparison panel should show for a lift, before any numbers are looked up. */
export function comparisonState(exerciseId: string, profile: Partial<ComparisonFields> | null | undefined): ComparisonState {
  const lift = liftKeyOf(exerciseId);
  if (!lift) return { kind: "no-data" };
  if (profile?.sex === "unspecified") return { kind: "hidden" };
  const missing: MissingField[] = [];
  if (!profile?.bodyweight || profile.bodyweight <= 0) missing.push("bodyweight");
  if (!profile?.sex) missing.push("sex");
  if (!profile?.birthYear) missing.push("birthYear");
  return missing.length ? { kind: "needs-profile", missing } : { kind: "ready", lift };
}

export interface Comparison {
  percentile: Percentile;
  band: BandName;
  /** The next band and the weight (lifter's unit) that reaches it; null at Elite. */
  next: { band: BandName; weight: number } | null;
  expected: [BandName, BandName];
  versusExpected: "ahead" | "on track" | "building";
  weightClass: string;
  ageBand: string;
  /** The age band had too few lifters, so all ages in the class were used. */
  ageFallback: boolean;
  sample: number;
}

export interface ComparisonProfile {
  sex: StandardSex;
  bodyweight: number;
  birthYear: number;
  trainingAge: TrainingAge;
  weightUnit: WeightUnit;
}

function weightClassOf(bodyweightKg: number, bounds: number[]): string {
  for (const b of bounds) if (bodyweightKg <= b) return String(b);
  return `${bounds[bounds.length - 1]}+`;
}

/** Compare an estimated max (lifter's unit) with the table, or null when the table has no group for this lifter. */
export function comparisonFor(e1rm: number, lift: LiftKey, profile: ComparisonProfile, year: number,
  table: StandardsTable = STANDARDS): Comparison | null {
  const weightClass = weightClassOf(toKg(profile.bodyweight, profile.weightUnit), table.classes[profile.sex]);
  const groups = table.cells[lift]?.[profile.sex]?.[weightClass];
  if (!groups) return null;
  const age = year - profile.birthYear;
  const ageBand = (table.ageBands.find((b) => age <= b.max) ?? table.ageBands[table.ageBands.length - 1]).key;
  const exact = groups[ageBand];
  const useExact = !!exact && exact.n >= table.minSample;
  const cell = useExact ? exact : groups.all;
  if (!cell || cell.n < table.minSample) return null;

  const percentile = percentileOf(toKg(e1rm, profile.weightUnit), cell.p, table.percentiles);
  const band = bandFor(percentile.value);
  const nextBand = BANDS[bandIndex(band) + 1];
  const nextKg = nextBand ? kgAtPercentile(nextBand.floor, cell.p, table.percentiles) : null;
  const expected = expectedBands(profile.trainingAge);
  const i = bandIndex(band);
  return {
    percentile, band, expected,
    next: nextBand && nextKg !== null ? { band: nextBand.name, weight: fromKgRoundedUp(nextKg, profile.weightUnit) } : null,
    versusExpected: i > bandIndex(expected[1]) ? "ahead" : i < bandIndex(expected[0]) ? "building" : "on track",
    weightClass, ageBand: useExact ? ageBand : "all", ageFallback: !useExact, sample: cell.n,
  };
}

/** "Stronger than about 60% of lifters like you", honest at the ends of the table. */
export function percentileSentence(p: Percentile): string {
  if (p.below) return `Stronger than fewer than ${p.value}% of lifters like you`;
  if (p.above) return `Stronger than more than ${p.value}% of lifters like you`;
  return `Stronger than about ${Math.round(p.value / 5) * 5}% of lifters like you`;
}
