// Which Lesson each Session showed and which bubbles were dismissed. Kept in sessionStorage, so a reload in the
// middle of a Session shows no second Lesson, and wiped with the user's data (see clearUserData in store.ts).
import type { ConceptId } from "./curriculum.ts";

const KEY = "myoquant-trainer-lessons";

type Storage = Pick<globalThis.Storage, "getItem" | "setItem" | "removeItem">;
interface Memory { shown: Record<string, ConceptId>; dismissed: string[] }

const browserStorage = (): Storage | null => (typeof sessionStorage === "undefined" ? null : sessionStorage);

function read(store: Storage | null): Memory {
  try {
    const raw = JSON.parse(store?.getItem(KEY) ?? "null") as Partial<Memory> | null;
    return {
      shown: raw?.shown && typeof raw.shown === "object" && !Array.isArray(raw.shown) ? raw.shown : {},
      dismissed: Array.isArray(raw?.dismissed) ? raw.dismissed.filter((k): k is string => typeof k === "string") : [],
    };
  } catch {
    return { shown: {}, dismissed: [] };
  }
}

function write(store: Storage | null, memory: Memory): void {
  try { store?.setItem(KEY, JSON.stringify(memory)); } catch { /* storage full or blocked: the Lesson may show again */ }
}

/** The per-Session Lesson record, keyed by `sessionKey` (Workout slot and block week). */
export function lessonMemory(store: Storage | null = browserStorage()) {
  return {
    shown: (key: string): ConceptId | undefined => read(store).shown[key],
    remember: (key: string, id: ConceptId) => { const m = read(store); m.shown[key] = id; write(store, m); },
    dismissed: (key: string): boolean => read(store).dismissed.includes(key),
    dismiss: (key: string) => { const m = read(store); if (!m.dismissed.includes(key)) m.dismissed.push(key); write(store, m); },
  };
}

export function clearLessonMemory(store: Storage | null = browserStorage()): void {
  try { store?.removeItem(KEY); } catch { /* nothing to clear */ }
}
