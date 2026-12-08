"use client";

import { useAuth } from "@/lib/auth";
import { useLocalMode } from "@/lib/local-mode";
import { useNow } from "@/lib/use-now";
import { Card, LinkButton } from "@/components/ui";
import { cn } from "@/lib/utils";
import { formatCents, useWake } from "@/components/wake/use-wake";

/**
 * Wake Me Up on Today: the morning's photo while its window is open, otherwise what is owed. Nothing for a signed-out
 * or local-only lifter (it needs the server), nothing before setup, and nothing on a quiet morning with a clean slate.
 * Shown with or without an active plan; it renders nothing at all when quiet, so it leaves no gap.
 */
export function WakeCard({ className }: { className?: string }) {
  const { user } = useAuth();
  const local = useLocalMode();
  if (!user || local) return null;
  return <WakeCardBody className={className} />;
}

function WakeCardBody({ className }: { className?: string }) {
  const { state } = useWake();
  const now = useNow().getTime();
  const today = state?.today;
  if (!state?.settings || !today) return null;

  // The server sends the target only once the window opens.
  const open = today.status === "open" && today.target !== null && today.opensAt !== null && now >= today.opensAt
    && (today.deadline === null || now <= today.deadline);
  if (open) {
    return (
      <Card as="section" className={cn("p-5", className)}>
        <h2 className="text-base font-medium [overflow-wrap:anywhere]">Photograph: {today.target}</h2>
        <LinkButton href="/wake" variant="priority" block className="mt-4">Wake up</LinkButton>
      </Card>
    );
  }
  if (state.owedCents > 0) {
    return (
      <Card as="section" className={cn("flex items-center justify-between gap-3 p-4", className)}>
        <p className="text-sm tabular-nums">You owe {state.settings.recipientName} {formatCents(state.owedCents)}</p>
        <LinkButton href="/wake/ledger" size="sm" variant="ghost">Settle</LinkButton>
      </Card>
    );
  }
  return null;
}
