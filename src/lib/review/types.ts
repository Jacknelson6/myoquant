import type { EnergyRating, MuscleAction, MuscleGroup, SleepRating, Soreness, VolumeLandmarks } from "../training/types.ts";
import type { Performance } from "../training/engine/score.ts";

export interface ReviewInput {
  mesocycleId: string; week: number; durationWeeks: number; weekRIR: number;
  muscles: { muscle: MuscleGroup; setsDone: number; rampTarget: number | null; landmarks: VolumeLandmarks | null; checkIns: Soreness[]; actions: MuscleAction[];
    /** This week's set decision from the RP engine. Optional so older clients stay valid. */
    decision?: { action: "add" | "hold" | "reduce" | "recovery"; setDelta: number; weeklySets: number; reason: string };
    /** Week 1 stimulus check for this muscle (challenge and pump, each 0 to 3), when the lifter answered it. */
    stimulus?: { challenge: number; pump: number };
    /** True when a workout note this week flagged pain in this muscle. */
    painFlagged?: boolean }[];
  exercises: { exerciseId: string; name: string; muscle: MuscleGroup | null; trend: Performance; jointFeel: "good" | "mild" | "pain" | null; swapSuggested: boolean;
    /** Why the engine chose the last session's targets, and the reps the lifter said they had left. */
    reason?: string | null; repsInReserve?: number | null;
    /** Planned vs logged reps across the sets that had a target. */
    targetVsActual?: { setsPlanned: number; setsDone: number; repsPlanned: number; repsDone: number } | null }[];
  nextWeekWorkouts: { workoutId: string; name: string; exercises: { exerciseId: string; targetSets: number }[] }[];
  /** The lifter's standing notes from Settings (injuries, preferences, equipment, schedule). Optional for older clients. */
  lifterNotes?: string;
  /** The lifter's ranked goals, most important first, as plain labels ("Build muscle"). Optional for older clients. */
  goals?: string[];
  /** Notes the lifter wrote on this week's workouts, oldest first. */
  workoutNotes?: { workout: string; notes: string }[];
  /** The lifter's own Rest day check-ins during the reviewed week, oldest first (spec #81). Never wearable data. */
  restCheckins?: ReviewRestCheckin[];
}
export interface ReviewRestCheckin {
  day: string; weekday: string; sleep?: SleepRating; energy?: EnergyRating;
  /** Only the muscles the lifter rated; omitted when none. */
  soreness?: Partial<Record<MuscleGroup, Soreness>>;
}
type Why = { title: string; rationale: string };
export type ReviewProposal =
  | ({ type: "set_sets"; workoutId: string; exerciseId: string; targetSets: number } & Why)
  | ({ type: "swap_exercise"; workoutId: string; exerciseId: string; newExerciseId: string } & Why)
  | ({ type: "deload_now" } & Why);
export interface WeeklyReview { summary: string; proposals: ReviewProposal[] }
