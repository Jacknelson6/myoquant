// Recovery data never reaches an AI system (Oura API agreement 4(a)(iii), 6(g), 2(c); spec #52). Every AI
// connector response and every weekly-review input goes through scrubRecoveryData, which removes wearable readiness
// snapshots and the Coach line a low reading produces, wherever they sit in the payload. A snapshot built from the
// lifter's own Rest day check-in answers (source "checkin", spec #81) is the lifter's data, not a wearable's, so it
// goes through with only its check-in fields (ADR 0004 still holds: no Oura number ever passes).
import { READINESS_HOLD_REASON } from "../training/engine/progression.ts";
import type { ReadinessSnapshot } from "../training/types.ts";

/** What replaces the readiness Coach line: true (the load is held) without saying why. */
export const NEUTRAL_HOLD_REASON = "The weight stays where it was.";

/** Keys that carry wearable data. Dropped wherever they appear. */
const RECOVERY_KEYS = new Set(["readiness", "recoveryDays", "recovery_days"]);

/** A deep copy of `value` with every readiness snapshot removed and the readiness Coach line made neutral. */
export function scrubRecoveryData<T>(value: T): T {
  return scrub(value) as T;
}

function scrub(value: unknown): unknown {
  if (typeof value === "string") return value === READINESS_HOLD_REASON ? NEUTRAL_HOLD_REASON : value;
  if (Array.isArray(value)) return value.map(scrub);
  if (value && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      if (k === "readiness" && isCheckinSnapshot(v)) out[k] = checkinFields(v);
      else if (!RECOVERY_KEYS.has(k)) out[k] = scrub(v);
    }
    return out;
  }
  return value;
}

const isCheckinSnapshot = (v: unknown): v is ReadinessSnapshot =>
  !!v && typeof v === "object" && (v as { source?: unknown }).source === "checkin";

/** The fields a check-in snapshot is made of; wearable numbers (score, sleep minutes, HRV, resting HR) never pass. */
function checkinFields(r: ReadinessSnapshot): Partial<ReadinessSnapshot> {
  const keys = ["day", "source", "level", "sleep", "energy", "lowDays3", "lowDays7", "ignored"] as const;
  return Object.fromEntries(keys.filter(k => r[k] !== undefined).map(k => [k, r[k]]));
}
