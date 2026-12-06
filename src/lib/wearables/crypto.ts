// AES-GCM encryption for wearable tokens at rest. The key is a 32-byte secret (base64) held only by the edge
// function (WEARABLE_TOKEN_KEY), so a database dump alone does not expose any provider token.
const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const unb64 = (s: string) => Uint8Array.from(atob(s), c => c.charCodeAt(0));

export async function importTokenKey(base64Key: string): Promise<CryptoKey> {
  const raw = unb64(base64Key.trim());
  if (raw.length !== 32) throw new Error("WEARABLE_TOKEN_KEY must be 32 bytes, base64 encoded.");
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
}

/** "v1.<iv>.<ciphertext>", base64. A fresh 12-byte IV per value. */
export async function encryptToken(key: CryptoKey, plain: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(plain)));
  return `v1.${b64(iv)}.${b64(ct)}`;
}

export async function decryptToken(key: CryptoKey, sealed: string): Promise<string> {
  const [v, iv, ct] = sealed.split(".");
  if (v !== "v1" || !iv || !ct) throw new Error("Unknown token format.");
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(iv) }, key, unb64(ct)));
}
