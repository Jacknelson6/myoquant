"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Loader2 } from "lucide-react";
import { useAppStore } from "@/lib/store";
import { useAuth } from "@/lib/auth";
import { useToast } from "@/components/toast";
import { Button, Segmented, Sheet, StatusDot, TONE_DOT, type Tone } from "@/components/ui";
import { cn } from "@/lib/utils";
import { dayBefore, LEVEL_WORDS, levelFor, localDay } from "@/lib/training/recovery";
import type { RecoveryLevel } from "@/lib/training/types";
import { completeOuraConnect, disconnectOura, startOuraConnect, syncRecovery } from "@/lib/wearables/client";
import type { WearableStatus } from "@/lib/wearables/types";
import { SettingsGroup, SettingsRow } from "./settings-row";

export const LEVEL_TONE: Record<RecoveryLevel, Tone> = { good: "good", normal: "neutral", low: "warn", very_low: "bad", none: "neutral" };
const STATUS_WORDS: Record<WearableStatus, string> = { connected: "Connected", needs_reconnect: "Reconnect Oura", not_sharing: "Not sharing" };
const STATUS_HINT: Record<WearableStatus, string> = {
  connected: "",
  needs_reconnect: "Oura access was removed or expired. Connect again to keep using it.",
  not_sharing: "Oura is not sharing data. Gen3 and later rings need an active Oura Membership.",
};
const RETURN_COPY: Record<string, { text: string; tone: "success" | "error" }> = {
  connected: { text: "Oura connected", tone: "success" },
  cancelled: { text: "Oura was not connected. Nothing changed.", tone: "success" },
  error: { text: "Couldn't connect Oura. Try again.", tone: "error" },
};

type Mode = "on" | "off";
const MODES: { value: Mode; label: string }[] = [{ value: "on", label: "On" }, { value: "off", label: "Off" }];

function syncedAgo(t: number | null): string {
  if (!t) return "Not synced yet";
  const mins = Math.round((Date.now() - t) / 60_000);
  if (mins < 1) return "Synced just now";
  if (mins < 60) return `Synced ${mins} min ago`;
  const hours = Math.round(mins / 60);
  return hours < 24 ? `Synced ${hours} h ago` : `Synced ${new Date(t).toLocaleDateString()}`;
}

