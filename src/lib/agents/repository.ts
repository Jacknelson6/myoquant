import { createClient } from "@supabase/supabase-js";
import { refusalFrom } from "./errors.ts";
import type { AgentRepository, Identity, PreparedChange, Preview, Snapshot } from "./types.ts";
import type { ReadRequest, ReadResult } from "./reads.ts";

const serviceClient = (url: string, serviceKey: string) => createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(15000) }) } });
async function call<T>(db: ReturnType<typeof serviceClient>, name: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await db.rpc(name, args);
  if (error) throw refusalFrom(error);
  return data as T;
}

/**
 * One round trip per connector request (#69): the verified (user, client) pair's grant, revocation, expiry and rate
 * checks, and the lifter's state key. Null when there is no grant.
 */
export function supabaseAuthorize(url: string, serviceKey: string) {
  const db = serviceClient(url, serviceKey);
  return async (userId: string, clientId: string): Promise<{ tokenHash: string; identity: Identity } | null> => {
    const grant = await call<(Identity & { tokenHash: string }) | null>(db, "agent_authorize", { p_user_id: userId, p_client_id: clientId });
    if (!grant) return null;
    const { tokenHash, ...identity } = grant;
    return { tokenHash, identity };
  };
}

export function supabaseRepository(url: string, serviceKey: string, tokenHash: string): AgentRepository {
  const db = serviceClient(url, serviceKey);
  const rpc = <T>(name: string, args: Record<string, unknown> = {}) => call<T>(db, name, { p_token_hash: tokenHash, ...args });
  return {
    authenticate: () => rpc<Identity>("agent_authenticate", { p_count_request: true }),
    snapshot: () => rpc<Snapshot>("agent_read_state"),
    read: (request: ReadRequest) => rpc<ReadResult>("agent_read", { p_read: request }),
    preview: (revision: number, change: PreparedChange) => rpc<Preview>("agent_prepare", { p_revision: revision, p_change: change }),
    apply: (previewId: string, idempotencyKey: string, recoveringWell?: boolean) => rpc("agent_apply", { p_preview_id: previewId, p_idempotency_key: idempotencyKey,
      ...(recoveringWell === undefined ? {} : { p_recovering_well: recoveringWell }) }),
    audit: (limit: number) => rpc("agent_read_audit", { p_limit: limit }),
    undoPreview: (auditId: string) => rpc<Preview>("agent_undo_preview", { p_audit_id: auditId }),
  };
}
