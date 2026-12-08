"use client";

import { useCallback, useEffect, useState } from "react";
import { callWake, type WakeResult } from "@/lib/wake/client";
import { localDateIn } from "@/lib/wake/schedule";
import { useNow } from "@/lib/use-now";
import type { WakeState } from "../../../supabase/functions/myoquant-wake/handler";

export type { WakeState };

/** Every error code the wake edge function returns, in words. Anything unknown reads as try_again. */
export const WAKE_ERRORS: Record<string, string> = {
  offline: "Needs a connection.",
  try_again: "Couldn't check that one. Try again.",
  too_early: "Not open yet.",
  too_late: "Too late for today.",
  not_scheduled: "No wake check today.",
  limit_reached: "Too many tries today.",
  not_set_up: "Set up Wake Me Up first.",
  unauthorized: "Sign in to use Wake Me Up.",
  forbidden: "Sign in to use Wake Me Up.",
  invalid_input: "Something's off in those settings.",
  nothing_owed: "Couldn't mark that paid. Refresh and try again.",
  method_not_allowed: "Couldn't check that one. Try again.",
};

export type WakeRun<T> = { ok: true; data: T } | { ok: false; code: string; message: string };

/** $5, or $5.50 when there are cents. */
export function formatCents(cents: number): string {
  return cents % 100 === 0 ? `$${cents / 100}` : `$${(cents / 100).toFixed(2)}`;
}

/** The wake state from the server, and `run` for every action (state, save_settings, check, pay). */
export function useWake() {
  const [state, setState] = useState<WakeState | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const now = useNow(30_000).getTime();

  // Applies a server answer: an action's answer carries the new state under `state`, the state action is the state itself.
  const apply = useCallback(<T extends object>(res: WakeResult<T>): WakeRun<T> => {
    if (!res.ok) {
      const message = WAKE_ERRORS[res.error] ?? WAKE_ERRORS.try_again;
      setError(message);
      return { ok: false, code: res.error, message };
    }
    setError(null);
    setState((res.data as { state?: WakeState }).state ?? (res.data as unknown as WakeState));
    return { ok: true, data: res.data };
  }, []);

  const run = useCallback(async <T extends object = WakeState>(body: Record<string, unknown>): Promise<WakeRun<T>> =>
    apply(await callWake<T>(body)), [apply]);

  const reload = useCallback(() => { void run({ action: "state" }); }, [run]);
  // Loads now, and again whenever the page comes back: a visible tab, or a return from the back-forward cache.
  useEffect(() => {
    let live = true;
    const load = () => {
      void callWake<WakeState>({ action: "state" }).then((res) => {
        if (!live) return;
        apply(res);
        setLoading(false);
      });
    };
    const onVisible = () => { if (document.visibilityState === "visible") load(); };
    const onPageShow = (e: PageTransitionEvent) => { if (e.persisted) load(); };
    load();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("pageshow", onPageShow);
    return () => {
      live = false;
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("pageshow", onPageShow);
    };
  }, [apply]);

  // Refetches once the lifter's local date has moved past the server's today, or the window has opened while the target
  // is still hidden. At most once a minute while that stays true, since the device and server clocks can briefly disagree.
  const today = state?.today;
  const timezone = state?.settings?.timezone;
  const stale = !!today && !!timezone && (localDateIn(timezone, now) !== today.date
    || (today.status === "open" && today.target === null && today.opensAt !== null && now >= today.opensAt));
  const staleMinute = stale ? Math.floor(now / 60_000) : null;
  useEffect(() => {
    if (staleMinute === null) return;
    let live = true;
    void callWake<WakeState>({ action: "state" }).then((res) => { if (live) apply(res); });
    return () => { live = false; };
  }, [staleMinute, apply]);

  return { state, loading, error, run, reload };
}
