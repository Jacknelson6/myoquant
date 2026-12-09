"use client";

import { useAuth } from "@/lib/auth";
import { useLocalMode } from "@/lib/local-mode";
import { useNow } from "@/lib/use-now";
import { Card, LinkButton } from "@/components/ui";
import { cn } from "@/lib/utils";
import { formatCents, useWake } from "@/components/wake/use-wake";

/**
 * Wake Me Up on Today: the morning's photo while its window is open, what is owed, an invitation before setup, and a
 * quiet row with the streak otherwise, so the feature is always one tap from Home. Nothing for a signed-out or
 * local-only lifter (it needs the server). Shown with or without an active plan.
 */
export function WakeCard({ className }: { className?: string }) {
  const { user } = useAuth();
  const local = useLocalMode();
  if (!user || local) return null;
  return <WakeCardBody className={className} />;
}

function WakeCardBody({ className }: { className?: string }) {
  const { state, loading } = useWake();
  const now = useNow().getTime();
  if (loading || !state) return null;
  if (!state.settings) {
    return (
      <Card as="section" className={cn("p-5", className)}>
        <h2 className="text-base font-medium">Wake Me Up</h2>
        <p className="mt-1 hidden text-sm text-text-muted md:block">Snap a photo each morning to prove you&apos;re up.</p>
        <LinkButton href="/wake/setup" variant="secondary" block className="mt-4">Set up</LinkButton>
      </Card>
    );
  }
  const today = state.today;

  // The server sends the target only once the window opens.
  const open = !!today && today.status === "open" && today.target !== null && today.opensAt !== null && now >= today.opensAt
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
  return (
    <Card as="section" className={cn("flex items-center justify-between gap-3 p-4", className)}>
      <p className="text-sm tabular-nums">
        Wake Me Up{!state.settings.enabled ? " is off" : state.streak > 0 ? ` · ${state.streak}-day streak` : ""}
      </p>
      <LinkButton href="/wake/setup" size="sm" variant="ghost">{state.settings.enabled ? "Edit" : "Turn on"}</LinkButton>
    </Card>
  );
}
