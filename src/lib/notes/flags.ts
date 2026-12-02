import { z } from "zod";
import type { MuscleGroup, NoteFlag } from "../training/types.ts";

export const NOTE_PAIN_THRESHOLD = 0.7;
export const NOTE_LOCATION_MIN_CONFIDENCE = 0.5;
export const NOTE_MAX_CHARS = 2000;

const MUSCLE_DESCRIPTIONS: Record<MuscleGroup, string> = {
  Chest: "Chest: pecs, front of the shoulder joint during pressing or flies",
  Back: "Back: lats, upper back, lower back, rows, pull-ups and deadlifts",
  Shoulders: "Shoulders: delts, shoulder joint and rotator cuff during overhead or lateral work",
  Quads: "Quads: front of thigh, knees during squats or leg extensions",
  Hamstrings: "Hamstrings: back of thigh, behind the knee, during curls or hinges",
  Glutes: "Glutes: hips and buttocks during thrusts, lunges or hinges",
  Biceps: "Biceps: front of upper arm, elbow crease during curls or pulling",
  Triceps: "Triceps: back of upper arm, elbow during pressdowns or extensions",
  Calves: "Calves: lower leg, Achilles tendon, ankles during calf raises",
  Abs: "Abs: abdominal wall and core during crunches or leg raises",
};

export function shouldCheckNote(note: string | undefined): boolean {
  return (note ?? "").replace(/\s/g, "").length >= 3;
}

export interface NoteCheckRequest {
  model: string;
  state: string;
  questions: {
    pain: { type: "noul"; instructions: string; criteria: { true: string; false: string } };
    where: { type: "choice"; instructions: string; criteria: Record<string, string> };
  };
}

export function buildNoteCheckRequest(note: string, muscles: MuscleGroup[], model = "jev-latest"): NoteCheckRequest {
  const criteria: Record<string, string> = {};
  for (const m of muscles) criteria[m] = MUSCLE_DESCRIPTIONS[m];
  criteria.unclear = "No clear body location, or not about the body";
  return {
    model,
    state: note.trim().slice(0, NOTE_MAX_CHARS),
    questions: {
      pain: {
        type: "noul",
        instructions: "The lifter's note describes pain, an injury, or a joint, tendon or ligament feeling wrong. Ordinary muscle soreness, tiredness, fatigue or a good pump does not count.",
        criteria: {
          true: "Pain, injury, tweak, strain, joint or tendon discomfort",
          false: "No pain; only normal soreness, fatigue, pump, or unrelated content",
        },
      },
      where: {
        type: "choice",
        instructions: "Which trained muscle group is the pain or problem in, or closest to?",
        criteria,
      },
    },
  };
}

const responseSchema = z.object({
  answers: z.object({
    pain: z.object({ noul: z.number().min(0).max(1) }).passthrough(),
    where: z.object({ choice: z.string(), confidence: z.number().min(0).max(1) }).passthrough(),
  }).passthrough(),
}).passthrough();

/** Fails closed: anything unexpected, unclear or low confidence yields no flags. Never throws. */
export function parseNoteCheckResponse(raw: unknown, muscles: MuscleGroup[]): NoteFlag[] {
  try {
    const parsed = responseSchema.safeParse(raw);
    if (!parsed.success) return [];
    const { pain, where } = parsed.data.answers;
    if (pain.noul < NOTE_PAIN_THRESHOLD || where.confidence < NOTE_LOCATION_MIN_CONFIDENCE) return [];
    const muscle = muscles.find(m => m === where.choice);
    return muscle ? [{ muscle, kind: "pain", probability: pain.noul }] : [];
  } catch {
    return [];
  }
}
