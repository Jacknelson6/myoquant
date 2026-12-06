// The Oura connect sheet's state, kept pure so every way out of the flow is tested. Every exit returns to Settings
// with the sheet closed and the row as it was: closing the sheet, cancelling, a failed start, coming back from
// Oura's page with the browser's Back button (the page is restored with the sheet still open), and Oura sending
// the lifter back without a code.

export interface ConnectState {
  open: boolean;
  /** Waiting for the server to return Oura's address, or leaving for it. */
  busy: boolean;
  error: string | null;
}

export type ConnectEvent =
  | { type: "open" }
  | { type: "close" }
  | { type: "start" }
  | { type: "failed"; error: string }
  /** Back on this page without the connect finishing (restored from the back-forward cache, or shown again). */
  | { type: "returned" };

export const CONNECT_IDLE: ConnectState = { open: false, busy: false, error: null };

export function connectReducer(state: ConnectState, event: ConnectEvent): ConnectState {
  switch (event.type) {
    case "open":
      return { open: true, busy: false, error: null };
    case "close":
      // Always closable, even mid-start: the lifter is never locked in.
      return CONNECT_IDLE;
    case "start":
      return state.open && !state.busy ? { ...state, busy: true, error: null } : state;
    case "failed":
      return state.busy ? { ...state, busy: false, error: event.error } : state;
    case "returned":
      return state.busy ? CONNECT_IDLE : state;
  }
}

/** What Oura's return to Settings asks for. Only an error, or a finished connect, is worth a toast. */
export type ConnectReturn =
  | { kind: "none" }
  | { kind: "complete"; code: string; state: string }
  | { kind: "cancelled" }
  | { kind: "error" };

export const RETURN_PARAMS = ["oura", "oura_code", "oura_state"] as const;

export function readConnectReturn(params: URLSearchParams): ConnectReturn {
  const flag = params.get("oura"), code = params.get("oura_code"), state = params.get("oura_state");
  if (code && state) return { kind: "complete", code, state };
  if (flag === "error") return { kind: "error" };
  // Cancelled on Oura's page, a code without its state, or any other flag: nothing changed, so say nothing.
  if (flag !== null || code !== null || state !== null) return { kind: "cancelled" };
  return { kind: "none" };
}
