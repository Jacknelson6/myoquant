"use client";

import { useEffect, useReducer, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { useAppStore } from "@/lib/store";
import { useAuth } from "@/lib/auth";
import { useToast } from "@/components/toast";
import { Button, Segmented, Sheet, StatusDot, TONE_DOT, type Tone } from "@/components/ui";
import { cn } from "@/lib/utils";
import { dayBefore, hrvBaseline, LEVEL_WORDS, levelFor, localDay } from "@/lib/training/recovery";
import type { RecoveryLevel } from "@/lib/training/types";
import { completeOuraConnect, disconnectOura, startOuraConnect, syncRecovery } from "@/lib/wearables/client";
import { CONNECT_IDLE, connectReducer, readConnectReturn, RETURN_PARAMS } from "@/lib/wearables/connect-flow";
import { OuraWordmark } from "@/components/brand/oura-wordmark";
import type { WearableStatus } from "@/lib/wearables/types";
import { SettingsGroup, SettingsRow } from "./settings-row";

export const LEVEL_TONE: Record<RecoveryLevel, Tone> = { good: "good", normal: "neutral", low: "warn", very_low: "bad", none: "neutral" };
const STATUS_HINT: Record<WearableStatus, string> = {
  connected: "",
  needs_reconnect: "Tap to reconnect",
  not_sharing: "Needs an Oura Membership",
};
const CONNECTED_TOAST = "Oura connected";
const ERROR_TOAST = "Couldn't connect Oura. Try again.";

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
  const router = useRouter();
  const [needAccount, setNeedAccount] = useState(false);
  const recovery = useAppStore((s) => s.recovery);
  const adjusts = useAppStore((s) => s.profile?.recoveryAdjusts !== false);
  const updateRecoveryAdjusts = useAppStore((s) => s.updateRecoveryAdjusts);
  const { showToast } = useToast();
  const [flow, dispatch] = useReducer(connectReducer, CONNECT_IDLE);
  // Bumped on every open and close, so a start that resolves after the lifter closed the sheet goes nowhere.
  const attempt = useRef(0);
  const [disconnectOpen, setDisconnectOpen] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [disconnectError, setDisconnectError] = useState<string | null>(null);

  // Back from Oura's consent page: finish the connect with this session (the code and state come back in the
  // address), say what happened once, and drop them from the address straight away.
  // A cancel says nothing (nothing changed); only a finished connect or an Oura error gets a toast.
  useEffect(() => {
    if (!user) return;
    const url = new URL(window.location.href);
    const ret = readConnectReturn(url.searchParams);
    if (ret.kind === "none") {
      void syncRecovery();
      return;
    }
    for (const k of RETURN_PARAMS) url.searchParams.delete(k);
    window.history.replaceState(null, "", url.pathname + url.search + url.hash);
    if (ret.kind === "complete") {
      void completeOuraConnect(ret.code, ret.state).then((r) => showToast(r === "connected" ? CONNECTED_TOAST : ERROR_TOAST, r === "connected" ? "success" : "error"));
      return;
    }
    if (ret.kind === "error") showToast(ERROR_TOAST, "error");
    void syncRecovery();
  }, [user, showToast]);

  // Back from Oura's page with the browser's Back button: the page comes back from the back-forward cache with the
  // sheet still open and busy. Reset it so the lifter is never locked in. Also covers the page simply being shown
  // again when the navigation to Oura never happened.
  useEffect(() => {
    const back = () => { attempt.current += 1; dispatch({ type: "returned" }); };
    const onPageShow = (e: PageTransitionEvent) => { if (e.persisted) back(); };
    const onVisible = () => { if (document.visibilityState === "visible") back(); };
    window.addEventListener("pageshow", onPageShow);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("pageshow", onPageShow);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  const connection = recovery?.connection ?? null;

  const openConsent = () => { attempt.current += 1; dispatch({ type: "open" }); };
  const closeConsent = () => { attempt.current += 1; dispatch({ type: "close" }); };

  async function connect() {
    if (flow.busy) return;
    const mine = ++attempt.current;
    dispatch({ type: "start" });
    const res = await startOuraConnect();
    if (mine !== attempt.current) return; // closed or reset while waiting
    if ("url" in res) {
      window.location.assign(res.url);
      return;
    }
    dispatch({ type: "failed", error: res.error });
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
        open={flow.open}
        onClose={closeConsent}
        title="Connect Oura"
        footer={
          <div className="grid grid-cols-2 gap-3">
            <Button variant="secondary" onClick={closeConsent}>
              Cancel
            </Button>
            <Button onClick={connect} disabled={flow.busy}>
              {flow.busy ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : null}
              Continue
            </Button>
          </div>
        }
      >
        <div className="space-y-4 text-sm text-text-muted">
          <div className="flex justify-center py-4">
            <OuraWordmark width={72} />
          </div>
          <ul className="space-y-2">
            <li>Readiness, sleep, HRV, heart rate</li>
            <li>Only ever eases your training</li>
            <li>Never sold or sent to AI</li>
          </ul>
          <Link href="/privacy" className="inline-block text-xs text-text-light underline underline-offset-2">Privacy</Link>
          {flow.error && <p role="alert" className="text-danger">{flow.error}</p>}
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
          <p>Deletes your Oura data from Myoquant.</p>
          {disconnectError && <p role="alert" className="text-danger">{disconnectError}</p>}
        </div>
      </Sheet>
    </>
  );

  // Applies to Oura and to the Rest day check-in's sleep and energy (spec #81), so it shows without Oura too.
  const adjustRow = (
    <SettingsRow label="Adjust my training">
      <Segmented
        id="recovery-adjusts"
        label="Adjust my training"
        value={adjusts ? "on" : "off"}
        onChange={(mode: Mode) => updateRecoveryAdjusts(mode === "on")}
        options={MODES}
        size="sm" className="w-[104px]"
      />
    </SettingsRow>
  );

  if (!user) {
    return (
      <SettingsGroup
        title="Recovery data"
        overlays={
          <Sheet
            open={needAccount}
            onClose={() => setNeedAccount(false)}
            title="Oura needs an account"
            footer={
              <Button block onClick={() => router.push("/auth?account=1")}>Create account</Button>
            }
          >
            <p className="text-sm text-text-muted">Your ring syncs to your account, not this phone.</p>
          </Sheet>
        }
      >
        <SettingsRow
          label="Connect Oura"
          onClick={() => setNeedAccount(true)}
          value={<OuraWordmark className="ml-4 mr-2.5 block" />}
        />
        {adjustRow}
      </SettingsGroup>
    );
  }

  if (!connection) {
    return (
      <SettingsGroup title="Recovery data" overlays={overlays}>
        <SettingsRow
          label="Connect Oura"
          onClick={openConsent}
          value={<OuraWordmark className="ml-4 mr-2.5 block" />}
        />
        {adjustRow}
      </SettingsGroup>
    );
  }

  const healthy = connection.status === "connected";
  return (
    <SettingsGroup title="Recovery data" icon="recovery" overlays={overlays}>
      <SettingsRow
        label="Data from Oura"
        hint={<StatusDot tone={healthy ? "good" : "warn"}>{healthy ? syncedAgo(connection.lastSyncedAt) : STATUS_HINT[connection.status]}</StatusDot>}
        onClick={healthy ? undefined : openConsent}
        value={<OuraWordmark className="ml-4 mr-2.5 block" />}
      />
      {healthy && (
        <div className="px-4 py-3">
          <p className="mb-2 text-xs text-text-muted">Last 7 days</p>
          <ol className="grid grid-cols-7 gap-1" aria-label="Readiness, last 7 days">
            {week.map((day) => {
              const d = byDay.get(day);
              const level = levelFor(d, hrvBaseline(recovery?.days ?? [], day));
              const label = new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { weekday: "narrow" });
              return (
                <li key={day} className="flex flex-col items-center gap-1 rounded-[16px] bg-white/[0.04] py-1.5"
                  aria-label={`${day}: ${d?.readinessScore ?? "no data"}, ${LEVEL_WORDS[level]}`}>
                  <span className="text-2xs text-text-muted" aria-hidden="true">{label}</span>
                  <span className="text-sm tabular-nums" aria-hidden="true">{d?.readinessScore ?? "–"}</span>
                  <span className={cn("h-1.5 w-1.5 rounded-full", d ? TONE_DOT[LEVEL_TONE[level]] : "bg-white/15")} aria-hidden="true" />
                </li>
              );
            })}
          </ol>
        </div>
      )}
      {adjustRow}
      <SettingsRow label="Disconnect Oura" tone="danger" onClick={() => setDisconnectOpen(true)} />
    </SettingsGroup>
  );
}
