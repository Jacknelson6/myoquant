"use client";

import { useEffect, useState } from "react";

/**
 * The current time, refreshed when the app returns to the foreground (so the greeting,
 * date and current week stay right after midnight or a new week) and every `intervalMs`
 * (a minute by default) while open.
 */
export function useNow(intervalMs = 60_000): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const refresh = () => setNow(new Date());
    const onVisible = () => { if (document.visibilityState === "visible") refresh(); };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("pageshow", refresh);
    window.addEventListener("focus", refresh);
    const id = window.setInterval(refresh, intervalMs);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("pageshow", refresh);
      window.removeEventListener("focus", refresh);
      window.clearInterval(id);
    };
  }, [intervalMs]);
  return now;
}
