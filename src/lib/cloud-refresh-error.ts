const messages = {
  connection: "Could not load the latest cloud data. Check your connection and try again.",
  timeout: "The cloud refresh timed out. Check your connection and try again.",
  changed: "Your agent made another change during refresh. Try again to load the latest version.",
  auth: "Your sign-in could not be verified. Reopen Myoquant and try again.",
  account: "The signed-in account changed during refresh. Reopen Myoquant and try again.",
  snapshot: "The cloud response could not be opened. Reopen Myoquant and try again.",
  local: "Could not read this device's saved workout data. Save a local backup and refresh.",
  storage: "Could not apply the cloud data on this device. Reopen Myoquant and try again.",
} as const;

export class CloudRefreshError extends Error {
  readonly reference: string;
  constructor(readonly reason: keyof typeof messages, cause?: unknown) {
    super(messages[reason], { cause });
    this.name = "CloudRefreshError";
    // A support reference contains no response bodies, workout data, or tokens.
    const wrapped = cause && typeof cause === "object" ? cause as Record<string, unknown> : null;
    const prefix = typeof wrapped?.message === "string" ? wrapped.message.split(":", 1)[0] : "";
    const kind = cause instanceof TypeError || prefix === "TypeError" ? "type"
      : cause instanceof SyntaxError || prefix === "SyntaxError" ? "json"
      : cause instanceof RangeError ? "range"
      : (cause instanceof DOMException && cause.name === "AbortError") || prefix === "AbortError" ? "aborted"
      : cause ? "error" : "check";
    const status = typeof wrapped?.status === "number" && Number.isInteger(wrapped.status) && wrapped.status >= 0 && wrapped.status <= 599 ? `-${wrapped.status}` : "";
    const code = typeof wrapped?.code === "string" && /^(PGRST\d{3}|[0-9A-Z]{5})$/.test(wrapped.code) ? `-${wrapped.code}` : "";
    this.reference = `refresh-3-${reason}-${kind}${status}${code}`;
  }
}
