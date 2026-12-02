"use client";

import { useEffect, useState } from "react";
import { StatusDot } from "@/components/ui";
import { notifyCloudConflict } from "@/lib/cloud-version";
import { flushOutbox } from "@/lib/outbox";
import { useSyncStatus, type SyncState } from "@/lib/sync-status";

const COPY: Record<Exclude<SyncState, "synced">, string> = {
  pending: "Saved on this phone, will sync",
  offline: "Saved on this phone, will sync",
  conflict: "Sync paused: refresh needed",
  error: "Couldn't sync. Retrying",
};

// Most writes land within a second; only show "pending" when it lingers.
const PENDING_DELAY_MS = 3000;

/**
 * Small top-of-screen chip shown only while local work is not yet in the
 * cloud. Tapping retries now, or for a conflict brings up the refresh banner.
 * Sits in the page flow at the top (pushing content down rather than covering
 * headings) and never touches the bottom nav or the live-workout dock.
 */
export function SyncStatusChip() {
  const state = useSyncStatus((s) => s.state);
  const [pendingShown, setPendingShown] = useState(false);

  useEffect(() => {
    if (state !== "pending") return;
    const timer = setTimeout(() => setPendingShown(true), PENDING_DELAY_MS);
    return () => { clearTimeout(timer); setPendingShown(false); };
  }, [state]);

  if (state === "synced" || (state === "pending" && !pendingShown)) return null;

  const onTap = () => {
    if (state === "conflict") notifyCloudConflict();
    else void flushOutbox({ force: true });
  };

  return (
    <div className="sticky top-0 z-[var(--z-banner)] flex justify-center pb-1 safe-area-top">
      <button
        type="button"
        onClick={onTap}
        aria-live="polite"
        className="glass mt-2 inline-flex min-h-11 items-center gap-2 rounded-full px-4 text-xs font-medium text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        {/* Dot only: the kit's label style is uppercase, this copy is sentence case. */}
        <StatusDot tone="neutral">{null}</StatusDot>
        <span>{COPY[state]}</span>
      </button>
    </div>
  );
}
