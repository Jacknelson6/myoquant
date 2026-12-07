import { ALL_MUSCLE_GROUPS, type MuscleGroup, type TrainingAge, type VolumeLandmarks } from "./training/types";
import { VOLUME_DEFAULTS } from "./volume-defaults";

/** The one weight unit used whenever a profile has none yet. */
export const DEFAULT_WEIGHT_UNIT = "kg" as const;

const valid = (l: unknown): l is VolumeLandmarks => {
  const v = l as Partial<VolumeLandmarks> | null | undefined;
  return !!v && [v.mv, v.mev, v.mav, v.mrv].every((n) => typeof n === "number" && Number.isFinite(n));
};

/** Stored landmarks with defaults filled in for any missing or malformed muscle. */
export function landmarksWithDefaults(
  trainingAge: TrainingAge,
  stored: Partial<Record<MuscleGroup, unknown>> | null | undefined,
): Record<MuscleGroup, VolumeLandmarks> {
  const defaults = VOLUME_DEFAULTS[trainingAge];
  const out = {} as Record<MuscleGroup, VolumeLandmarks>;
  for (const m of ALL_MUSCLE_GROUPS) out[m] = valid(stored?.[m]) ? (stored![m] as VolumeLandmarks) : defaults[m];
  return out;
}

export function nameSaveResult(draft: string): { ok: true; name: string } | { ok: false; error: string } {
  const name = draft.trim();
  return name ? { ok: true, name } : { ok: false, error: "Enter a name to save it." };
}

type FieldResult = { ok: true; value: number | undefined } | { ok: false; error: string };

/** Bodyweight in the lifter's unit. Empty clears it. */
export function bodyweightSaveResult(draft: string, unit: "kg" | "lbs"): FieldResult {
  const text = draft.trim().replace(",", ".");
  if (!text) return { ok: true, value: undefined };
  const value = Number(text);
  const [min, max] = unit === "lbs" ? [66, 880] : [30, 400];
  if (!Number.isFinite(value) || value < min || value > max) return { ok: false, error: `Enter a bodyweight between ${min} and ${max} ${unit}.` };
  return { ok: true, value: Math.round(value * 10) / 10 };
}

/** A four-digit birth year, at least 13 years ago. Empty clears it. */
export function birthYearSaveResult(draft: string, currentYear: number): FieldResult {
  const text = draft.trim();
  if (!text) return { ok: true, value: undefined };
  const value = Number(text);
  if (!/^\d{4}$/.test(text) || value < currentYear - 100 || value > currentYear - 13) {
    return { ok: false, error: `Enter a year between ${currentYear - 100} and ${currentYear - 13}.` };
  }
  return { ok: true, value };
}
