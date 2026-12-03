import { get, set, del } from "idb-keyval";
import type { StateStorage } from "zustand/middleware";
import { reportSyncError } from "./sync-status";

// Keys whose read failed this session. Writing them would replace the user's
// saved data with whatever is in memory, so they stay read-only until reload.
const unreadable = new Set<string>();
// Keys read at least once this session. Zustand's persist writes on every state change,
// including changes made before its async rehydration finishes (e.g. setting the `hydrated`
// flag at boot). Writing then would save the empty defaults over the user's data, so a key
// is only written after it has been read.
const loaded = new Set<string>();

/**
 * Zustand persist storage backed by IndexedDB (via idb-keyval).
 * Used so the app survives a refresh / offline relaunch, which is critical for
 * a gym PWA where the screen locks mid-set. Cloud (Supabase) remains the source
 * of truth; this is the local cache.
 *
 * Storage errors are logged and shown as a sync error instead of being thrown
 * into React (zustand's setState does not catch a rejected write).
 */
export const idbStorage: StateStorage = {
  getItem: async (name) => {
    try {
      const value = await get<string>(name);
      unreadable.delete(name);
      loaded.add(name);
      return value ?? null;
    } catch (err) {
      unreadable.add(name);
      console.error(`Reading ${name} from local storage failed:`, err);
      reportSyncError(err);
      return null;
    }
  },
  setItem: async (name, value) => {
    if (unreadable.has(name) || !loaded.has(name)) return;
    try {
      await set(name, value);
    } catch (err) {
      console.error(`Saving ${name} to local storage failed:`, err);
      reportSyncError(err);
    }
  },
  removeItem: async (name) => {
    try {
      await del(name);
    } catch (err) {
      console.error(`Removing ${name} from local storage failed:`, err);
    }
  },
};

let persistRequested = false;

/**
 * Ask the browser not to evict this origin's storage under pressure (iOS and
 * Chrome may otherwise clear IndexedDB for a rarely opened PWA). Asked once;
 * harmless where unsupported.
 */
export async function requestPersistentStorage(): Promise<void> {
  if (persistRequested) return;
  persistRequested = true;
  try {
    if (typeof navigator === "undefined") return;
    await navigator.storage?.persist?.();
  } catch (err) {
    console.error("Requesting persistent storage failed:", err);
  }
}
