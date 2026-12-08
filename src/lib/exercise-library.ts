import type { Exercise, MuscleGroup } from "./training/types.ts";

// The exercise library: every exercise grouped into a movement pattern, so Myo can demo the pattern and coach it with
// cues that stay true for every exercise in it. Pure, so the mapping is tested and shared by the UI.

export type MovementPattern =
  | "horizontal-push"
  | "chest-fly"
  | "vertical-push"
  | "lateral-raise"
  | "horizontal-pull"
  | "vertical-pull"
  | "shrug"
  | "squat"
  | "lunge"
  | "hinge"
  | "hip-thrust"
  | "leg-curl"
  | "leg-extension"
  | "curl"
  | "triceps"
  | "calf-raise"
  | "core";

/** Patterns in library order (upper push, upper pull, legs, arms, the rest), with short chip labels. */
export const PATTERNS: readonly { id: MovementPattern; label: string }[] = [
  { id: "horizontal-push", label: "Chest press" },
  { id: "chest-fly", label: "Fly" },
  { id: "vertical-push", label: "Overhead press" },
  { id: "lateral-raise", label: "Raise" },
  { id: "horizontal-pull", label: "Row" },
  { id: "vertical-pull", label: "Pulldown" },
  { id: "shrug", label: "Shrug and carry" },
  { id: "squat", label: "Squat" },
  { id: "lunge", label: "Single leg" },
  { id: "hinge", label: "Hinge" },
  { id: "hip-thrust", label: "Hip thrust" },
  { id: "leg-curl", label: "Leg curl" },
  { id: "leg-extension", label: "Leg extension" },
  { id: "curl", label: "Curl" },
  { id: "triceps", label: "Triceps" },
  { id: "calf-raise", label: "Calf raise" },
  { id: "core", label: "Core" },
];

export const PATTERN_IDS: readonly MovementPattern[] = PATTERNS.map((p) => p.id);

export const patternLabel = (id: MovementPattern): string => PATTERNS.find((p) => p.id === id)?.label ?? id;

