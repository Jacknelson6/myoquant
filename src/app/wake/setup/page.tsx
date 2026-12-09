"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { AuthGuard } from "@/components/auth-guard";
import { Button, Card, Chip, EmptyState, PageSkeleton, SectionTitle, Segmented, SubPage, Switch } from "@/components/ui";
import { Myo } from "@/components/myo/myo";
import { useWake, WAKE_ERRORS, type WakeState } from "@/components/wake/use-wake";
import { PRESET_TARGETS } from "@/lib/wake/target";
import { addDays, localDateIn } from "@/lib/wake/schedule";
import { useNow } from "@/lib/use-now";

type Settings = NonNullable<WakeState["settings"]>;
type Run = ReturnType<typeof useWake>["run"];

/** Mon to Sun on screen; the schedule is indexed from Sunday (0). */
const DAYS: { index: number; label: string }[] = [
  { index: 1, label: "Monday" }, { index: 2, label: "Tuesday" }, { index: 3, label: "Wednesday" }, { index: 4, label: "Thursday" },
  { index: 5, label: "Friday" }, { index: 6, label: "Saturday" }, { index: 0, label: "Sunday" },
];
const GRACE = [10, 15, 20].map((m) => ({ value: String(m), label: `${m} min` }));
const STAKES = [500, 1000, 2000].map((c) => ({ value: String(c), label: `$${c / 100}` }));
const DEFAULT_TIME = "06:30";
const INPUT = "rp-input min-h-[48px] w-full rounded-[16px] px-4 text-base";

export default function WakeSetupPage() {
  return (
    <AuthGuard>
      <WakeSetupContent />
    </AuthGuard>
  );
}

function WakeSetupContent() {
  const { state, loading, error, run, reload } = useWake();
  if (loading && !state) return <PageSkeleton blocks={["h-40", "h-96", "h-40"]} />;
  if (!state) {
    return (
      <SubPage title="Set up" backHref="/wake">
        <div className="px-4 pb-4">
          <EmptyState art={<Myo pose="concerned" size={88} />} title={error ?? WAKE_ERRORS.try_again} action={{ label: "Try again", onClick: reload }} />
        </div>
      </SubPage>
    );
  }
  return <SetupForm existing={state.settings} run={run} />;
}

