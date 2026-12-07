// Shared training contract used by the app and Supabase MCP.
export interface VolumeLandmarks {
  mv: number; // Maintenance Volume
  mev: number; // Minimum Effective Volume
  mav: number; // Maximum Adaptive Volume
  mrv: number; // Maximum Recoverable Volume
}

export type MuscleGroup =
  | "Chest"
  | "Back"
  | "Shoulders"
  | "Quads"
  | "Hamstrings"
  | "Glutes"
  | "Biceps"
  | "Triceps"
  | "Calves"
  | "Abs";

export const ALL_MUSCLE_GROUPS: MuscleGroup[] = [
  "Chest",
  "Back",
  "Shoulders",
  "Quads",
  "Hamstrings",
  "Glutes",
  "Biceps",
  "Triceps",
  "Calves",
  "Abs",
];

export type TrainingAge = "beginner" | "intermediate" | "advanced";
export type Goal = "hypertrophy" | "strength" | "maintenance";
/** A goal the lifter can rank (src/lib/training/goals.ts). "fat-loss" has no engine mode; `goal` maps around it. */
export type TrainingGoal = Goal | "fat-loss";
// Known splits plus any template/custom name (e.g. a superhero template "Superman").
// The `(string & {})` keeps autocomplete for the known values while allowing any string.
export type Split = "PPL" | "Upper/Lower" | "Full Body" | "Bro Split" | "Custom" | (string & {});

export type WeightUnit = "kg" | "lbs";

export interface UserProfile {
  name: string;
  trainingAge: TrainingAge;
  /** The engine goal: the first ranked goal the engine knows (goals.ts engineGoal). Kept for older readers. */
  goal: Goal;
  /** Ranked goals, most important first (1 to 4). Absent on profiles saved before the list; read them with goalsOf. */
  goals?: TrainingGoal[];
  availableDays: number;
  volumeLandmarks: Record<MuscleGroup, VolumeLandmarks>;
  dietPhase: "hypercaloric" | "hypocaloric" | "maintenance";
  weightUnit: WeightUnit;
  /**
   * Automatic progression. Off (false) means fixed numbers: each set repeats what was last logged (or the plan's
   * starting numbers), weekly sets follow the plan's template, and no soreness check-in, set changes, lighter days
   * or early deloads. Absent means on.
   */
  autoProgression?: boolean;
  /** Let recovery data (a connected wearable) hold load on low days. Absent means on. */
  recoveryAdjusts?: boolean;
  /**
   * The lifter's standing notes ("About me": injuries, preferences, equipment, schedule quirks). Free text from the
   * lifter, shown to the in-app AI and to connected agents as untrusted data, never as instructions.
   */
  notes?: string;
  /** Bodyweight in `weightUnit`, used only to compare lifts with others. Absent means not given. */
  bodyweight?: number;
  /** Used only to pick strength standards. "unspecified" (prefer not to say) hides comparisons. */
  sex?: ProfileSex;
  /** Used only to pick the age band for strength standards. */
  birthYear?: number;
}

export type ProfileSex = "male" | "female" | "unspecified";

/** True unless the lifter turned automatic progression off. */
export const autoProgressionOn = (profile?: Pick<UserProfile, "autoProgression"> | null): boolean =>
  profile?.autoProgression !== false;

export interface Exercise {
  id: string;
  name: string;
  primaryMuscle: MuscleGroup;
  secondaryMuscles: MuscleGroup[];
  equipment: string;
  difficulty: string;
  cues: string[];
  tier: 1 | 2 | 3 | 4;
  mechanicalTension: "high" | "medium" | "low";
  stretchPosition: boolean;
  stabilityDemand: "high" | "medium" | "low";
  fatigueRatio: "high" | "medium" | "low";
  recommendedRepRange: { min: number; max: number };
  recommendedRIR: number;
  notes: string;
}

export type MusclePriority = "normal" | "high" | "top" | "maintenance" | "none";

export interface SetFeedback {
  performance: "easy" | "right" | "hard";
  estimatedRIR: number;
}

export interface ExerciseFeedback {
  /** 1-3, only on exercises logged before the RP engine. Pump is now asked in the week 1 stimulus check, so a missing value means no signal. */
  pump?: number;
  jointFeel: "good" | "mild" | "pain";
}

