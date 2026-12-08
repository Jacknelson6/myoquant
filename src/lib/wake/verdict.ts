import { z } from "zod";

export const WAKE_MODEL = "typesafe/jev-1.14";
export const MATCH_THRESHOLD = 0.7;
export const SCREEN_THRESHOLD = 0.5;

export interface WakeVerdict { approved: boolean; reason: string; score: number }

const WHY = {
  shows_target: "The photo clearly shows the thing to photograph",
  different_object: "The photo shows something else",
  screen_or_print: "The photo is of a screen or a printed picture",
  too_dark_or_blurry: "The photo is too dark or too blurry to tell",
  nothing_clear: "No clear subject in the photo",
} as const;

const REASONS: Record<keyof typeof WHY, string> = {
  shows_target: "Couldn't make it out. Get closer and retry.",
  different_object: "That's not it. Find the real thing.",
  screen_or_print: "Photos of screens or prints don't count.",
  too_dark_or_blurry: "Too dark or blurry. Turn a light on and retry.",
  nothing_clear: "Couldn't make it out. Get closer and retry.",
};

export function buildWakeCheckRequest(target: string, imageDataUrl: string, model = WAKE_MODEL): Record<string, unknown> {
  return {
    model,
    state: [
      `Wake-up check. The person must photograph, in real life, right now: ${target}.`,
      { type: "image_url", image_url: { url: imageDataUrl } },
    ],
    questions: {
      matches: {
        type: "noul",
        instructions: `The photo clearly shows ${target}.`,
        criteria: { true: `${target} is clearly visible`, false: `${target} is not visible, or it is unclear` },
      },
      screen: {
        type: "noul",
        instructions: "The photo is of a phone, computer or TV screen, or of a printed picture, rather than of a real scene.",
        criteria: { true: "A screen or a printed picture", false: "A real scene photographed directly" },
      },
      why: { type: "choice", instructions: "Which best describes the photo?", criteria: { ...WHY } },
    },
  };
}

const noul = z.object({ noul: z.number().min(0).max(1) }).passthrough();
const choice = z.object({ choice: z.string() }).passthrough();
// Approval rests on matches and screen alone. why only words a rejection, so it may be missing or refused.
const schema = z.object({
  answers: z.object({ matches: noul, screen: noul, why: z.unknown().optional() }).passthrough(),
}).passthrough();

/** null means "try again": a refusal or missing answer on matches or screen, or anything unexpected. Never throws. */
export function parseWakeVerdict(raw: unknown): WakeVerdict | null {
  const parsed = schema.safeParse(raw);
  if (!parsed.success) return null;
  const { matches, screen, why } = parsed.data.answers;
  const score = matches.noul;
  if (score >= MATCH_THRESHOLD && screen.noul < SCREEN_THRESHOLD) return { approved: true, reason: "Got it. You're up.", score };
  if (screen.noul >= SCREEN_THRESHOLD) return { approved: false, reason: REASONS.screen_or_print, score };
  const picked = choice.safeParse(why);
  const key = (picked.success && Object.hasOwn(REASONS, picked.data.choice) ? picked.data.choice : "nothing_clear") as keyof typeof REASONS;
  return { approved: false, reason: REASONS[key], score };
}
