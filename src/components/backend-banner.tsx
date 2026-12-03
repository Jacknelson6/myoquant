"use client";

import { AlertTriangle } from "lucide-react";
import { isSupabaseConfigured } from "@/lib/supabase";
import { SyncStatusChip } from "@/components/sync-status-chip";

/**
 * With a backend, the sync chip (hidden while synced). A build without Supabase
 * settings is a local-only app (free static self-host), so nothing shows by
 * default; `?backend-warning` brings the old setup warning back for debugging.
 *
 * Rendered in normal document flow (sticky, not fixed) so it pushes the shell down
 * instead of overlapping content and the toast stack.
 */
export function BackendBanner() {
  if (isSupabaseConfigured) return <SyncStatusChip />;
  if (typeof window === "undefined" || !new URLSearchParams(window.location.search).has("backend-warning")) return null;

  return (
    <div
      role="alert"
      className="sticky top-0 z-[var(--z-banner)] safe-area-top flex items-start justify-center gap-2 bg-warning px-4 py-2 text-xs font-medium text-background"
    >
      <AlertTriangle size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
      <span>
        Backend not configured. Set{" "}
        <code className="font-mono">NEXT_PUBLIC_SUPABASE_URL</code> and{" "}
        <code className="font-mono">NEXT_PUBLIC_SUPABASE_ANON_KEY</code> at build time for accounts and
        sync. Without them the app runs local-only.
      </span>
    </div>
  );
}
