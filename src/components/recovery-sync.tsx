"use client";

import { useEffect } from "react";
import { useAuth } from "@/lib/auth";
import { useAppStore } from "@/lib/store";
import { syncRecovery } from "@/lib/wearables/client";

/** How stale the cached readings may get before opening the app asks the server again (it throttles Oura to 15 min). */
const STALE_MS = 10 * 60_000;

/**
 * Keeps Oura readings fresh without a trip to Settings: on app open and whenever the installed app comes back to the
 * foreground, if a wearable is connected and the cache is older than ten minutes. Renders nothing.
 */
export function RecoverySync() {
  const { user } = useAuth();
  useEffect(() => {
    if (!user) return;
    const maybeSync = () => {
      if (document.visibilityState !== "visible") return;
      const r = useAppStore.getState().recovery;
      if (!r?.connection || r.connection.status !== "connected") return;
      if (Date.now() - r.fetchedAt < STALE_MS) return;
      void syncRecovery();
    };
    maybeSync();
    document.addEventListener("visibilitychange", maybeSync);
    window.addEventListener("pageshow", maybeSync);
    return () => {
      document.removeEventListener("visibilitychange", maybeSync);
      window.removeEventListener("pageshow", maybeSync);
    };
  }, [user]);
  return null;
}