/** Every built-in exercise, by pattern. A test checks each database id appears here. */
const MEMBERS: Record<MovementPattern, readonly string[]> = {
  "horizontal-push": [
    "bb-flat-bench", "bb-incline-bench", "bb-decline-bench", "bb-close-grip-bench", "db-flat-bench", "db-incline-bench",
    "db-decline-bench", "machine-chest-press", "push-up", "dips-chest",
  ],
  "chest-fly": ["cable-fly-mid", "cable-fly-low-to-high", "cable-fly-high-to-low", "db-fly", "pec-deck"],
  "vertical-push": ["bb-ohp", "db-ohp", "db-arnold-press", "machine-shoulder-press", "landmine-press", "bb-push-press", "bb-z-press"],
  "lateral-raise": [
    "db-lateral-raise", "cable-lateral-raise", "machine-lateral-raise", "db-front-raise", "cable-front-raise",
    "db-upright-row", "cable-upright-row", "db-lu-raise", "bb-upright-row",
  ],
  "horizontal-pull": [
    "db-rear-delt-fly", "cable-rear-delt-fly", "face-pull", "reverse-pec-deck", "bb-bent-row", "bb-pendlay-row", "db-row",
    "db-chest-supported-row", "cable-seated-row", "cable-single-arm-row", "machine-seated-row", "t-bar-row", "inverted-row",
    "meadows-row", "seal-row", "machine-high-row",
  ],
  "vertical-pull": [
    "pull-up", "chin-up", "lat-pulldown", "close-grip-pulldown", "single-arm-pulldown", "straight-arm-pulldown",
    "machine-pulldown", "assisted-pull-up",
  ],
  shrug: ["bb-shrug", "db-shrug", "farmer-carry"],
  squat: [
    "bb-back-squat", "bb-front-squat", "bb-hack-squat", "leg-press", "machine-hack-squat", "db-goblet-squat", "smith-squat",
    "pendulum-squat", "db-sumo-squat",
  ],
  lunge: ["db-bulgarian-split-squat", "bb-lunges", "db-lunges", "single-leg-press", "db-step-up"],
  hinge: [
    "rack-pull", "bb-rdl", "db-rdl", "db-single-leg-rdl", "bb-stiff-leg-deadlift", "bb-good-morning", "cable-pull-through",
    "bb-sumo-deadlift", "back-extension", "bb-conventional-deadlift",
  ],
  "hip-thrust": ["bb-hip-thrust", "db-hip-thrust", "machine-hip-thrust", "glute-bridge", "cable-kickback", "machine-cable-kickback", "machine-abduction"],
  "leg-curl": ["lying-leg-curl", "seated-leg-curl", "nordic-curl", "machine-glute-ham-raise"],
  "leg-extension": ["leg-extension", "sissy-squat"],
  curl: [
    "bb-curl", "ez-bar-curl", "db-curl", "db-hammer-curl", "db-incline-curl", "cable-curl", "cable-bayesian-curl", "preacher-curl",
    "db-preacher-curl", "machine-curl", "db-concentration-curl", "cable-rope-hammer-curl", "spider-curl",
  ],
  triceps: [
    "cable-pushdown", "cable-rope-pushdown", "cable-overhead-ext", "db-overhead-ext", "db-kickback", "bb-skull-crusher",
    "dips-tricep", "db-jm-press", "machine-tricep-ext", "bodyweight-tricep-ext",
  ],
  "calf-raise": [
    "machine-standing-calf-raise", "machine-seated-calf-raise", "smith-calf-raise", "leg-press-calf-raise",
    "db-single-leg-calf-raise", "bodyweight-calf-raise", "donkey-calf-raise",
  ],
  core: [
    "cable-crunch", "hanging-leg-raise", "ab-wheel-rollout", "machine-crunch", "decline-crunch", "plank", "pallof-press",
    "db-side-bend", "dead-bug", "russian-twist",
  ],
};

const BY_ID = new Map<string, MovementPattern>(
  (Object.entries(MEMBERS) as [MovementPattern, readonly string[]][]).flatMap(([p, ids]) => ids.map((id) => [id, p] as const))
);

/** Name words for custom exercises, checked in order (the more specific words first). */
const NAME_RULES: readonly [RegExp, MovementPattern][] = [
  [/leg curl|hamstring curl|nordic/i, "leg-curl"],
  [/leg ext/i, "leg-extension"],
  [/calf/i, "calf-raise"],
  [/shrug|carry/i, "shrug"],
  [/hip thrust|bridge|glute|abduct/i, "hip-thrust"],
  [/lunge|split squat|step.?up|single.?leg/i, "lunge"],
  [/squat|leg press/i, "squat"],
  [/deadlift|rdl|good morning|hinge|pull.?through|hyperext/i, "hinge"],
  [/pushdown|skull|triceps?|kickback|dip/i, "triceps"],
  [/curl/i, "curl"],
  [/pulldown|pull.?up|chin.?up/i, "vertical-pull"],
  [/row|face pull|rear delt/i, "horizontal-pull"],
  [/crunch|plank|ab |abs|core|sit.?up|twist|leg raise/i, "core"],
  [/lateral|front raise|upright|raise/i, "lateral-raise"],
  [/fly|pec deck|crossover/i, "chest-fly"],
  [/overhead|shoulder press|military|ohp/i, "vertical-push"],
  [/press|push.?up|bench/i, "horizontal-push"],
];

/** What a custom exercise most likely is when its name says nothing. */
const BY_MUSCLE: Record<MuscleGroup, MovementPattern> = {
  Chest: "horizontal-push",
  Back: "horizontal-pull",
  Shoulders: "lateral-raise",
  Quads: "squat",
  Hamstrings: "hinge",
  Glutes: "hip-thrust",
  Biceps: "curl",
  Triceps: "triceps",
  Calves: "calf-raise",
  Abs: "core",
};

