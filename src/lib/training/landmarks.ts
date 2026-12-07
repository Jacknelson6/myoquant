// Effective volume landmarks: the one answer to "what are this lifter's Keep, Grow, Sweet spot and Limit right now".
// Order: experience defaults, then the learned Limit (engine/adapt.ts), and a lifter override (Settings > Advanced)
// wins over both; then the eating phase (engine/phase.ts). The app and the AI connector both read these.
import { ALL_MUSCLE_GROUPS, type Exercise, type Mesocycle, type MuscleGroup, type RestCheckin, type UserProfile, type VolumeLandmarks } from "./types.ts";
import { VOLUME_DEFAULTS } from "../volume-defaults.ts";
import { getExerciseById } from "../exercises.ts";
import { learnLimits, shiftLandmarks, type LimitChange } from "./engine/adapt.ts";
import { landmarksFor } from "./engine/phase.ts";

type Lookup = (exerciseId: string) => Exercise | undefined;

export interface LandmarkContext {
  profile: Pick<UserProfile, "trainingAge" | "dietPhase"> & { volumeLandmarks?: Partial<Record<MuscleGroup, unknown>> | null };
  /** Every block, for the learned Limit. Absent or empty means experience defaults only. */
  mesocycles?: Mesocycle[];
  lookup?: Lookup;
  /** Learn only from what a decision for this week of this block could have known. */
  until?: { mesocycleId: string; week: number };
  /** Rest day check-ins: lingering soreness and quick recovery teach the learned Limit too. */
  restCheckins?: readonly RestCheckin[];
}

const valid = (l: unknown): l is VolumeLandmarks => {
  const v = l as Partial<VolumeLandmarks> | null | undefined;
  return !!v && [v.mv, v.mev, v.mav, v.mrv].every(n => typeof n === "number" && Number.isFinite(n));
};
const same = (a: VolumeLandmarks, b: VolumeLandmarks) => a.mv === b.mv && a.mev === b.mev && a.mav === b.mav && a.mrv === b.mrv;

/** True when the numbers are some experience level's defaults for the muscle (what onboarding and Reset store). */
export function isExperienceDefault(muscle: MuscleGroup, l: VolumeLandmarks): boolean {
  return Object.values(VOLUME_DEFAULTS).some(d => d[muscle] && same(d[muscle], l));
}

/**
 * Muscles the lifter set by hand. The profile stores a full copy of the landmarks, so a stored muscle counts as an
 * override only when it matches no experience level's defaults; that keeps it when experience changes.
 */
export function lifterOverrides(profile: LandmarkContext["profile"]): Partial<Record<MuscleGroup, VolumeLandmarks>> {
  const out: Partial<Record<MuscleGroup, VolumeLandmarks>> = {};
  for (const m of ALL_MUSCLE_GROUPS) {
    const stored = profile.volumeLandmarks?.[m];
    if (valid(stored) && !isExperienceDefault(m, stored)) out[m] = { mv: stored.mv, mev: stored.mev, mav: stored.mav, mrv: stored.mrv };
  }
  return out;
}

const defaultsFor = (profile: LandmarkContext["profile"]) => VOLUME_DEFAULTS[profile.trainingAge] ?? VOLUME_DEFAULTS.intermediate;

function learned(ctx: LandmarkContext) {
  return learnLimits({ mesocycles: ctx.mesocycles ?? [], lookup: ctx.lookup ?? getExerciseById, defaults: defaultsFor(ctx.profile), until: ctx.until, restCheckins: ctx.restCheckins });
}

/** Experience defaults plus the learned Limit, before overrides and the eating phase (the Advanced editor's "auto"). */
export function automaticLandmarks(ctx: LandmarkContext): Record<MuscleGroup, VolumeLandmarks> {
  const defaults = defaultsFor(ctx.profile);
  const learnt = ctx.mesocycles?.length ? learned(ctx) : undefined;
  return Object.fromEntries(ALL_MUSCLE_GROUPS.map(m => [m, shiftLandmarks(defaults[m], learnt?.[m].shift ?? 0)])) as Record<MuscleGroup, VolumeLandmarks>;
}

/** The lifter's landmarks before the eating phase: overrides win over the automatic ones. The weekly set decision takes these. */
export function baseLandmarks(ctx: LandmarkContext): Record<MuscleGroup, VolumeLandmarks> {
  const auto = automaticLandmarks(ctx);
  return { ...auto, ...lifterOverrides(ctx.profile) };
}

/** What planning, limits and charts use: base landmarks shifted for the eating phase. */
export function effectiveLandmarks(ctx: LandmarkContext): Record<MuscleGroup, VolumeLandmarks> {
  const base = baseLandmarks(ctx);
  return Object.fromEntries(ALL_MUSCLE_GROUPS.map(m => [m, landmarksFor(base[m], ctx.profile.dietPhase)])) as Record<MuscleGroup, VolumeLandmarks>;
}

/** Every learned Limit change, oldest first, for muscles the lifter has not overridden. */
export function limitChanges(ctx: LandmarkContext): LimitChange[] {
  if (!ctx.mesocycles?.length) return [];
  const overridden = lifterOverrides(ctx.profile);
  const all = learned(ctx);
  return ALL_MUSCLE_GROUPS.filter(m => !overridden[m]).flatMap(m => all[m].changes);
}

/** One plain line for a change, in glossary words. */
export function limitChangeLine(change: LimitChange): string {
  const n = Math.abs(change.delta), sets = n === 1 ? "1 set" : `${n} sets`;
  return change.delta > 0
    ? `${change.muscle} recovers fast, so your limit went up ${sets}.`
    : `${change.muscle} needed more time to recover, so your limit came down ${sets}.`;
}

/**
 * The one line Home shows for a learned change, once: a mid-block change during the week it applies, a block-end
 * change while that block shows as finished. With several, the biggest move wins.
 */
export function limitLineFor(changes: LimitChange[], at: { mesocycleId: string; week: number; blockComplete: boolean }): string | null {
  const now = changes.filter(c => c.mesocycleId === at.mesocycleId && (at.blockComplete ? c.week >= at.week : c.week === at.week));
  if (!now.length) return null;
  return limitChangeLine([...now].sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta))[0]);
}
