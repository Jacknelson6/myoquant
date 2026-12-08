import { supabase } from "../supabase";

export type WakeResult<T> = { ok: true; data: T } | { ok: false; error: string };

/** Longer than the server's 45 s model timeout, so the server's answer always arrives first. */
const CLIENT_TIMEOUT_MS = 55_000;

export async function callWake<T>(body: Record<string, unknown>): Promise<WakeResult<T>> {
  try {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return { ok: false, error: "unauthorized" };
    const res = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/myoquant-wake`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}`, apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(CLIENT_TIMEOUT_MS),
    });
    const json = await res.json().catch(() => null) as (T & { error?: string }) | null;
    if (!res.ok || !json) return { ok: false, error: json?.error ?? "try_again" };
    return { ok: true, data: json };
  } catch {
    return { ok: false, error: navigator.onLine ? "try_again" : "offline" };
  }
}
