// An epoch advances only when an agent commits. A device sends the epoch of the
// cloud data it actually hydrated, never an epoch fetched just before an upload.
let owner: string | null = null;
let epoch = 0;
export function setCloudOwner(userId: string | null, persistedEpoch = 0) {
  owner = userId;
  epoch = persistedEpoch;
  if (!Number.isSafeInteger(epoch) || epoch < 0) epoch = 0;
}
export function getCloudEpoch() { return epoch; }
export function getCloudOwner() { return owner; }
export function setCloudEpoch(userId: string, value: number) {
  if (owner !== userId) return;
  epoch = value;
}
export function notifyCloudConflict() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event("myoquant:sync-conflict"));
}
export async function versionedCloudFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
  const url = new URL(input instanceof Request ? input.url : String(input));
  const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
  // Auth and storage endpoints have their own CORS header policies. Only
  // PostgREST writes need this database concurrency header.
  if (url.pathname.startsWith("/rest/v1/") && ["POST", "PATCH", "PUT", "DELETE"].includes(method) && !headers.has("x-myoquant-epoch")) headers.set("x-myoquant-epoch", String(epoch));
  const response = await fetch(input, { ...init, headers });
  if (!response.ok && response.headers.get("content-type")?.includes("json")) {
    const error = await response.clone().json().catch(() => null);
    if (error?.message === "agent_sync_conflict") notifyCloudConflict();
  }
  return response;
}
