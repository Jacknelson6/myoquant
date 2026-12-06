// The trainer's curriculum: one Lesson per training concept, each with a trigger, a one or two line bubble, a longer
// Guidebook entry and a training-age gate. Pure: which Lessons are due is derived from the Snapshot (finished
// Sessions plus the active Workout). What the lifter has already seen lives in progressSeen.lessons.
import type { Snapshot } from "../agents/types.ts";
import type { ProgressSeen } from "./seen.ts";
import type { CompletedWorkoutRecord, Mesocycle, MuscleGroup, WorkoutExercise } from "../training/types.ts";
import { landmarksFor } from "../training/engine/volume.ts";
import { isDeloadWeek } from "../rir.ts";
import { workoutsForWeek } from "../training/weeks.ts";

export type ConceptId =
  | "pain-pause" | "soreness" | "picking-weight" | "reps-left" | "stimulus" | "overload" | "down-sets"
  | "keep" | "grow" | "sweet-spot" | "limit" | "deload" | "mesocycle-planning";

/** Trainer art, one image per pose under public/trainer/. */
export type TrainerPose = "neutral" | "cheering" | "thinking" | "resting" | "concerned";

/** How deep a Lesson goes: basics first, then the volume landmarks, then the block as a whole. */
export type Stage = "basics" | "progress" | "landmarks" | "block";

/** Finished Sessions a lifter needs before a stage's Lessons can show. */
export const STAGE_GATE: Record<Stage, number> = { basics: 0, progress: 1, landmarks: 3, block: 4 };

export interface Concept {
  id: ConceptId;
  /** Guidebook heading. */
  title: string;
  /** The word or phrase used for it across the app. */
  term: string;
  stage: Stage;
  pose: TrainerPose;
  /** The trainer's bubble: one or two short lines. */
  bubble: string;
  /** The Guidebook entry, one paragraph per item. */
  guide: string[];
  /** When it is taught, shown on a locked Guidebook entry. */
  unlock: string;
}

