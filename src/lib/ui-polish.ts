/** Small pure helpers for UI polish: toast timing, day rollover, press-and-hold. */

export type ToastKind = "success" | "error" | "undo";

/** How long a toast stays up. Errors linger so they can be read. */
export function toastDuration(type: ToastKind, explicit?: number): number {
  if (explicit !== undefined) return explicit;
  if (type === "error") return 6000;
  if (type === "undo") return 10000;
  return 3000;
}

/** Toasts stack over the page title on a phone, so one shows at a time and the newest replaces the rest. */
export function showOneToast<T>(_shown: T[], next: T): T[] {
  return [next];
}

/** Local calendar day, used to notice that midnight passed while the app was backgrounded. */
export function localDayKey(d: Date): string {
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

interface HoldOptions {
  delayMs?: number;
  intervalMs?: number;
  setTimer?: (fn: () => void, ms: number) => number;
  clearTimer?: (id: number) => void;
}

/** Steps once on press, then repeats after a delay until released. */
export function createHoldRepeater(step: () => void, opts: HoldOptions = {}) {
  const delayMs = opts.delayMs ?? 400;
  const intervalMs = opts.intervalMs ?? 110;
  const setT = opts.setTimer ?? ((fn, ms) => window.setTimeout(fn, ms));
  const clearT = opts.clearTimer ?? ((id) => window.clearTimeout(id));
  let timer: number | null = null;

  const stop = () => {
    if (timer !== null) clearT(timer);
    timer = null;
  };
  const tick = () => {
    step();
    timer = setT(tick, intervalMs);
  };
  const start = () => {
    stop();
    step();
    timer = setT(tick, delayMs);
  };
  return { start, stop };
}
