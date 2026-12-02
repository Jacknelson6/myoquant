import { createClient } from "@supabase/supabase-js";
import { AgentError, type AgentRepository, type Identity, type PreparedChange, type Preview, type Snapshot } from "./types.ts";

const publicErrors: Record<string, string> = {
  invalid_token: "This connection is invalid, expired, or revoked. Reconnect the app from your MCP client.",
  insufficient_scope: "This connection does not allow that action. Reconnect the app and approve the required permission.",
  rate_limit_exceeded: "Too many requests. Retry after one minute.",
  revision_conflict: "Your data changed after the preview. Read the latest state and create a new preview.",
  undo_conflict: "Data changed after this action. Undo would overwrite newer work. Prepare a new targeted change instead.",
  preview_expired: "This preview expired. Create a new preview.",
  preview_not_found: "Preview not found for this connection.",
  preview_already_applied: "Preview already applied. Retry with the original idempotency key to retrieve its receipt.",
  idempotency_conflict: "This idempotency key belongs to a different preview. Use a new key.",
  ownership_conflict: "That record is unavailable in your account.",
  history_is_immutable: "Completed workout history cannot be erased or undone.",
  audit_not_found: "Change not found in your account.",
  preview_limit_reached: "Too many pending previews. Wait for unused previews to expire.",
  change_too_large: "This change is too large. Make smaller changes.",
};
export function supabaseRepository(url: string, serviceKey: string, tokenHash: string): AgentRepository {
  const db = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(15000) }) } });
  async function rpc<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
    const { data, error } = await db.rpc(name, { p_token_hash: tokenHash, ...args });
    if (error) {
      const code = Object.keys(publicErrors).find(code => error.message === code);
      throw new AgentError(code ?? "backend_error", code ? publicErrors[code] : "Myoquant could not complete the request. Retry once; contact support if it persists.");
    }
    return data as T;
  }
  return {
    authenticate: () => rpc<Identity>("agent_authenticate", { p_count_request: true }),
    snapshot: () => rpc<Snapshot>("agent_read_state"),
    preview: (revision: number, change: PreparedChange) => rpc<Preview>("agent_prepare", { p_revision: revision, p_change: change }),
    apply: (previewId: string, idempotencyKey: string) => rpc("agent_apply", { p_preview_id: previewId, p_idempotency_key: idempotencyKey }),
    audit: (limit: number) => rpc("agent_read_audit", { p_limit: limit }),
    undoPreview: (auditId: string) => rpc<Preview>("agent_undo_preview", { p_audit_id: auditId }),
  };
}
