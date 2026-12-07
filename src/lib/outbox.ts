import { idbStorage, requestPersistentStorage } from "./idb-storage";
import { supabase } from "./supabase";
import { getCloudEpoch, getCloudOwner } from "./cloud-version";
import { describeSyncError, isConflictError, setSyncStatus, useSyncStatus, type SyncState } from "./sync-status";

/**
 * Durable queue of cloud writes. Every store write is saved here first (in
 * IndexedDB), then tried right away. A write leaves the queue only when the
 * server accepts it, so a workout finished offline or on a flaky gym connection
 * is never silently dropped. Writes replay in order (a plan row lands before
 * the history that references it) and are idempotent upserts on primary keys,
 * so a replay after a lost response cannot duplicate anything.
 */

const STORAGE_KEY = "myoquant-outbox";
const SEND_TIMEOUT_MS = 15000;
const BACKOFF_BASE_MS = 2000;
const BACKOFF_MAX_MS = 5 * 60 * 1000;
const CONFLICT_RECHECK_MS = 30000;

export type OutboxKind =
  | "mesocycle.upsert"
  | "mesocycle.delete"
  | "history.upsert"
  | "profile.upsert"
  | "preferences.upsert"
  | "activeWorkout.upsert"
  | "weeklyReview.decisions"
  | "planShare.upsert"
  | "restCheckin.upsert";

const TARGETS: Record<OutboxKind, { table: string; onConflict: string }> = {
  "mesocycle.upsert": { table: "mesocycles", onConflict: "id" },
  "mesocycle.delete": { table: "mesocycles", onConflict: "id" },
  "history.upsert": { table: "workout_history", onConflict: "id" },
  "profile.upsert": { table: "profiles", onConflict: "id" },
  "preferences.upsert": { table: "user_preferences", onConflict: "user_id" },
  "activeWorkout.upsert": { table: "user_preferences", onConflict: "user_id" },
  // An update, not an upsert: the review row already exists (the edge function made it) and only `decisions` is writable.
  "weeklyReview.decisions": { table: "weekly_reviews", onConflict: "id" },
  // A frozen, read-only copy of a plan behind a public /p?s=<slug> link (migration 20261208000000_plan_shares).
  "planShare.upsert": { table: "plan_shares", onConflict: "slug" },
  // One Rest day check-in per lifter per day (migration 20261218000000_rest_checkins); key is the day.
  "restCheckin.upsert": { table: "rest_checkins", onConflict: "user_id,day" },
};

export interface OutboxOp {
  id: string;
  kind: OutboxKind;
  /** Account that made the write. Only that account's session may send it. */
  userId: string;
  /** Primary key of the target row; ops with the same key collapse. */
  key: string;
  payload: Record<string, unknown>;
  attempts: number;
  lastError: string | null;
  nextAttemptAt: number;
  createdAt: number;
  /** The server refused it for a reason other than load or the network. Kept, retried slowly, never blocks the rest. */
  rejected?: boolean;
}

export type OutboxInput = Pick<OutboxOp, "kind" | "key" | "payload">;

/**
 * Lets the store supply the latest row at send time for ops where the newest
 * local value always wins (a mesocycle, the in-progress workout). After a
 * conflict refresh merges cloud and local data, the replay sends the merged
 * row instead of a stale snapshot. Returning undefined sends the queued payload.
 */
type RowResolver = (op: OutboxOp) => Record<string, unknown> | undefined;
let resolveRow: RowResolver | null = null;
export function setOutboxRowResolver(fn: RowResolver | null) { resolveRow = fn; }

// ── User id from the local session ──────────────────────────────

/**
 * The signed-in user id without a network round trip. getSession() reads the
 * stored session; RLS still checks ownership on the server. When an expired
 * token cannot refresh offline, the session reads as empty while the app still
 * holds a signed-in owner, so that owner is used and the write waits in the
 * queue until the token refreshes.
 */
export async function getUserId(): Promise<string | undefined> {
  const expectedOwner = getCloudOwner();
  let sessionUserId: string | undefined;
  try {
    const { data } = await supabase.auth.getSession();
    sessionUserId = data.session?.user.id;
  } catch (err) {
    console.error("Reading the local session failed:", err);
  }
  if (expectedOwner !== getCloudOwner()) return undefined;
  if (!expectedOwner) return sessionUserId;
  return !sessionUserId || sessionUserId === expectedOwner ? expectedOwner : undefined;
}

// ── Queue storage ───────────────────────────────────────────────

let queue: OutboxOp[] | null = null;
let inFlightId: string | null = null;
let lock: Promise<unknown> = Promise.resolve();

function withLock<T>(fn: () => Promise<T>): Promise<T> {
  const run = lock.then(fn);
  lock = run.catch(() => {});
  return run;
}

