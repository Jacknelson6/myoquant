"use client";

import { useState } from "react";
import { AuthGuard } from "@/components/auth-guard";
import { BigNumber, Button, Card, EmptyState, LinkButton, PageSkeleton, SectionTitle, Sheet, SubPage } from "@/components/ui";
import { Myo } from "@/components/myo/myo";
import { formatCents, useWake, WAKE_ERRORS } from "@/components/wake/use-wake";

export default function WakeLedgerPage() {
  return (
    <AuthGuard>
      <LedgerContent />
    </AuthGuard>
  );
}

function day(date: string): string {
  return new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
}

function LedgerContent() {
  const { state, loading, error, run, reload } = useWake();
  const [confirm, setConfirm] = useState(false);
  const [paying, setPaying] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  if (loading && !state) return <PageSkeleton blocks={["h-40", "h-14", "h-48"]} />;

  if (!state?.settings) {
    return (
      <SubPage title="Owed" backHref="/wake">
        <div className="px-4 pb-4">
          <EmptyState art={<Myo pose="concerned" size={88} />} title={state ? WAKE_ERRORS.not_set_up : error ?? WAKE_ERRORS.try_again}
            action={state ? undefined : { label: "Try again", onClick: reload }} />
        </div>
      </SubPage>
    );
  }

  const owed = state.owedCents;
  const recipient = state.settings.recipientName;

  async function markPaid() {
    setPaying(true);
    setMessage(null);
    const res = await run({ action: "pay", amountCents: owed });
    setPaying(false);
    setConfirm(false);
    if (!res.ok) { setMessage(res.message); reload(); }
  }

  return (
    <SubPage title="Owed" backHref="/wake">
      <div className="space-y-6 px-4 pb-4">
        {owed > 0 ? (
          <section className="card px-5 pb-5 pt-6" aria-label={`${formatCents(owed)} owed to ${recipient}`}>
            <BigNumber value={formatCents(owed)} unit={`to ${recipient}`} size="xl" />
            <div className="mt-5 space-y-3">
              <LinkButton variant="priority" block href={state.settings.payUrl} target="_blank" rel="noopener noreferrer" prefetch={false}>
                Pay {recipient} {formatCents(owed)}
              </LinkButton>
              <Button variant="glass" block disabled={paying} onClick={() => setConfirm(true)}>Mark paid</Button>
            </div>
            {message && <p className="mt-3 text-sm text-foreground/85" role="alert">{message}</p>}
          </section>
        ) : (
          <EmptyState art={<Myo pose="proud" size={88} />} title="All square" />
        )}

        {state.misses.length > 0 && (
          <section aria-labelledby="wake-misses">
            <SectionTitle action={<span className="text-sm text-text-muted">Last 60 days</span>}><span id="wake-misses">Missed mornings</span></SectionTitle>
            <Card flat className="divide-y divide-border px-4">
              {state.misses.map((m) => (
                <div key={m.date} className="flex items-center justify-between gap-3 py-3">
                  <span className="text-sm">{day(m.date)}</span>
                  <span className="text-sm tabular-nums text-text-muted">{formatCents(m.stakeCents)}</span>
                </div>
              ))}
            </Card>
          </section>
        )}
      </div>

      <Sheet open={confirm} onClose={() => setConfirm(false)} title={`Mark ${formatCents(owed)} as paid to ${recipient}?`}
        footer={<Button variant="priority" block disabled={paying} onClick={() => void markPaid()}>{paying ? "Saving…" : "Mark paid"}</Button>}>
        <p className="hidden text-sm text-text-muted md:block">This clears what you owe here. It does not send any money.</p>
      </Sheet>
    </SubPage>
  );
}
