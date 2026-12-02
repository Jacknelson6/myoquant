const FALLBACK = "/dashboard";

/** Same-origin path from an untrusted `redirect` param, or "/dashboard". */
export function safeRedirectPath(raw: string | null, origin: string): string {
  if (!raw || /[\u0000-\u001F\u007F\\]/.test(raw) || !raw.startsWith("/") || raw.startsWith("//")) {
    return FALLBACK;
  }
  try {
    const u = new URL(raw, origin);
    const path = u.pathname + u.search + u.hash;
    return u.origin !== origin || path.startsWith("//") || path.startsWith("/\\") ? FALLBACK : path;
  } catch {
    return FALLBACK;
  }
}