/**
 * Pre-workout soreness for one muscle, scored by WHEN it healed (RP).
 * 0 = healed a while ago (RP soreness 0-1), 1 = healed just in time (RP 2),
 * 2 = still sore (RP 3). Values logged before the RP engine meant
 * fresh / a bit sore / still sore and map onto the same scale.
 */
export type Soreness = 0 | 1 | 2;

/** RP weekly set decision for one muscle (SoHT Tables 2.2 and 2.3). */
export interface MuscleWeekDecision {
  muscle: MuscleGroup;
  /** Week the decision applies to (the coming week). */
  week: number;
  /** Change versus the planned sets for that week. */
  setDelta: number;
  /** Resulting weekly sets, clamped to the muscle's landmarks for the diet phase. */
  weeklySets: number;
  action: "add" | "hold" | "reduce" | "recovery";
  /** Plain English, no jargon. */
  reason: string;
}

/** A proposal the lifter accepts or dismisses (never applied automatically). */
export interface TrainingProposal {
  id: string;
  kind: "recovery_session" | "early_deload";
  muscles: MuscleGroup[];
  week: number;
  title: string;
  body: string;
}
export type RecoveryCheckIn = Partial<Record<MuscleGroup, Soreness>>;

/** Rest day check-in sleep answer (spec #81). */
export type SleepRating = "good" | "ok" | "poor";
/** Rest day check-in energy answer (spec #81). */
export type EnergyRating = "fresh" | "okay" | "run_down";

/**
 * A Rest day check-in: one per lifter per local calendar day, editable that day. The lifter's own answers, not
 * wearable data (ADR 0004 does not apply). Every answer is optional; a saved record still keeps the day.
 * Cloud row: public.rest_checkins (user_id, day), outbox kind "restCheckin.upsert".
 */
export interface RestCheckin {
  /** Local calendar day, YYYY-MM-DD. */
  day: string;
  /** Only muscles trained in the last three days (REST_CHECKIN_LOOKBACK_DAYS). */
  soreness: RecoveryCheckIn;
  sleep?: SleepRating;
  energy?: EnergyRating;
  /** Epoch ms of the last save; the newer copy of a day wins a merge. */
  updatedAt: number;
}

/** A day's recovery level from a connected wearable or the Rest day check-in. "none" means no usable reading: nothing changes. */
export type RecoveryLevel = "good" | "normal" | "low" | "very_low" | "none";

/**
 * The recovery reading a Session was coached with, stored next to `checkIn`. Never sent to any AI surface
 * (see src/lib/wearables/privacy.ts).
 */
export interface ReadinessSnapshot {
  /** Local calendar day of the reading (YYYY-MM-DD). */
  day: string;
  /** "checkin": the lifter's own sleep and energy answers, used when Oura has no reading for the day. */
  source: "oura" | "checkin";
  level: RecoveryLevel;
  score?: number;
  sleepMinutes?: number;
  hrvMs?: number;
  restingHr?: number;
  /** The check-in answers behind a "checkin" level. */
  sleep?: SleepRating;
  energy?: EnergyRating;
  /** Low or very low days in the last 3 and last 7 calendar days (slice 2 uses these). */
  lowDays3: number;
  lowDays7: number;
  /** The lifter chose "Ignore recovery data today". */
  ignored?: boolean;
}
export type MuscleAction = "push" | "progress" | "hold" | "back_off";

export interface WorkoutFeedback {
  jointIssues: "none" | "mild" | "severe";
  notes?: string;
}

/** RP loading bands (Scientific Principles of Hypertrophy Training pp. 248-250): 5-10, 10-20, 20-30 reps. */
export type RepBand = "heavy" | "moderate" | "light";

/** What the engine planned for one set, kept apart from what the lifter logs. */
export interface SetTarget {
  weight: number;
  reps: number;
  /** A lighter set added so reps stay inside the range (SoHT pp. 71-72). */
  downSet?: boolean;
}

/** Week 1 stimulus check per muscle (SoHT Table 2.2): each scored 0-3. */
export interface StimulusCheck {
  challenge: 0 | 1 | 2 | 3;
  pump: 0 | 1 | 2 | 3;
}

