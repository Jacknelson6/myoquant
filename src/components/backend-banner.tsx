"use client";

import { AlertTriangle } from "lucide-react";
import { isSupabaseConfigured } from "@/lib/supabase";
import { SyncStatusChip } from "@/components/sync-status-chip";

/**
 * Renders a persistent warning when the Supabase backend env vars were not present
 * at build time. Without them the app ships a placeholder client and auth/persistence
 * silently fail — this makes the most common deploy mistake obvious instead of invisible.
 *
 * Rendered in normal document flow (sticky, not fixed) so it pushes the shell down
 * instead of overlapping content and the toast stack.
 */
export function BackendBanner() {
  // With a backend, this slot shows the sync chip instead (hidden while synced).
  if (isSupabaseConfigured) return <SyncStatusChip />;

  return (
    <div
      role="alert"
      className="sticky top-0 z-[var(--z-banner)] safe-area-top flex items-start justify-center gap-2 bg-warning px-4 py-2 text-xs font-medium text-background"
    >
      <AlertTriangle size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
      <span>
        Backend not configured. Set{" "}
        <code className="font-mono">NEXT_PUBLIC_SUPABASE_URL</code> and{" "}
        <code className="font-mono">NEXT_PUBLIC_SUPABASE_ANON_KEY</code> at build time. Sign-in and
        data sync are disabled.
      </span>
    </div>
  );
}
