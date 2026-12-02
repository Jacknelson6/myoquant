import { create } from "zustand";

/**
 * What the user should know about cloud sync. "synced" hides the chip; every
 * other state means local work is safe on this device but not yet in the cloud
 * (or the cloud is asking for a refresh first).
 */
export type SyncState = "synced" | "pending" | "offline" | "conflict" | "error";

export interface SyncStatus {
  state: SyncState;
  /** Queued writes for the signed-in account. */
  pending: number;
  lastError: string | null;
  lastSyncedAt: number | null;
}

export const useSyncStatus = create<SyncStatus>()(() => ({
  state: "synced",
  pending: 0,
  lastError: null,
  lastSyncedAt: null,
}));

export function setSyncStatus(update: Partial<SyncStatus>) {
  useSyncStatus.setState(update);
}

export function describeSyncError(error: unknown): string {
  if (!error) return "Unknown sync error";
  if (typeof error === "string") return error;
  if (error instanceof Error) return error.message;
  const e = error as { message?: unknown; code?: unknown };
  if (typeof e.message === "string") return typeof e.code === "string" && e.code ? `${e.code}: ${e.message}` : e.message;
  try { return JSON.stringify(error); } catch { return String(error); }
}

export function isConflictError(error: unknown): boolean {
  return !!error && typeof error === "object" && (error as { message?: unknown }).message === "agent_sync_conflict";
}

/**
 * Report a failed cloud write that does not go through the outbox (the debounced
 * active-workout save, hydrate re-pushes, local storage). A conflict hands over
 * to the existing refresh banner flow; anything else shows "retrying".
 */
export function reportSyncError(error: unknown) {
  useSyncStatus.setState({
    state: isConflictError(error) ? "conflict" : "error",
    lastError: describeSyncError(error),
  });
}

/** A direct write succeeded. Clears a stale error only when nothing is queued. */
export function reportSyncOk() {
  const { pending, state } = useSyncStatus.getState();
  if (pending === 0 && (state === "error" || state === "pending" || state === "offline")) {
    useSyncStatus.setState({ state: "synced", lastError: null, lastSyncedAt: Date.now() });
  }
}

/** A hydrate read the latest cloud state, so a paused (conflict) sync may resume. */
export function reportCloudRefreshed() {
  const { pending, state } = useSyncStatus.getState();
  if (state !== "conflict") return;
  useSyncStatus.setState(pending > 0
    ? { state: "pending" }
    : { state: "synced", lastError: null, lastSyncedAt: Date.now() });
}