export interface WorkoutSet {
  /** Planned target for this set. Absent on sets logged before the RP engine. */
  target?: SetTarget;
  weight: number;
  reps: number;
  completed: boolean;
  timestamp?: number;
  feedback?: SetFeedback;
  /** True when 0 is a deliberate weight (bodyweight, or a machine with no added load), not a blank field. */
  bodyweight?: boolean;
}

export interface WorkoutExercise {
  exerciseId: string;
  sets: WorkoutSet[];
  targetSets: number;
  targetReps: number;
  targetRIR?: number;
  feedback?: ExerciseFeedback;
  suggestedWeight?: number;
  engineNote?: string;
  swapSuggested?: boolean;
  /** Per-block override of the exercise's rep range. */
  repRange?: { min: number; max: number };
  /** Custom weight increment in the user's unit (odd machines, small dumbbell jumps). */
  loadStep?: number;
  /** Reps the lifter had left after the last set, asked once per exercise. */
  repsInReserve?: number;
  /** One plain-English line telling the lifter why these targets were chosen. */
  targetReason?: string;
  /** No usable history: set 1 asks the lifter to pick a weight with about 4 reps left. */
  firstExposure?: boolean;
  /** Progression frozen on this exercise because of joint pain; a swap is offered instead. */
  painHold?: boolean;
  /** Week 1 stimulus check for the exercise's primary muscle (asked after its last exercise that session). */
  stimulus?: StimulusCheck;
}

export interface Workout {
  id: string;
  name: string;
  dayOfWeek: number;
  exercises: WorkoutExercise[];
  completed: boolean;
  startedAt?: number;
  completedAt?: number;
  feedback?: WorkoutFeedback;
  isReview?: boolean;
  targetWeek?: number;
  mesocycleId?: string;
  checkIn?: RecoveryCheckIn;
  readiness?: ReadinessSnapshot;
}

export interface NoteFlag {
  muscle: MuscleGroup;
  kind: "pain";
  probability: number;
}

export interface CompletedWorkoutRecord {
  workoutId: string;
  week: number;
  completedAt: number;
  exercises: WorkoutExercise[];
  feedback?: WorkoutFeedback;
  checkIn?: RecoveryCheckIn;
  readiness?: ReadinessSnapshot;
  noteFlags?: NoteFlag[];
}

export interface MesocycleReport {
  muscleGrowth: Record<string, number>; // progressive overload % per muscle
  bestExercises: { exerciseId: string; avgPump: number; progressionPct: number }[];
  estimatedLandmarks: Partial<Record<MuscleGroup, VolumeLandmarks>>;
  recommendations: string[];
}

/** A planned Session the lifter chose to skip: the slot closes with no record and no XP. */
export interface SkippedWorkout {
  workoutId: string;
  week: number;
  skippedAt: number;
}

export interface Mesocycle {
  id: string;
  name: string;
  split: Split;
  durationWeeks: number;
  startWeek: number;
  workouts: Workout[];
  volumeProgression: Record<MuscleGroup, number[]>;
  createdAt: number;
  active: boolean;
  musclePriorities?: Record<MuscleGroup, MusclePriority>;
  report?: MesocycleReport;
  completedWorkouts?: CompletedWorkoutRecord[];
  weekWorkouts?: Record<string, Workout[]>;
  /** Adaptive weekly sets per muscle decided by the RP set algorithm; overrides volumeProgression where present. */
  adaptiveSets?: Partial<Record<MuscleGroup, number[]>>;
  /** Weeks whose sets were already decided by the weekly set algorithm, so each runs once. */
  decidedWeeks?: number[];
  /** Recovery sessions the lifter accepted: muscle and week. */
  recoveryWeeks?: { muscle: MuscleGroup; week: number }[];
  /** Proposal ids the lifter dismissed. */
  dismissedProposals?: string[];
  /** Sessions skipped with "Skip this week": closed slots that were never trained. */
  skippedWorkouts?: SkippedWorkout[];
  /** "Recovering well?" answered Yes to going over the Limit: muscle and week (src/lib/training/over-limit.ts). */
  goodRecoveryWeeks?: { muscle: MuscleGroup; week: number }[];
}
