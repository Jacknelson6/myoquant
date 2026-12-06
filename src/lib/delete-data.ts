import { supabase, isSupabaseConfigured } from "./supabase";
import { discardOutbox, getUserId } from "./outbox";
import { cancelPendingWorkoutSync, useAppStore } from "./store";
import { hydrateFromCloud } from "./sync";
import { disconnectOura } from "./wearables/client";

export type DeleteDataResult = { ok: true } | { error: string };

/**
 * Erases the signed-in user's training data from the cloud and this phone.
 *
 * Runs online and immediately, never through the outbox (ADR 0003): a queued delete
 * could replay later over data the user has saved since.
 */
export async function deleteMyData(): Promise<DeleteDataResult> {
  let userId: string | undefined;
  if (isSupabaseConfigured) {
    try {
      userId = await getUserId();
    } catch {
      return { error: "Couldn't confirm your account. Check your connection and try again." };
    }
  }
  // Only cloud data needs a connection; without an account this just clears the phone.
  if (userId && typeof navigator !== "undefined" && navigator.onLine === false) {
    return { error: "You're offline. Connect to delete your data." };
  }
  // A pending in-progress workout save must not fire mid-delete and recreate a row.
  cancelPendingWorkoutSync();

  if (userId) {
    // A database function cannot call Oura, so revoke there first. Best effort: the RPC below deletes the
    // connection, tokens and readings whether or not this worked.
    if (useAppStore.getState().recovery?.connection) await disconnectOura().catch(() => undefined);
    let failed: string | null = null;
    try {
      const { error } = await supabase.rpc("delete_my_data");
      if (error) failed = error.message;
    } catch (err) {
      failed = err instanceof Error ? err.message : "network";
    }
    if (failed !== null) {
      console.error("deleteMyData failed:", failed);
      return { error: "Couldn't delete your data. Nothing was changed. Check your connection and try again." };
    }
    // Queued saves must not recreate what was just deleted.
    await discardOutbox(userId);
  }

  useAppStore.getState().clearUserData();
  if (userId) {
    // Read the (now empty) cloud so the app picks up its new epoch. The data is already gone,
    // so a failed refresh is not a failed delete.
    try {
      await hydrateFromCloud(userId, { acceptRemote: true });
    } catch (err) {
      console.error("deleteMyData: refresh after delete failed", err);
    }
    useAppStore.getState().setOwner(userId);
  }
  useAppStore.setState({ hydrated: true });
  return { ok: true };
}
