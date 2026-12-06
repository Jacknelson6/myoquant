// App side of the wearables edge function (spec #52). Every call is online and immediate: wearable data is written
// by the server and only read here (ADR 0004), so nothing goes through the outbox.
import { supabase } from "../supabase";
import { useAppStore } from "../store";
import { localDay } from "../training/recovery";
import type { RecoveryCache } from "./types";

const endpoint = () => `${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/myoquant-wearables`;

async function call<T>(body: Record<string, unknown>, timeoutMs = 15_000): Promise<T> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error("signed_out");
  const res = await fetch(endpoint(), {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}`, apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(typeof json.error === "string" ? json.error : `http_${res.status}`);
  return json as T;
}

/** Oura's consent page for this lifter. The app navigates there after its own consent sheet. */
export async function startOuraConnect(): Promise<{ url: string } | { error: string }> {
  try {
    const { url } = await call<{ url: string }>({ action: "start" });
    return { url };
  } catch {
    return { error: "Couldn't reach Oura. Check your connection and try again." };
  }
}

/**
 * Back from Oura: finishes the connect with this lifter's session. The server checks the state was started by
 * this same account, so a connect link from someone else can never attach this Oura account to theirs.
 */
export async function completeOuraConnect(code: string, state: string): Promise<"connected" | "error"> {
  try {
    await call({ action: "complete", code, state }, 30_000);
    await syncRecovery();
    return "connected";
  } catch {
    return "error";
  }
}

/**
 * Refreshes the cached connection and recent days. The server syncs with Oura at most every 15 minutes and
 * otherwise returns what it has. Failures keep the cache as it was.
 */
export async function syncRecovery(opts: { force?: boolean; timeoutMs?: number } = {}): Promise<boolean> {
  try {
    const res = await call<Omit<RecoveryCache, "fetchedAt">>({ action: "sync", today: localDay(), force: opts.force === true }, opts.timeoutMs);
    useAppStore.getState().setRecovery({ connection: res.connection, days: res.days ?? [], fetchedAt: Date.now() });
    return true;
  } catch {
    return false;
  }
}

/** Revokes at Oura and deletes the tokens, the connection and every stored reading. Online only. */
export async function disconnectOura(): Promise<{ ok: true } | { error: string }> {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return { error: "You're offline. Connect to disconnect Oura." };
  try {
    await call({ action: "disconnect" });
    useAppStore.getState().setRecovery(null);
    return { ok: true };
  } catch {
    return { error: "Couldn't disconnect Oura. Nothing was changed. Try again." };
  }
}
