import type { RecoveryDay } from "../training/recovery";

export type WearableStatus = "connected" | "needs_reconnect" | "not_sharing";

/** The lifter's connection as the server reports it. Tokens never leave the server. */
export interface WearableConnection { provider: "oura"; status: WearableStatus; connectedAt: number; lastSyncedAt: number | null }

/** Read-only cache of server-written recovery data, kept for offline reading. Never queued, never written back. */
export interface RecoveryCache { connection: WearableConnection | null; days: RecoveryDay[]; fetchedAt: number }