/** Connect Oura, see its status and the last seven days, switch its influence off, or disconnect (spec #52). */
export function RecoverySection() {
  const { user } = useAuth();
  const recovery = useAppStore((s) => s.recovery);
  const adjusts = useAppStore((s) => s.profile?.recoveryAdjusts !== false);
  const updateRecoveryAdjusts = useAppStore((s) => s.updateRecoveryAdjusts);
  const { showToast } = useToast();
  const [consentOpen, setConsentOpen] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [connectError, setConnectError] = useState<string | null>(null);
  const [disconnectOpen, setDisconnectOpen] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [disconnectError, setDisconnectError] = useState<string | null>(null);

  // Back from Oura's consent page: finish the connect with this session (the code and state come back in the
  // address), say what happened once, and drop them from the address straight away.
  useEffect(() => {
    if (!user) return;
    const url = new URL(window.location.href);
    const flag = url.searchParams.get("oura"), code = url.searchParams.get("oura_code"), state = url.searchParams.get("oura_state");
    if (!flag && !code) {
      void syncRecovery();
      return;
    }
    for (const k of ["oura", "oura_code", "oura_state"]) url.searchParams.delete(k);
    window.history.replaceState(null, "", url.pathname + url.search + url.hash);
    const say = (result: string) => { const copy = RETURN_COPY[result]; if (copy) showToast(copy.text, copy.tone); };
    if (code && state) void completeOuraConnect(code, state).then(say);
    else if (flag) { say(flag); void syncRecovery(); }
  }, [user, showToast]);

  const connection = recovery?.connection ?? null;

  async function connect() {
    setConnecting(true);
    setConnectError(null);
    const res = await startOuraConnect();
    if ("url" in res) {
      window.location.assign(res.url);
      return;
    }
    setConnecting(false);
    setConnectError(res.error);
  }

  async function disconnect() {
    setDisconnecting(true);
    setDisconnectError(null);
    const res = await disconnectOura();
    setDisconnecting(false);
    if ("error" in res) {
      setDisconnectError(res.error);
      return;
    }
    setDisconnectOpen(false);
    showToast("Oura disconnected. Stored readings deleted.", "success");
  }

  const today = localDay();
  const week = Array.from({ length: 7 }, (_, i) => dayBefore(today, 6 - i));
  const byDay = new Map((recovery?.days ?? []).map((d) => [d.day, d]));

  const overlays = (
    <>
      <Sheet
        open={consentOpen}
        onClose={() => !connecting && setConsentOpen(false)}
        title="Connect Oura"
        description="Recovery data can only make your training easier, never harder."
        footer={
          <div className="grid grid-cols-2 gap-3">
            <Button variant="secondary" onClick={() => setConsentOpen(false)} disabled={connecting}>
              Cancel
            </Button>
            <Button onClick={connect} disabled={connecting}>
              {connecting ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : null}
              Continue to Oura
            </Button>
          </div>
        }
      >
        <div className="space-y-3 text-sm leading-relaxed text-text-muted">
          <p>
            <span className="text-foreground">What Myoquant reads:</span> your daily readiness score and its contributors, sleep time,
            overnight HRV, lowest resting heart rate and temperature deviation. Nothing else: no heart rate streams, workouts, location or tags.
          </p>
          <p>
            <span className="text-foreground">Why:</span> on a low day the coach keeps your weights where they were instead of adding load.
            It never adds sets, weight or reps because of recovery data.
          </p>
          <p>
            <span className="text-foreground">Where it is kept:</span> on Myoquant&apos;s servers, for at most 60 days. Your Oura sign-in
            stays with Oura; Myoquant never sees your password.
          </p>
          <p>
            Your Oura data is never sold, never shown to other people and never sent to any AI, including Claude or ChatGPT.
            Disconnect at any time to delete it.
          </p>
          <p>Gen3 and later rings need an active Oura Membership to share data.</p>
          <p>
            <Link href="/privacy" className="text-accent-text underline underline-offset-2">Privacy policy</Link>
          </p>
          {connectError && <p role="alert" className="text-danger">{connectError}</p>}
        </div>
      </Sheet>

      <Sheet
        open={disconnectOpen}
        onClose={() => !disconnecting && setDisconnectOpen(false)}
        title="Disconnect Oura?"
        footer={
          <div className="grid grid-cols-2 gap-3">
            <Button variant="secondary" onClick={() => setDisconnectOpen(false)} disabled={disconnecting}>
              Cancel
            </Button>
            <Button variant="danger" onClick={disconnect} disabled={disconnecting}>
              {disconnecting ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : null}
              Disconnect
            </Button>
          </div>
        }
      >
        <div className="space-y-3 text-sm text-text-muted">
          <p>This removes Myoquant&apos;s access to Oura and deletes every stored Oura reading.</p>
          <p>Past workouts keep the recovery level they were coached with, as part of your training log.</p>
          {disconnectError && <p role="alert" className="text-danger">{disconnectError}</p>}
        </div>
      </Sheet>
    </>
  );

  if (!user) {
    return (
      <SettingsGroup title="Recovery data">
        <SettingsRow label="Connect Oura" hint="Wearables need a Myoquant account, so your data can be read on the server." disabled />
      </SettingsGroup>
    );
  }

  if (!connection) {
    return (
      <SettingsGroup
        title="Recovery data"
        intro="Connect a wearable so the coach can hold your weights on days you slept badly or recovered poorly."
        overlays={overlays}
      >
        <SettingsRow label="Connect Oura" hint="Readiness, sleep, HRV and resting heart rate." onClick={() => setConsentOpen(true)} />
      </SettingsGroup>
    );
  }

  const healthy = connection.status === "connected";
  return (
    <SettingsGroup title="Recovery data" overlays={overlays}>
      <SettingsRow
        label="Oura"
        hint={healthy ? syncedAgo(connection.lastSyncedAt) : STATUS_HINT[connection.status]}
        onClick={healthy ? undefined : () => setConsentOpen(true)}
        value={<StatusDot tone={healthy ? "good" : "warn"}>{STATUS_WORDS[connection.status]}</StatusDot>}
      />
      {healthy && (
        <div className="px-4 py-3">
          <p className="mb-2 text-xs text-text-muted">Last 7 days</p>
          <ol className="grid grid-cols-7 gap-1" aria-label="Readiness, last 7 days">
            {week.map((day) => {
              const d = byDay.get(day);
              const level = levelFor(d);
              const label = new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { weekday: "narrow" });
              return (
                <li key={day} className="flex flex-col items-center gap-1 rounded-lg bg-white/[0.04] py-1.5"
                  aria-label={`${day}: ${d?.readinessScore ?? "no data"}, ${LEVEL_WORDS[level]}`}>
                  <span className="text-[11px] text-text-muted" aria-hidden="true">{label}</span>
                  <span className="text-sm tabular-nums" aria-hidden="true">{d?.readinessScore ?? "–"}</span>
                  <span className={cn("h-1.5 w-1.5 rounded-full", d ? TONE_DOT[LEVEL_TONE[level]] : "bg-white/15")} aria-hidden="true" />
                </li>
              );
            })}
          </ol>
        </div>
      )}
      <SettingsRow
        label="Let recovery data adjust my training"
        hint={adjusts ? "On a low day, weights hold instead of going up." : "Readings show on the Check-in but change nothing."}
      >
        <Segmented
          id="recovery-adjusts"
          label="Let recovery data adjust my training"
          value={adjusts ? "on" : "off"}
          onChange={(mode: Mode) => updateRecoveryAdjusts(mode === "on")}
          options={MODES}
          className="w-28"
        />
      </SettingsRow>
      <SettingsRow label="Disconnect Oura" tone="danger" onClick={() => setDisconnectOpen(true)} />
    </SettingsGroup>
  );
}
