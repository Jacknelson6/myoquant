import { AgentError } from "./types.ts";

/** Per-grant rate limit (agent_authenticate, 20261215000000_agent_call_limits.sql): calls allowed at once. */
export const RATE_BURST = 60;
/** The sustained rate: calls per second the allowance refills by. */
export const RATE_PER_SECOND = 1;

/**
 * Every refusal the database can send the connector: a stable code and one plain sentence an agent can act on.
 * Refusals from the training rules (domain.ts, plan-menu.ts) carry their own sentence.
 */
export const REFUSALS: Record<string, string> = {
  invalid_token: "This connection is invalid, expired or revoked, so reconnect the app from your MCP client.",
  insufficient_scope: "This connection does not allow that action, so reconnect the app and approve the permission it needs.",
  rate_limit_exceeded: "Too many calls from this connection, so wait the seconds in retryAfter and try again.",
  revision_conflict: "Your data changed after this preview, so read the latest state and preview the change again.",
  undo_conflict: "Newer data was written after this change, so undo would overwrite it; prepare a new targeted change instead.",
  preview_expired: "This preview expired after 15 minutes, so preview the change again.",
  preview_not_found: "No preview with that ID exists for this connection, so preview the change again.",
  preview_already_applied: "This preview was already applied, so retry with its original idempotency key to get the receipt.",
  idempotency_conflict: "This idempotency key belongs to a different preview, so use a new key.",
  invalid_idempotency_key: "Idempotency keys must be 8 to 128 characters, so send a longer or shorter key.",
  ownership_conflict: "That record is not in your account.",
  share_revoked: "That share link is already revoked, so read list_share_links for the live ones.",
  history_is_immutable: "Finished workout history is locked and cannot be erased, changed or undone (only its note can change, with set_workout_note).",
  audit_not_found: "No change with that ID exists in your account, so read list_changes first.",
  preview_limit_reached: "Too many previews are waiting, so apply or let unused previews expire first.",
  change_too_large: "This change is too large, so split it into smaller changes.",
  recovering_well_required: "This change puts a muscle over its Limit, so ask the lifter \"Recovering well?\" and apply again with recoveringWell true to keep it or false to trim it to the Limit.",
};
const UNKNOWN = "Myoquant could not complete the request, so retry once and contact support if it persists.";

/**
 * The connector's refusal for a database error (PostgREST's { message, details } or Postgres's { message, detail }).
 * A rate limit carries the seconds until the next call is allowed in its detail.
 */
export function refusalFrom(error: { message: string; details?: string | null; detail?: string }): AgentError {
  const code = error.message in REFUSALS ? error.message : "backend_error";
  const refusal = new AgentError(code, REFUSALS[code] ?? UNKNOWN);
  if (code === "rate_limit_exceeded") refusal.retryAfter = Math.max(1, Math.ceil(Number(error.details ?? error.detail) || 60));
  return refusal;
}