/** In teaching order: when several Lessons are due, the first one shows. */
export const CURRICULUM: readonly Concept[] = [
  {
    id: "pain-pause", title: "Joint pain pause", term: "Paused", stage: "basics", pose: "concerned",
    bubble: "Your joint hurt last time, so I paused progress on this lift. Swap it if it still feels off.",
    guide: [
      "Muscles should burn and tire; joints should not hurt. When a lift hurts a joint, its weight and reps stop going up until it feels fine again.",
      "If it still hurts, swap the exercise for one that trains the same muscle. Growth comes from the muscle working, not from any one lift.",
    ],
    unlock: "The first time joint pain pauses a lift.",
  },
  {
    id: "soreness", title: "Soreness and recovery", term: "Check-in", stage: "basics", pose: "neutral",
    bubble: "Before each workout, tell me how sore you are. Sore muscles get fewer sets; fresh ones can do more.",
    guide: [
      "Soreness is your body telling you it is still repairing. Training a muscle hard before it has healed slows growth instead of speeding it up.",
      "The check-in asks one thing per muscle you are about to train: any soreness? Fresh means none, Okay means a little, Sore means it still aches.",
      "Your answers decide next week's sets for each muscle, so a quick honest tap matters more than a perfect one.",
    ],
    unlock: "Your first check-in.",
  },
  {
    id: "picking-weight", title: "Picking a weight", term: "First exposure", stage: "basics", pose: "thinking",
    bubble: "New lift, so you pick the weight. Choose one you could lift a few more times than the target.",
    guide: [
      "The first time you do an exercise there is nothing to go on yet, so you choose the weight. Pick one you could lift for the target reps with a few reps left.",
      "It does not need to be perfect. After this first time, the weights and reps are set for you from what you logged.",
    ],
    unlock: "The first time a lift is new to you.",
  },
  {
    id: "reps-left", title: "Reps left", term: "Reps left", stage: "basics", pose: "thinking",
    bubble: "Reps left is how many more you could have done. Be honest: it sets your next targets.",
    guide: [
      "Count the reps you stopped short of failure. 3 left is comfortable; 0 left is all-out.",
      "Sets close to failure build the most muscle. Effort climbs week by week, so early weeks leave more in the tank than late ones.",
      "After the last set of each exercise you tap how many you had left. It is the main signal for next time's weight and reps.",
    ],
    unlock: "The first time you are asked about reps left.",
  },
  {
    id: "stimulus", title: "Stimulus check", term: "Stimulus check", stage: "basics", pose: "thinking",
    bubble: "Week 1, I ask how hard each muscle worked and how big the pump was. It sets your sets for week 2.",
    guide: [
      "In week 1 you rate effort and pump for each muscle after its last exercise. Together with your soreness, that shows how much work the muscle needs.",
      "A muscle that barely felt it gets more sets next week. One that got plenty stays where it is.",
    ],
    unlock: "Week 1 of a mesocycle.",
  },
  {
    id: "overload", title: "Progressive overload", term: "Target", stage: "progress", pose: "cheering",
    bubble: "Your target went up. Doing a little more each week is how muscle grows.",
    guide: [
      "Muscles grow when they are asked to do a bit more than last time: more weight, or more reps at the same weight.",
      "Your targets climb from what you logged, in small steps you can recover from. Hit them and they climb again.",
    ],
    unlock: "The first time a target goes up.",
  },
  {
    id: "down-sets", title: "Down sets", term: "Down set", stage: "progress", pose: "neutral",
    bubble: "The arrow means a lighter set. It keeps your reps in range as you tire.",
    guide: [
      "As you tire, reps drop. When a set would fall below your rep range, it goes lighter so the reps stay in range.",
      "A down set is still a hard set. It is planned, not a step back.",
    ],
    unlock: "Your first down set.",
  },
  {
    id: "keep", title: "Keep", term: "Keep", stage: "landmarks", pose: "resting",
    bubble: "Keep is enough sets to hold the muscle you have. Handy when a muscle needs a break.",
    guide: [
      "Sets per week means hard sets for a muscle across the whole week. A hard set is one you take close to failure.",
      "Keep is the fewest weekly sets that hold the muscle you already have. Below it, you slowly lose size.",
    ],
    unlock: "The first time a muscle's sets sit at Keep.",
  },
  {
    id: "grow", title: "Grow", term: "Grow", stage: "landmarks", pose: "neutral",
    bubble: "Grow is the fewest weekly sets that still build muscle. Blocks start here.",
    guide: [
      "Grow is the least work that still builds muscle. Every block starts each muscle at about this many weekly sets.",
      "Starting low leaves room to add sets week by week, which keeps you growing for longer.",
    ],
    unlock: "The first time a muscle's sets change because of Grow.",
  },
  {
    id: "sweet-spot", title: "Sweet spot", term: "Sweet spot", stage: "landmarks", pose: "cheering",
    bubble: "This muscle hit its Sweet spot: the weekly sets where most people grow best.",
    guide: [
      "The Sweet spot is the range of weekly sets where most people grow best. Sets climb toward it across a block.",
      "Your own Sweet spot moves over time. Your check-ins and performance show where it is for each muscle.",
    ],
    unlock: "The first time a muscle's sets reach the Sweet spot.",
  },
  {
    id: "limit", title: "Limit", term: "Limit", stage: "landmarks", pose: "concerned",
    bubble: "This muscle is at its Limit: the most sets you can recover from. More would make you weaker.",
    guide: [
      "Limit is the most weekly sets you can recover from. Going past it makes you weaker, not bigger.",
      "Near the Limit, sets stop going up. Usually that means the block is ready for a deload.",
    ],
    unlock: "The first time a muscle's sets reach its Limit.",
  },
  {
    id: "deload", title: "Deload", term: "Deload", stage: "block", pose: "resting",
    bubble: "Next week is a deload: fewer, easier sets so you recover and come back stronger.",
    guide: [
      "Hard training builds up fatigue faster than you can clear it. The last week of a block is a deload: fewer, easier sets so your body catches up.",
      "You keep the muscle you built and start the next block fresh, ready to push again.",
    ],
    unlock: "The week before your first deload.",
  },
  {
    id: "mesocycle-planning", title: "Planning the next mesocycle", term: "Mesocycle", stage: "block", pose: "cheering",
    bubble: "Block done! Plan the next mesocycle: keep the lifts that grew you and swap the ones that did not.",
    guide: [
      "A mesocycle is a block of weeks that climbs in sets and effort, then ends with a deload.",
      "For the next one, keep the exercises that felt good and kept progressing, and swap the ones that stalled or hurt. Your sets start from Grow again.",
    ],
    unlock: "Your first finished mesocycle.",
  },
];

const BY_ID = new Map(CURRICULUM.map(c => [c.id, c]));

export function conceptById(id: string): Concept | undefined {
  return BY_ID.get(id as ConceptId);
}

/** One finished Session, as the progress engine sees it. */
export interface FinishedSession { meso: Mesocycle; week: number; record: CompletedWorkoutRecord }

/** Every planned Workout of block week `week` has a finished Session. */
export function weekFinished(meso: Mesocycle, week: number, finished: readonly FinishedSession[]): boolean {
  return workoutsForWeek(meso, week).every(w => finished.some(s => s.meso === meso && s.week === week && s.record.workoutId === w.id));
}

/** Every week of a Mesocycle that has Workouts has a finished Session for each planned Workout. */
export function blockFinished(meso: Mesocycle, finished: readonly FinishedSession[]): boolean {
  return meso.workouts.length > 0 && Array.from({ length: meso.durationWeeks }, (_, i) => i + 1).every(week => weekFinished(meso, week, finished));
}