/** The movement pattern Myo demos for an exercise. Built-ins are mapped by id; custom ones by name, then muscle. */
export function patternFor(ex: Pick<Exercise, "id" | "name" | "primaryMuscle">): MovementPattern {
  const known = BY_ID.get(ex.id);
  if (known) return known;
  for (const [re, pattern] of NAME_RULES) if (re.test(` ${ex.name} `)) return pattern;
  return BY_MUSCLE[ex.primaryMuscle] ?? "squat";
}

/** Muscles a pattern works besides the main one, used when an exercise lists none. Isolation patterns have none. */
const DEFAULT_SECONDARY: Record<MovementPattern, readonly MuscleGroup[]> = {
  "horizontal-push": ["Triceps", "Shoulders"],
  "chest-fly": ["Shoulders"],
  "vertical-push": ["Triceps"],
  "lateral-raise": [],
  "horizontal-pull": ["Biceps", "Shoulders"],
  "vertical-pull": ["Biceps"],
  shrug: ["Shoulders"],
  squat: ["Glutes"],
  lunge: ["Glutes", "Hamstrings"],
  hinge: ["Glutes", "Back"],
  "hip-thrust": ["Hamstrings"],
  "leg-curl": ["Calves"],
  "leg-extension": [],
  curl: [],
  triceps: [],
  "calf-raise": [],
  core: [],
};

/** Primary and secondary muscles for the muscle map. Secondary drops the primary and falls back to the pattern default. */
export function musclesFor(ex: Pick<Exercise, "id" | "name" | "primaryMuscle" | "secondaryMuscles">): {
  primary: MuscleGroup[];
  secondary: MuscleGroup[];
} {
  const clean = (list: readonly MuscleGroup[]) => [...new Set(list)].filter((m) => m !== ex.primaryMuscle);
  const listed = clean(ex.secondaryMuscles ?? []);
  return { primary: [ex.primaryMuscle], secondary: listed.length > 0 ? listed : clean(DEFAULT_SECONDARY[patternFor(ex)]) };
}

/**
 * Movements that look different enough from their pattern's demo to get their own (a rear delt fly is not a seated
 * row). Built-ins listed here use the variant; everything else uses the pattern demo.
 */
export const VARIANT_DEMOS = {
  "rear-delt-fly": ["db-rear-delt-fly", "cable-rear-delt-fly", "reverse-pec-deck"],
  "face-pull": ["face-pull"],
  "bent-row": ["bb-bent-row", "bb-pendlay-row", "db-row", "t-bar-row", "meadows-row"],
  "front-raise": ["db-front-raise", "cable-front-raise"],
  "upright-row": ["db-upright-row", "cable-upright-row", "bb-upright-row"],
  "push-up": ["push-up"],
  dips: ["dips-chest", "dips-tricep"],
  "pull-up": ["pull-up", "chin-up", "assisted-pull-up"],
  "leg-press": ["leg-press", "single-leg-press"],
  deadlift: ["bb-conventional-deadlift", "bb-sumo-deadlift", "rack-pull"],
  "back-extension": ["back-extension"],
  "glute-kickback": ["cable-kickback", "machine-cable-kickback"],
  "hip-abduction": ["machine-abduction"],
  "overhead-triceps": ["cable-overhead-ext", "db-overhead-ext"],
  "skull-crusher": ["bb-skull-crusher", "db-jm-press"],
  plank: ["plank"],
  "hanging-leg-raise": ["hanging-leg-raise"],
  "ab-wheel": ["ab-wheel-rollout"],
  "farmer-carry": ["farmer-carry"],
  "step-up": ["db-step-up"],
  "db-kickback": ["db-kickback"],
  "preacher-curl": ["preacher-curl", "db-preacher-curl", "spider-curl"],
  "nordic-curl": ["nordic-curl", "machine-glute-ham-raise"],
  "goblet-squat": ["db-goblet-squat", "db-sumo-squat"],
  "russian-twist": ["russian-twist"],
} as const satisfies Record<string, readonly string[]>;

