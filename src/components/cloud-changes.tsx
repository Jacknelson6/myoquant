"use client";

import { useEffect, useState } from "react";
import { useAuth } from "@/lib/auth";
import { useAppStore } from "@/lib/store";
import { supabase } from "@/lib/supabase";
import { getCloudEpoch } from "@/lib/cloud-version";
import { hydrateFromCloud } from "@/lib/sync";
import { CloudRefreshError } from "@/lib/cloud-refresh-error";

export function CloudChanges() {
  const { user } = useAuth();
  const [changed, setChanged] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!user) return;
    const onConflict = () => setChanged(true);
    const onFocus = async () => {
      if (!useAppStore.getState().hydrated) return;
      const { data, error } = await supabase.rpc("agent_epoch");
      if (!error && Number(data) !== getCloudEpoch()) setChanged(true);
    };
    window.addEventListener("myoquant:sync-conflict", onConflict);
    window.addEventListener("focus", onFocus);
    window.addEventListener("online", onFocus);
    return () => { window.removeEventListener("myoquant:sync-conflict", onConflict); window.removeEventListener("focus", onFocus); window.removeEventListener("online", onFocus); };
  }, [user]);
  if (!user || !changed) return null;
  const refresh = async () => {
    setBusy(true); setError("");
    try {
      const state = useAppStore.getState();
      const backup = { profile: state.profile, mesocycles: state.mesocycles, customExercises: state.customExercises, customSplits: state.customSplits, favoriteExercises: state.favoriteExercises, activeWorkout: state.activeWorkout, exportedAt: new Date().toISOString(), version: "0.2.0" };
      const url = URL.createObjectURL(new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" }));
      const link = document.createElement("a"); link.href = url; link.download = `myoquant-local-before-refresh-${Date.now()}.json`;
      link.hidden = true; document.body.appendChild(link);
      try { link.click(); }
      finally { link.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000); }
      await hydrateFromCloud(user.id, { acceptRemote: true });
      setChanged(false);
    } catch (error) {
      setError(error instanceof CloudRefreshError
        ? `${error.message} Your local backup is available. Reference: ${error.reference}`
        : "Could not create the local backup. Your data is still on this device. Try again.");
    }
    finally { setBusy(false); }
  };
  return <aside role="alert" className="relative z-50 bg-surface border-b border-border px-4 py-3 text-sm">
    <div className="mx-auto max-w-[640px] space-y-2">
      <p className="font-semibold">Your agent updated Myoquant</p>
      <p className="text-text-light">Save a copy of this device&apos;s work, then load the latest cloud data to continue. Any unsynced workout will be kept in the downloaded backup.</p>
      <button type="button" disabled={busy} onClick={() => void refresh()} className="min-h-11 rounded-sm bg-accent px-4 text-background font-semibold disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">{busy ? "Refreshing..." : "Save local backup and refresh"}</button>
      {error && <p className="text-warning">{error}</p>}
    </div>
  </aside>;
}