function SetupForm({ existing, run }: { existing: Settings | null; run: Run }) {
  const router = useRouter();
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const tomorrow = addDays(localDateIn(timezone, useNow().getTime()), 1);

  const [enabled, setEnabled] = useState(existing?.enabled ?? true);
  // Each day keeps its time while switched off, so switching it back on restores it.
  const [days, setDays] = useState(() => Array.from({ length: 7 }, (_, i) => {
    const time = existing ? existing.schedule[i] : i === 0 || i === 6 ? null : DEFAULT_TIME;
    return { on: time !== null, time: time ?? DEFAULT_TIME };
  }));
  const [grace, setGrace] = useState(String(existing?.graceMinutes ?? 15));
  const [stake, setStake] = useState(String(existing?.stakeCents ?? 500));
  const [recipient, setRecipient] = useState(existing?.recipientName ?? "");
  const [payUrl, setPayUrl] = useState(existing?.payUrl ?? "");
  const [targets, setTargets] = useState<string[]>(existing?.targets ?? [PRESET_TARGETS[0]]);
  const [custom, setCustom] = useState("");
  const [offDates, setOffDates] = useState<string[]>(existing?.offDates ?? []);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const extras = targets.filter((t) => !PRESET_TARGETS.includes(t));
  const toggleTarget = (t: string) => setTargets((ts) => ts.includes(t) ? ts.filter((x) => x !== t) : [...ts, t]);
  const customTarget = custom.trim();
  const canAdd = customTarget.length >= 3 && customTarget.length <= 60 && !targets.includes(customTarget) && targets.length < 12;
  const offTomorrow = offDates.includes(tomorrow);
  const validUrl = (() => { try { return payUrl.trim().startsWith("https://") && Boolean(new URL(payUrl.trim())); } catch { return false; } })();
  // Says why Save is off, one thing at a time.
  const missing = targets.length === 0 ? "Pick something to photograph."
    : recipient.trim().length === 0 ? "Add who gets paid."
    : !validUrl ? "Pay link must start with https://"
    : null;
  const valid = missing === null;

  async function save() {
    setSaving(true);
    setMessage(null);
    // Exactly the client's fields: activeFrom and rulesFrom belong to the server.
    const settings = {
      enabled,
      timezone,
      schedule: Array.from({ length: 7 }, (_, i) => days[i].on ? days[i].time : null),
      graceMinutes: Number(grace),
      stakeCents: Number(stake),
      recipientName: recipient.trim(),
      payUrl: payUrl.trim(),
      targets,
      offDates,
    };
    const res = await run({ action: "save_settings", settings });
    setSaving(false);
    if (res.ok) router.push("/wake");
    else setMessage(res.code === "too_late" ? "Too late to take that morning off." : res.message);
  }

  return (
    <SubPage title="Set up" backHref="/wake">
      <div className="space-y-6 px-4 pb-4">
        <Card className="px-4 py-1">
          <Switch checked={enabled} onChange={setEnabled}>On</Switch>
          <Switch checked={offTomorrow} onChange={(off) => setOffDates((ds) => off ? [...ds, tomorrow].sort() : ds.filter((d) => d !== tomorrow))}>
            Off tomorrow
          </Switch>
        </Card>

        <section aria-labelledby="wake-days">
          <SectionTitle><span id="wake-days">Wake time</span></SectionTitle>
          <Card className="divide-y divide-white/[0.08] px-4">
            {DAYS.map(({ index, label }) => (
              <div key={index} className="flex items-center gap-3 py-1">
                <Switch checked={days[index].on} className="flex-1"
                  onChange={(on) => setDays((ds) => ds.map((d, i) => i === index ? { ...d, on } : d))}>
                  {label}
                </Switch>
                <input type="time" aria-label={`${label} wake time`} value={days[index].time} disabled={!days[index].on}
                  onChange={(e) => { const time = e.target.value; if (time) setDays((ds) => ds.map((d, i) => i === index ? { ...d, time } : d)); }}
                  className="rp-input min-h-[44px] w-32 shrink-0 rounded-[16px] px-3 text-base tabular-nums disabled:opacity-40" />
              </div>
            ))}
          </Card>
        </section>

        <section aria-labelledby="wake-grace">
          <SectionTitle><span id="wake-grace">Grace</span></SectionTitle>
          <Segmented id="wake-grace-choice" label="Grace" options={GRACE} value={GRACE.some((o) => o.value === grace) ? grace : undefined} onChange={setGrace} />
        </section>

        <section aria-labelledby="wake-stake">
          <SectionTitle><span id="wake-stake">Stake</span></SectionTitle>
          <Segmented id="wake-stake-choice" label="Stake" options={STAKES} value={STAKES.some((o) => o.value === stake) ? stake : undefined} onChange={setStake} />
          <div className="mt-3 space-y-3">
            <input type="text" aria-label="Who gets paid" placeholder="Who gets paid" maxLength={60} value={recipient}
              onChange={(e) => setRecipient(e.target.value)} className={INPUT} />
            <input type="url" inputMode="url" autoCapitalize="none" spellCheck={false} aria-label="Pay link" placeholder="https://venmo.com/u/..."
              maxLength={300} value={payUrl} onChange={(e) => setPayUrl(e.target.value)} className={INPUT} />
          </div>
        </section>

        <section aria-labelledby="wake-targets">
          <SectionTitle><span id="wake-targets">What to photograph</span></SectionTitle>
          <div className="flex flex-wrap gap-2">
            {[...PRESET_TARGETS, ...extras].map((t) => (
              <Chip key={t} kind="toggle" selected={targets.includes(t)} onClick={() => toggleTarget(t)}>{t}</Chip>
            ))}
          </div>
          <div className="mt-3 flex gap-2">
            <input type="text" aria-label="Add your own" placeholder="Add your own" maxLength={60} value={custom}
              onChange={(e) => setCustom(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && canAdd) { setTargets((ts) => [...ts, customTarget]); setCustom(""); } }}
              className={INPUT} />
            <Chip disabled={!canAdd} className="shrink-0 disabled:opacity-40" onClick={() => { setTargets((ts) => [...ts, customTarget]); setCustom(""); }}>Add</Chip>
          </div>
        </section>

        <div>
          {missing ? <p className="mb-3 text-sm text-text-muted">{missing}</p>
            : !existing && <p className="mb-3 text-sm text-text-muted">Misses count from tomorrow.</p>}
          <Button variant="priority" block disabled={!valid || saving} onClick={() => void save()}>{saving ? "Saving…" : "Save"}</Button>
          {message && <p className="mt-3 text-sm text-foreground/85" role="alert">{message}</p>}
        </div>
      </div>
    </SubPage>
  );
}
