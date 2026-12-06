/**
 * Expensive connector results (analytics, progress) keyed by the lifter's state key (#69). The key changes whenever
 * the lifter's data does (agent_authorize: revision, epoch and the in-progress workout), so a hit is never stale.
 * One cache lives per server instance (edge isolate); it is bounded and entries expire, so it never grows unchecked.
 */
export class ResultCache {
  private entries = new Map<string, { value: unknown; expires: number }>();
  constructor(private maxEntries = 200, private ttlMs = 10 * 60_000) {}

  async get<T>(key: string, compute: () => Promise<T>, now = Date.now()): Promise<T> {
    const hit = this.entries.get(key);
    if (hit && hit.expires > now) {
      this.entries.delete(key); this.entries.set(key, hit); // most recently used last
      return hit.value as T;
    }
    const value = await compute();
    this.entries.set(key, { value, expires: now + this.ttlMs });
    while (this.entries.size > this.maxEntries) this.entries.delete(this.entries.keys().next().value!);
    return value;
  }
}

export const sharedResultCache = new ResultCache();
