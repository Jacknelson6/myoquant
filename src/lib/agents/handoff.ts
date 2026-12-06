import type { TrainingGoal, UserProfile } from "../training/types.ts";
import { goalsOf, goalsSentence } from "../training/goals.ts";

/** One row from the `agent_list_keys` RPC, as the app reads it. */
export interface AgentGrantRow {
  name: string;
  scopes: string[];
  expiresAt: string;
  revokedAt: string | null;
  oauthClientId: string | null;
  oauthClientName: string | null;
}

/** A grant works until it is revoked or expires. */
export function isGrantActive(g: Pick<AgentGrantRow, "revokedAt" | "expiresAt">, now: number): boolean {
  return !g.revokedAt && Date.parse(g.expiresAt) > now;
}

export interface AiConnection {
  connected: boolean;
  /** Connected app names, each once, in grant order. */
  apps: string[];
  /** At least one connected app may create mesocycles. */
  canWritePlans: boolean;
}

/** Whether the lifter already has an AI app connected over OAuth (the Claude or ChatGPT connector). */
export function aiConnection(rows: AgentGrantRow[], now: number): AiConnection {
  const active = rows.filter((g) => !!g.oauthClientId && isGrantActive(g, now));
  const apps = [...new Set(active.map((g) => g.oauthClientName || g.name))];
  return { connected: active.length > 0, apps, canWritePlans: active.some((g) => g.scopes.includes("plans:write")) };
}

export const AI_APP_LINKS = {
  claude: { label: "Open Claude", href: "https://claude.ai/new" },
  chatgpt: { label: "Open ChatGPT", href: "https://chatgpt.com" },
} as const;

/** The open link for a connected app's name, when we know where it lives. */
export function appLinkFor(appName: string): { label: string; href: string } | null {
  const name = appName.toLowerCase();
  if (name.includes("claude")) return AI_APP_LINKS.claude;
  if (name.includes("chatgpt") || name.includes("openai")) return AI_APP_LINKS.chatgpt;
  return null;
}

/** "my goal is to build muscle" or "my goals, in order, are build muscle, then lose fat". */
const goalsLine = (goals: TrainingGoal[]) =>
  goals.length === 1 ? `my goal is to ${goalsSentence(goals)}` : `my goals, in order, are ${goalsSentence(goals)}`;

export const PRIORITIES_PLACEHOLDER = "[muscles to bring up, muscles to just keep, anything to avoid]";

type ProfileBasics = Pick<UserProfile, "availableDays" | "trainingAge" | "goal" | "weightUnit"> & Pick<Partial<UserProfile>, "goals">;

/**
 * The prompt a lifter pastes into their AI so it builds a mesocycle through the
 * Myoquant connector. Tool names match `src/lib/agents/server.ts`.
 */
export function mesocycleHandoffPrompt(profile: ProfileBasics | null): string {
  const about = profile
    ? `About me: I train ${profile.availableDays} ${profile.availableDays === 1 ? "day" : "days"} a week, ` +
      `I'm ${profile.trainingAge === "intermediate" || profile.trainingAge === "advanced" ? "an" : "a"} ${profile.trainingAge} lifter, ` +
      `${goalsLine(goalsOf(profile))}, and I log weights in ${profile.weightUnit}.`
    : "About me: read my profile with get_profile.";
  return [
    "Build my next plan in Myoquant using the Myoquant connector.",
    "",
    about,
    `My priorities: ${PRIORITIES_PLACEHOLDER}`,
    "",
    "1. Read get_profile, list_mesocycles and get_analytics to see my setup and recent training.",
    "2. Pick a split with list_splits and exercises with search_exercises (use their exercise IDs).",
    "3. Call preview_change with action create_mesocycle, then show me the days, exercises, sets and weeks.",
    "4. Only after I say yes, call apply_change with that preview.",
  ].join("\n");
}