async function load(): Promise<OutboxOp[]> {
  if (queue) return queue;
  let parsed: unknown = null;
  try {
    const raw = await idbStorage.getItem(STORAGE_KEY);
    parsed = typeof raw === "string" ? JSON.parse(raw) : null;
  } catch (err) {
    console.error("Reading the sync queue failed:", err);
  }
  queue ??= Array.isArray(parsed) ? (parsed as OutboxOp[]) : [];
  return queue;
}

async function save() {
  await idbStorage.setItem(STORAGE_KEY, JSON.stringify(queue ?? []));
}

let opCounter = 0;
const newOpId = () => `${Date.now().toString(36)}-${(opCounter++).toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const rowKey = (kind: OutboxKind, key: string) => `${TARGETS[kind].table}:${key}`;

// ── Rows the server already holds ───────────────────────────────

/**
 * The fields of each row the server last accepted from this device, under the cloud epoch it was sent with.
 * A write whose fields all match is not queued again: the server already has them. Only this device's own sends
 * fill it. Any cloud read empties it (forgetAcceptedRows), because another device or an agent may have written
 * since, and app writes from another device never move the epoch. A new epoch also makes every record stale.
 */
const accepted = new Map<string, { epoch: number; fields: Map<string, string> }>();
const acceptedKey = (userId: string, kind: OutboxKind, key: string) => `${userId}|${rowKey(kind, key)}`;

function alreadyAccepted(userId: string, input: OutboxInput): boolean {
  if (input.kind === "mesocycle.delete") return false;
  const record = accepted.get(acceptedKey(userId, input.kind, input.key));
  if (!record || record.epoch !== getCloudEpoch()) return false;
  return Object.entries(input.payload).every(([field, value]) => record.fields.get(field) === JSON.stringify(value));
}

function rememberAccepted(op: OutboxOp, body: Record<string, unknown> | null) {
  const k = acceptedKey(op.userId, op.kind, op.key);
  if (!body) { accepted.delete(k); return; }
  const epoch = getCloudEpoch();
  const current = accepted.get(k);
  const fields = current && current.epoch === epoch ? current.fields : new Map<string, string>();
  for (const [field, value] of Object.entries(body)) fields.set(field, JSON.stringify(value));
  accepted.set(k, { epoch, fields });
}

/**
 * The cloud was just read: another device may have changed any row since this device's last send, so no row is
 * known to hold this device's content any more. The next write of each row goes out.
 */
export function forgetAcceptedRows(userId: string) {
  for (const k of accepted.keys()) if (k.startsWith(`${userId}|`)) accepted.delete(k);
}

async function enqueue(userId: string, inputs: OutboxInput[]) {
  await withLock(async () => {
    const ops = await load();
    const now = Date.now();
    for (const input of inputs) {
      const queuedForRow = ops.some((o) => o.userId === userId && rowKey(o.kind, o.key) === rowKey(input.kind, input.key));
      if (input.kind === "mesocycle.delete") accepted.delete(acceptedKey(userId, input.kind, input.key));
      // Nothing changed since the server took this row, and no other write to it is waiting: skip it.
      else if (!queuedForRow && alreadyAccepted(userId, input)) continue;
      // Collapse into the latest queued write for the same row when it is the
      // same kind of upsert and not already on the wire. A delete never
      // collapses, and nothing collapses across a delete.
      const target = rowKey(input.kind, input.key);
      const last = [...ops].reverse().find((o) => o.userId === userId && rowKey(o.kind, o.key) === target);
      if (last && last.kind === input.kind && input.kind !== "mesocycle.delete" && last.id !== inFlightId) {
        last.payload = { ...last.payload, ...input.payload };
        continue;
      }
      ops.push({ id: newOpId(), kind: input.kind, userId, key: input.key, payload: input.payload,
        attempts: 0, lastError: null, nextAttemptAt: now, createdAt: now });
    }
    await save();
  });
  publish();
}

let writeChain: Promise<void> = Promise.resolve();
type Build = (userId: string) => OutboxInput[];
let batch: Build[] | null = null;

/**
 * Queue writes for the signed-in user and try them right away. `build` runs
 * once the user id is known. Calls are kept in order. Writes made together
 * (one tap often touches several rows) join one batch: one user id read, one
 * IndexedDB save and one flush, all after the tap's own work has finished.
 */
export function queueWrites(build: Build): Promise<void> {
  if (batch) { batch.push(build); return writeChain; }
  const builds: Build[] = batch = [build];
  const run = writeChain.then(async () => {
    batch = null; // later calls start the next batch
    const userId = await getUserId();
    if (!userId) return;
    const inputs = builds.flatMap((b) => b(userId));
    if (inputs.length === 0) return;
    await enqueue(userId, inputs);
    void flushOutbox();
  });
  writeChain = run.catch((err) => { console.error("Queueing a cloud write failed:", err); });
  return writeChain;
}

// ── Sending ─────────────────────────────────────────────────────

type Outcome = "ok" | "conflict" | "offline" | "retry" | "rejected";

function classify(error: unknown, status: number): Outcome {
  if (!error) return "ok";
  if (isConflictError(error)) return "conflict";
  if (status === 0) return "offline";
  if (status === 401 || status === 408 || status === 425 || status === 429 || status >= 500) return "retry";
  return "rejected";
}

async function send(op: OutboxOp): Promise<{ error: unknown; status: number; body: Record<string, unknown> | null }> {
  // Read the epoch now, not when the op was queued: after a refresh the replay
  // must carry the epoch of the data this device now holds.
  const epoch = String(getCloudEpoch());
  const { table, onConflict } = TARGETS[op.kind];
  const body = op.kind === "mesocycle.delete" ? null
    : op.kind === "weeklyReview.decisions" ? { decisions: op.payload.decisions }
    : { ...op.payload, ...(resolveRow?.(op) ?? {}) };
  const request = op.kind === "mesocycle.delete"
    ? supabase.from(table).delete().eq("id", op.key).eq("user_id", op.userId).setHeader("x-myoquant-epoch", epoch)
    : op.kind === "weeklyReview.decisions"
    ? supabase.from(table).update({ decisions: op.payload.decisions }).eq("id", op.key).eq("user_id", op.userId).setHeader("x-myoquant-epoch", epoch)
    : supabase.from(table).upsert(body!, { onConflict }).setHeader("x-myoquant-epoch", epoch);
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      Promise.resolve(request).then(({ error, status }) => ({ error: error as unknown, status, body })),
      new Promise<{ error: unknown; status: number; body: null }>((resolve) => {
        timer = setTimeout(() => resolve({ error: { message: "Request timed out" }, status: 0, body: null }), SEND_TIMEOUT_MS);
      }),
    ]);
  } catch (err) {
    return { error: err, status: 0, body: null };
  } finally {
    clearTimeout(timer);
  }
}

function backoff(attempts: number) {
  const base = Math.min(BACKOFF_MAX_MS, BACKOFF_BASE_MS * 2 ** Math.max(0, attempts - 1));
  return Math.round(base * (0.8 + Math.random() * 0.4));
}

const isOffline = () => typeof navigator !== "undefined" && navigator.onLine === false;

let conflictEpoch: number | null = null;
let lastFailure: { state: SyncState; error: string } | null = null;

function publish() {
  const owner = getCloudOwner();
  const mine = (queue ?? []).filter((o) => owner && o.userId === owner);
  const current = useSyncStatus.getState();
  if (mine.length === 0) {
    const wasSynced = current.state === "synced" && current.pending === 0;
    setSyncStatus({ pending: 0, state: "synced", lastError: null, lastSyncedAt: wasSynced ? current.lastSyncedAt : Date.now() });
    return;
  }
  let state: SyncState = "pending";
  if (conflictEpoch !== null) state = "conflict";
  else if (isOffline()) state = "offline";
  else if (lastFailure) state = lastFailure.state;
  setSyncStatus({ pending: mine.length, state, lastError: lastFailure?.error ?? current.lastError });
}

async function drain(force: boolean) {
  await withLock(load);
  // The signed-in owner, or the session user while the app is still adopting it.
  const owner = getCloudOwner() ?? await getUserId();
  if (!owner) { publish(); return; }
  if (conflictEpoch !== null) {
    // Retrying before a refresh would only conflict again.
    if (getCloudEpoch() === conflictEpoch) { publish(); scheduleRetry(); return; }
    conflictEpoch = null;
  }
  if (isOffline()) { publish(); scheduleRetry(); return; }

  const ids = (queue ?? []).filter((o) => o.userId === owner).map((o) => o.id);
  for (const id of ids) {
    const current = getCloudOwner();
    if (current && current !== owner) break;
    const op = queue?.find((o) => o.id === id);
    if (!op) continue;
    if (!force && op.nextAttemptAt > Date.now()) {
      if (op.rejected) continue;
      break;
    }
    inFlightId = op.id;
    const { error, status, body } = await send(op);
    inFlightId = null;
    const outcome = classify(error, status);
    await withLock(async () => {
      if (!queue) return;
      if (outcome === "ok") {
        queue = queue.filter((o) => o.id !== op.id);
        rememberAccepted(op, body);
      } else {
        op.attempts += 1;
        op.lastError = describeSyncError(error);
        op.nextAttemptAt = Date.now() + backoff(op.attempts);
        op.rejected = outcome === "rejected";
      }
      await save();
    });
    if (outcome === "ok") continue;
    console.error(`Cloud sync ${op.kind} failed (attempt ${op.attempts}):`, error);
    if (outcome === "conflict") {
      conflictEpoch = getCloudEpoch();
      lastFailure = { state: "conflict", error: op.lastError ?? "agent_sync_conflict" };
      break;
    }
    lastFailure = { state: outcome === "offline" ? "offline" : "error", error: op.lastError ?? "" };
    // Keep order: a later write may depend on this one (history on its plan).
    if (outcome !== "rejected") break;
  }
  const remaining = (queue ?? []).filter((o) => o.userId === owner);
  if (remaining.length === 0) lastFailure = null;
  publish();
  scheduleRetry();
}

let flushing: Promise<void> | null = null;
let rerun = false;
let rerunForce = false;

/**
 * Send queued writes in order. `force` ignores backoff (the browser came back
 * online, the app became visible, or a hydrate is about to read the cloud).
 * Concurrent calls share one run.
 */
export function flushOutbox(options: { force?: boolean } = {}): Promise<void> {
  if (flushing) {
    rerun = true;
    rerunForce ||= !!options.force;
    return flushing;
  }
  flushing = (async () => {
    let force = !!options.force;
    try {
      do {
        rerun = false;
        await drain(force);
        force = rerunForce;
        rerunForce = false;
      } while (rerun);
    } catch (err) {
      console.error("Flushing the sync queue failed:", err);
    } finally {
      flushing = null;
    }
  })();
  return flushing;
}

/** Flush, but give up waiting after `ms` so a stalled network cannot hold up the caller. */
export async function flushOutboxWithin(ms: number) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([
    flushOutbox({ force: true }),
    new Promise<void>((resolve) => { timer = setTimeout(resolve, ms); }),
  ]);
  clearTimeout(timer);
}

// ── Flush loop (browser only) ───────────────────────────────────

let loopStarted = false;
let retryTimer: ReturnType<typeof setTimeout> | null = null;

function scheduleRetry() {
  if (retryTimer) clearTimeout(retryTimer);
  retryTimer = null;
  if (!loopStarted) return;
  const owner = getCloudOwner();
  const mine = (queue ?? []).filter((o) => owner && o.userId === owner);
  if (mine.length === 0) return;
  const delay = conflictEpoch !== null
    ? CONFLICT_RECHECK_MS
    : Math.max(1000, Math.min(...mine.map((o) => o.nextAttemptAt)) - Date.now());
  retryTimer = setTimeout(() => { retryTimer = null; void flushOutbox(); }, delay);
}

/** Flush on boot, when the browser comes back online, and when the app becomes visible. */
export function startOutboxLoop(): () => void {
  if (typeof window === "undefined") return () => {};
  loopStarted = true;
  const onOnline = () => { void flushOutbox({ force: true }); };
  const onOffline = () => { publish(); };
  const onVisible = () => { if (document.visibilityState === "visible") void flushOutbox({ force: true }); };
  window.addEventListener("online", onOnline);
  window.addEventListener("offline", onOffline);
  document.addEventListener("visibilitychange", onVisible);
  void requestPersistentStorage();
  void flushOutbox({ force: true });
  return () => {
    loopStarted = false;
    if (retryTimer) clearTimeout(retryTimer);
    retryTimer = null;
    window.removeEventListener("online", onOnline);
    window.removeEventListener("offline", onOffline);
    document.removeEventListener("visibilitychange", onVisible);
  };
}

// ── Inspection and test helpers ─────────────────────────────────

/**
 * Remove queued writes from this device: one user's (on sign-out) or all.
 * Sign-out already wipes the local cache, so nothing of the previous user's
 * training data should linger in IndexedDB for the next person on the device.
 */
export async function discardOutbox(userId?: string) {
  await withLock(async () => {
    const ops = await load();
    queue = userId ? ops.filter((o) => o.userId !== userId) : [];
    await save();
  });
  if (userId) forgetAcceptedRows(userId);
  else accepted.clear();
  if (retryTimer) clearTimeout(retryTimer);
  retryTimer = null;
  conflictEpoch = null;
  lastFailure = null;
  setSyncStatus({ state: "synced", pending: 0, lastError: null, lastSyncedAt: null });
}

export async function readOutbox(): Promise<OutboxOp[]> {
  await withLock(load);
  return structuredClone(queue ?? []);
}

/** Resolves once queued writes and any flush they started have finished. */
export async function settleOutbox() {
  for (;;) {
    const chain = writeChain, run = flushing, held = lock;
    await chain;
    await run;
    await held;
    if (chain === writeChain && flushing === null && held === lock) return;
  }
}

export async function resetOutboxForTests() {
  await settleOutbox();
  if (retryTimer) clearTimeout(retryTimer);
  retryTimer = null;
  queue = [];
  accepted.clear();
  conflictEpoch = null;
  lastFailure = null;
  await withLock(save);
  setSyncStatus({ state: "synced", pending: 0, lastError: null, lastSyncedAt: null });
}