/** Landmarks a Weekly set decision has landed a muscle on: Keep, Grow, Sweet spot or Limit. */
function landmarksCited(snapshot: Snapshot): Set<ConceptId> {
  const cited = new Set<ConceptId>();
  const profile = snapshot.profile;
  if (!profile) return cited;
  for (const meso of snapshot.mesocycles) {
    for (const week of meso.decidedWeeks ?? []) {
      if (isDeloadWeek(week, meso.durationWeeks)) continue;
      for (const [muscle, row] of Object.entries(meso.adaptiveSets ?? {}) as [MuscleGroup, number[]][]) {
        const sets = row[week - 1];
        const base = profile.volumeLandmarks?.[muscle];
        if (!sets || !base) continue;
        const l = landmarksFor(base, profile.dietPhase);
        const at = sets >= l.mrv ? "limit" : sets >= l.mav ? "sweet-spot" : sets <= l.mv ? "keep" : sets <= l.mev ? "grow" : null;
        if (at) cited.add(at);
      }
    }
  }
  return cited;
}

type Top = { weight: number; reps: number };

/** Heaviest logged set, most reps at that weight. */
function topSet(e: WorkoutExercise): Top | undefined {
  let top: Top | undefined;
  for (const s of e.sets) {
    if (!s.completed) continue;
    if (!top || s.weight > top.weight || (s.weight === top.weight && s.reps > top.reps)) top = { weight: s.weight, reps: s.reps };
  }
  return top;
}

/** True when any Session's first working target beat the top set logged for that lift the time before. */
function targetWentUp(finished: FinishedSession[], live: WorkoutExercise[]): boolean {
  const last = new Map<string, Top>();
  const beats = (e: WorkoutExercise) => {
    const target = e.sets.find(s => s.target && !s.target.downSet)?.target;
    const before = last.get(e.exerciseId);
    return !!target && !!before && (target.weight > before.weight || (target.weight === before.weight && target.reps > before.reps));
  };
  for (const s of finished) {
    for (const e of s.record.exercises) {
      if (beats(e)) return true;
      const top = topSet(e);
      if (top) last.set(e.exerciseId, top);
    }
  }
  return live.some(beats);
}

/**
 * Lessons whose trigger has happened and whose stage the lifter has reached, in teaching order. Seen Lessons are
 * not filtered out here (see `nextLesson`). `finished` is every finished Session, oldest first.
 */
export function lessonsDueFor(snapshot: Snapshot, finished: FinishedSession[]): ConceptId[] {
  const active = snapshot.preferences.activeWorkout;
  const live = active && !active.isReview ? active : null;
  const triggered = new Set<ConceptId>();
  if (live || finished.length > 0) triggered.add("soreness");
  const exercises = [...finished.flatMap(s => s.record.exercises), ...(live?.exercises ?? [])];
  if (exercises.some(e => e.firstExposure)) triggered.add("picking-weight");
  if (exercises.some(e => e.painHold)) triggered.add("pain-pause");
  if (exercises.some(e => e.repsInReserve !== undefined || (e.sets.length > 0 && e.sets.every(s => s.completed)))) {
    triggered.add("reps-left");
  }
  if (exercises.some(e => e.sets.some(s => s.target?.downSet))) triggered.add("down-sets");
  if (targetWentUp(finished, live?.exercises ?? [])) triggered.add("overload");
  for (const id of landmarksCited(snapshot)) triggered.add(id);
  const liveMeso = live && snapshot.mesocycles.find(m => m.id === live.mesocycleId);
  const beforeDeload = (meso: Mesocycle, week: number) => meso.durationWeeks > 1 && week >= meso.durationWeeks - 1;
  if ((liveMeso && live?.targetWeek && beforeDeload(liveMeso, live.targetWeek)) || finished.some(s => beforeDeload(s.meso, s.week))) {
    triggered.add("deload");
  }
  if (snapshot.mesocycles.some(meso => blockFinished(meso, finished))) triggered.add("mesocycle-planning");
  if (live?.targetWeek === 1 || finished.some(s => s.week === 1)) triggered.add("stimulus");
  return CURRICULUM.filter(c => triggered.has(c.id) && finished.length >= STAGE_GATE[c.stage]).map(c => c.id);
}

/**
 * The Lesson the trainer's bubble shows now: the first due one not yet seen. Null with trainer tips off, or when
 * `shownThisSession` says this Session already had its one Lesson.
 */
export function nextLesson(due: readonly ConceptId[], seen: ProgressSeen, shownThisSession?: ConceptId | null): ConceptId | null {
  if (!seen.tips.on || shownThisSession) return null;
  return due.find(id => !seen.lessons.includes(id)) ?? null;
}
