import type { ChatResponse } from "../../../src/lib/review/generate.ts";

export const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";
export const OPENROUTER_TIMEOUT_MS = 40_000; // ends before the 45s client timeout, so a slow model fails on the server first and the user sees a clean error
export const SYSTEMONE_URL = "https://openrouter.ai/api/v1/systemone";
export const SYSTEMONE_TIMEOUT_MS = 12_000 // below the client 15s timeout so a billed late result is not discarded;

/** Carries the HTTP status. The message is the public-safe code the handler maps. */
export class OpenRouterError extends Error {
  constructor(message: string, readonly status: number) { super(message); this.name = "OpenRouterError"; }
  get isRateLimit() { return this.status === 429; }
}

/** Upstream error messages can echo request text, so only a numeric or short token-like code is ever logged. */
function safeCode(code: unknown): number | string | undefined {
  if (typeof code === "number") return code;
  return typeof code === "string" && code.length <= 64 && /^[\w.-]+$/.test(code) ? code : undefined;
}

export interface OpenRouterOptions {
  apiKey: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
  log?: (...args: unknown[]) => void;
}

export function createOpenRouterCaller(opts: OpenRouterOptions): (body: Record<string, unknown>) => Promise<ChatResponse> {
  const doFetch = opts.fetch ?? fetch, log = opts.log ?? console.error;
  return async (body) => {
    let res: Response;
    try {
      res = await doFetch(OPENROUTER_URL, {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${opts.apiKey}`, "Content-Type": "application/json",
          "HTTP-Referer": "https://myoquant.com", "X-OpenRouter-Title": "Myoquant",
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(opts.timeoutMs ?? OPENROUTER_TIMEOUT_MS),
      });
    } catch (e) {
      log("OpenRouter request failed", (e as Error).name);
      throw new OpenRouterError("review_unavailable", 0);
    }
    if (!res.ok) {
      const parsed = await res.json().catch(() => null) as { error?: { code?: unknown } } | null;
      log("OpenRouter error", res.status, safeCode(parsed?.error?.code));
      if (res.status === 402) log("OpenRouter credits exhausted");
      throw new OpenRouterError(res.status === 429 ? "review_rate_limited" : "review_unavailable", res.status);
    }
    try { return await res.json() as ChatResponse; }
    catch { log("OpenRouter returned a non-JSON body"); throw new OpenRouterError("review_unavailable", res.status); }
  };
}

/** Primary from OPENROUTER_MODEL, plus a fallback only when OPENROUTER_FALLBACK_MODEL is set. */
export function modelsFromEnv(env: Record<string, string | undefined>, defaultModel: string): string[] {
  const primary = env.OPENROUTER_MODEL?.trim() || defaultModel;
  const fallback = env.OPENROUTER_FALLBACK_MODEL?.trim();
  return fallback ? [primary, fallback] : [primary];
}

/** One TypeSafe systemone call (jev) through OpenRouter. No retries. Failures carry only the public-safe code `note_check_unavailable`. Logs hold the status and a safe error code only: upstream messages can echo the request text. */
export async function postSystemOne(body: Record<string, unknown>, opts: OpenRouterOptions): Promise<unknown> {
  const doFetch = opts.fetch ?? fetch, log = opts.log ?? console.error;
  let res: Response;
  try {
    res = await doFetch(SYSTEMONE_URL, {
      method: "POST",
      headers: { "Authorization": `Bearer ${opts.apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(opts.timeoutMs ?? SYSTEMONE_TIMEOUT_MS),
    });
  } catch (e) {
    log("systemone request failed", (e as Error).name);
    throw new OpenRouterError("note_check_unavailable", 0);
  }
  if (!res.ok) {
    const parsed = await res.json().catch(() => null) as { error?: { code?: unknown } } | null;
    log("systemone error", res.status, safeCode(parsed?.error?.code));
    throw new OpenRouterError("note_check_unavailable", res.status);
  }
  try { return await res.json(); }
  catch { log("systemone returned a non-JSON body"); throw new OpenRouterError("note_check_unavailable", res.status); }
}
