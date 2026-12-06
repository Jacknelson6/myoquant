// Progress seen: the only progress state that is stored. Streak, XP, levels and badges are derived from Session
// history (see engine.ts); what is stored is what the lifter has already been shown, so nothing celebrates or
// teaches twice, on this device or another. Lives in user_preferences.progress_seen (jsonb) and travels through
// the preferences outbox kind (docs/adr/0001).

import { DEFAULT_LOOK } from "./unlocks.ts";

/** Id lists that only ever grow. Two devices merge by union, so a later ticket adds a list here and nothing else. */
export const SEEN_LISTS = ["claimed", "lessons", "opened"] as const;
export type SeenList = (typeof SEEN_LISTS)[number];

export interface ProgressSeen {
  /** Celebrations already shown and claimed: "session:<id>", "streak:<week start>", "level:<n>", "badge:<id>:<tier>". */
  claimed: string[];
  /** Trainer lessons already shown, by concept id. */
  lessons: string[];
  /** "New" tags the lifter has opened. */
  opened: string[];
  /** Trainer tips switch. `at` is when it last changed, so the later change wins across devices (0 = never changed). */
  tips: { on: boolean; at: number };
  /** Chosen accent theme and trainer outfit (unlock keys). Shown only when unlocked; the later choice wins across devices. */
  look: { theme: string; outfit: string; at: number };
}

export const EMPTY_PROGRESS_SEEN: ProgressSeen = { claimed: [], lessons: [], opened: [], tips: { on: true, at: 0 },
  look: { ...DEFAULT_LOOK, at: 0 } };

const ids = (v: unknown): string[] => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string"))] : []);

/** Read a stored or cloud value. Anything missing or malformed reads as nothing seen, tips on. */
export function progressSeenFrom(raw: unknown): ProgressSeen {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return structuredClone(EMPTY_PROGRESS_SEEN);
  const r = raw as Record<string, unknown>;
  const t = r.tips as Record<string, unknown> | undefined;
  const tips = t && typeof t === "object" && typeof t.on === "boolean"
    ? { on: t.on, at: typeof t.at === "number" && Number.isFinite(t.at) ? t.at : 0 } : { ...EMPTY_PROGRESS_SEEN.tips };
  const l = r.look as Record<string, unknown> | undefined;
  const look = l && typeof l === "object" && typeof l.theme === "string" && typeof l.outfit === "string"
    ? { theme: l.theme, outfit: l.outfit, at: typeof l.at === "number" && Number.isFinite(l.at) ? l.at : 0 } : { ...EMPTY_PROGRESS_SEEN.look };
  return { claimed: ids(r.claimed), lessons: ids(r.lessons), opened: ids(r.opened), tips, look };
}

/** Union of every id list (first copy's order, then the second's additions); the later tips and look changes win. */
export function mergeProgressSeen(a: ProgressSeen, b: ProgressSeen): ProgressSeen {
  const out = {
    tips: b.tips.at > a.tips.at ? { ...b.tips } : { ...a.tips },
    look: b.look.at > a.look.at ? { ...b.look } : { ...a.look },
  } as ProgressSeen;
  for (const list of SEEN_LISTS) out[list] = [...new Set([...a[list], ...b[list]])];
  return out;
}

/** True when `b` holds an id, a tips change or a look change that `a` lacks. */
export function addsToSeen(a: ProgressSeen, b: ProgressSeen): boolean {
  return b.tips.at > a.tips.at || b.look.at > a.look.at || SEEN_LISTS.some(list => b[list].some(id => !a[list].includes(id)));
}