export type DemoKey = MovementPattern | keyof typeof VARIANT_DEMOS;

export const VARIANT_DEMO_IDS = Object.keys(VARIANT_DEMOS) as (keyof typeof VARIANT_DEMOS)[];

const DEMO_BY_ID = new Map<string, DemoKey>(
  (Object.entries(VARIANT_DEMOS) as [DemoKey, readonly string[]][]).flatMap(([key, ids]) => ids.map((id) => [id, key] as const))
);

/** The demo Ember plays for an exercise: its own variant when it has one, else its pattern's. */
export function demoFor(ex: Pick<Exercise, "id" | "name" | "primaryMuscle">): DemoKey {
  return DEMO_BY_ID.get(ex.id) ?? patternFor(ex);
}

/** Ember's two demo key frames for a demo. */
export const demoFrames = (demo: DemoKey) => ({
  start: `/myo/demo/${demo}-start.webp`,
  end: `/myo/demo/${demo}-end.webp`,
});

/** Library search: name words, then pattern and muscle filters (secondary muscles count). Sorted by name. */
export function filterLibrary<T extends Pick<Exercise, "id" | "name" | "primaryMuscle" | "secondaryMuscles">>(
  all: readonly T[],
  { query, pattern, muscle }: { query?: string; pattern?: MovementPattern | null; muscle?: MuscleGroup | null }
): T[] {
  const words = (query ?? "").toLowerCase().split(/\s+/).filter(Boolean);
  return all
    .filter((e) => words.every((w) => e.name.toLowerCase().includes(w)))
    .filter((e) => !pattern || patternFor(e) === pattern)
    .filter((e) => {
      if (!muscle) return true;
      const m = musclesFor(e);
      return m.primary.includes(muscle) || m.secondary.includes(muscle);
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

// ---- The lifter's own record -------------------------------------------------------------------------------------

type LoggedSession = {
  completedAt: number;
  exercises: { exerciseId: string; sets: { weight: number; reps: number; completed: boolean }[] }[];
};

/** Estimated max for ranking sets; bodyweight sets rank by reps. Same formula as the app's estimate1RM. */
function strength(weight: number, reps: number): number {
  if (weight <= 0) return reps / 1000;
  const r = Math.min(reps, 15);
  return r === 1 ? weight : (weight * (1 + r / 30) + (weight * 36) / (37 - r)) / 2;
}

/**
 * The lifter's best set ever (by estimated max) and their last session of an exercise, or null with no logged sets.
 * Skipped sets (0 reps) never count, so a fully skipped session is not the last one.
 */
export function exerciseRecord(sessions: readonly LoggedSession[], exerciseId: string): {
  best: { weight: number; reps: number; completedAt: number };
  last: { completedAt: number; sets: number; top: { weight: number; reps: number } };
} | null {
  let best: { weight: number; reps: number; completedAt: number; score: number } | null = null;
  let last: { completedAt: number; sets: number; top: { weight: number; reps: number }; score: number } | null = null;
  for (const s of sessions) {
    const sets = s.exercises.filter((e) => e.exerciseId === exerciseId).flatMap((e) => e.sets).filter((x) => x.completed && x.reps > 0);
    if (sets.length === 0) continue;
    let top = sets[0];
    for (const x of sets) if (strength(x.weight, x.reps) > strength(top.weight, top.reps)) top = x;
    const score = strength(top.weight, top.reps);
    if (!best || score > best.score) best = { weight: top.weight, reps: top.reps, completedAt: s.completedAt, score };
    if (!last || s.completedAt >= last.completedAt) last = { completedAt: s.completedAt, sets: sets.length, top: { weight: top.weight, reps: top.reps }, score };
  }
  if (!best || !last) return null;
  return {
    best: { weight: best.weight, reps: best.reps, completedAt: best.completedAt },
    last: { completedAt: last.completedAt, sets: last.sets, top: last.top },
  };
}
