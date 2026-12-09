"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronRight, SlidersHorizontal } from "lucide-react";
import { AuthGuard } from "@/components/auth-guard";
import { BigNumber, Button, EmptyState, IconButton, PageSkeleton, SubPage } from "@/components/ui";
import { Myo } from "@/components/myo/myo";
import { formatCents, useWake, WAKE_ERRORS, type WakeState } from "@/components/wake/use-wake";
import { photoToJpegDataUrl } from "@/lib/wake/image";
import { addDays, nextWindowAfter, weekdayOf } from "@/lib/wake/schedule";
import { useNow } from "@/lib/use-now";
import { cn } from "@/lib/utils";

type CheckResult = { approved: boolean; reason: string; state: WakeState };

export default function WakePage() {
  return (
    <AuthGuard>
      <WakeContent />
    </AuthGuard>
  );
}

/** "12 min left", "1 h 5 min left". */
function timeLeft(ms: number): string {
  const mins = Math.max(1, Math.ceil(ms / 60_000));
  if (mins < 60) return `${mins} min left`;
  const h = Math.floor(mins / 60), m = mins % 60;
  return m ? `${h} h ${m} min left` : `${h} h left`;
}

function clock(ms: number, timeZone: string): string {
  return new Date(ms).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone });
}

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function WakeContent() {
  const router = useRouter();
  const { state, loading, error, run, reload } = useWake();
  const now = useNow(30_000).getTime();
  const input = useRef<HTMLInputElement>(null);
  const [checking, setChecking] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function onFile(file: File | undefined) {
    if (!file) return;
    setChecking(true);
    setMessage(null);
    let image: string;
    try {
      image = await photoToJpegDataUrl(file);
    } catch {
      // Some browsers cannot decode every camera format (HEIC): ask for another photo instead of failing.
      setMessage(WAKE_ERRORS.try_again);
      setChecking(false);
      return;
    }
    const res = await run<CheckResult>({ action: "check", image });
    if (res.ok) setMessage(res.data.reason);
    else {
      setMessage(res.message);
      // The server may have decided before this client gave up: show what it actually recorded.
      reload();
    }
    setChecking(false);
  }

  const settingsButton = (
    <IconButton label="Wake Me Up settings" onClick={() => router.push("/wake/setup")}>
      <SlidersHorizontal size={18} aria-hidden="true" />
    </IconButton>
  );

  if (loading && !state) return <PageSkeleton blocks={["h-56", "h-14"]} />;

  if (!state) {
    return (
      <SubPage title="Wake Me Up" backHref="/dashboard">
        <div className="px-4 pb-4">
          <EmptyState art={<Myo pose="concerned" size={88} />} title={error ?? WAKE_ERRORS.try_again}
            action={{ label: "Try again", onClick: reload }} />
        </div>
      </SubPage>
    );
  }

  if (!state.settings || !state.today) {
    return (
      <SubPage title="Wake Me Up" backHref="/dashboard">
        <div className="px-4 pb-4">
          <EmptyState art={<Myo pose="sleepy" size={88} />} title="Wake up on purpose"
            body="Each morning Ember names one thing to photograph. Miss the deadline and you owe your stake."
            action={{ label: "Set up", onClick: () => router.push("/wake/setup") }} />
        </div>
      </SubPage>
    );
  }

  const { settings, today } = state;
  const late = today.status === "open" && today.deadline !== null && now > today.deadline;
  const early = today.status === "open" && today.opensAt !== null && now < today.opensAt;
  // A first setup starts the next day: say so instead of a bare "no check today".
  const next = today.status === "none" || today.status === "off" ? nextWindowAfter(settings, today.date) : null;
  const notStarted = !!settings.activeFrom && today.date < settings.activeFrom;
  const nextDay = next ? (next.date === addDays(today.date, 1) ? "tomorrow" : WEEKDAYS[weekdayOf(next.date)]) : null;

  return (
    <SubPage title="Wake Me Up" backHref="/dashboard" trailing={settingsButton}>
      <div className="px-4 pb-4">
        <section className="card relative overflow-hidden px-5 pb-5 pt-6" aria-live="polite">
          <span aria-hidden="true" className={cn("pointer-events-none absolute -right-10 -top-16 h-64 w-64 rounded-full blur-3xl",
            today.status === "approved" || (today.status === "open" && !late) ? "bg-ember/20" : "bg-white/[0.04]")} />
          <div className="relative">
            {today.status === "open" && !late && (early || !today.target) && (
              // The target stays hidden until the window opens.
              <h2 className="text-2xl font-semibold leading-tight tracking-[-0.01em] tabular-nums">
                {today.opensAt !== null ? `Opens at ${clock(today.opensAt, settings.timezone)}` : "Not open yet"}
              </h2>
            )}
            {today.status === "open" && !late && !early && today.target && (
              <>
                <h2 className="text-2xl font-semibold leading-tight tracking-[-0.01em] [overflow-wrap:anywhere]">Photograph: {today.target}</h2>
                {today.deadline !== null && <p className="mt-2 text-sm tabular-nums text-text-muted">{timeLeft(today.deadline - now)}</p>}
                <p className="mt-1 hidden text-sm text-text-muted md:block">Ember checks the photo and answers in one line.</p>
                <input ref={input} type="file" accept="image/*" capture="environment" className="hidden"
                  onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ""; void onFile(file); }} />
                <Button variant="priority" size="lg" block className="mt-5" disabled={checking}
                  onClick={() => input.current?.click()}>
                  {checking ? "Checking…" : "Take the photo"}
                </Button>
                {message && <p className="mt-3 text-sm text-foreground/85">{message}</p>}
              </>
            )}
            {late && (
              <h2 className="text-2xl font-semibold leading-tight tracking-[-0.01em]">Too late for today.</h2>
            )}
            {today.status === "approved" && (
              <>
                <h2 className="text-2xl font-semibold leading-tight tracking-[-0.01em]">You&apos;re up</h2>
                <BigNumber value={state.streak} unit="day streak" size="xl" className="mt-3 text-ember" />
              </>
            )}
            {today.status === "missed" && (
              <>
                <h2 className="text-2xl font-semibold leading-tight tracking-[-0.01em]">Missed today</h2>
                <p className="mt-2 text-sm tabular-nums text-text-muted">+{formatCents(state.misses.find((m) => m.date === today.date)?.stakeCents ?? settings.stakeCents)} owed</p>
              </>
            )}
            {(today.status === "none" || today.status === "off") && (
              <>
                <h2 className="text-2xl font-semibold leading-tight tracking-[-0.01em]">
                  {notStarted && nextDay ? `Starts ${nextDay}` : "No wake check today"}
                </h2>
                {next && nextDay && (
                  <p className="mt-2 text-sm tabular-nums text-text-muted">
                    {notStarted ? `Opens at ${clock(next.opensAt, settings.timezone)}` : `Next opens ${nextDay} at ${clock(next.opensAt, settings.timezone)}`}
                  </p>
                )}
              </>
            )}
          </div>
        </section>

        {state.owedCents > 0 && (
          <Link href="/wake/ledger"
            className="card mt-6 flex w-full items-center gap-3 px-4 py-3.5 text-left transition-transform duration-150 ease-out active:scale-[0.98]">
            <span className="min-w-0 flex-1 text-base font-semibold tabular-nums">Owe {settings.recipientName} {formatCents(state.owedCents)}</span>
            <ChevronRight size={18} className="shrink-0 text-text-muted" aria-hidden="true" />
          </Link>
        )}
      </div>
    </SubPage>
  );
}
