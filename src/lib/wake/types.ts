export type LocalDate = string; // YYYY-MM-DD in the user's timezone
export type WakeStatus = "pending" | "approved" | "missed" | "off";

export interface WakeSettings {
  enabled: boolean;
  timezone: string;            // IANA, e.g. America/Chicago
  schedule: (string | null)[]; // 7 entries, index 0 = Sunday, "HH:MM" or null (no wake check that day)
  graceMinutes: number;
  stakeCents: number;
  recipientName: string;
  payUrl: string;
  targets: string[];
  offDates: LocalDate[];
  activeFrom: LocalDate | null;
  /** First local date on which the current schedule, enabled, timezone and graceMinutes settle misses. Server-owned. */
  rulesFrom: LocalDate | null;
}

export interface WakeDay {
  localDate: LocalDate;
  target: string;
  status: WakeStatus;
  approvedAt: string | null;
  stakeCents: number;
  matchScore: number | null;
  attempts: number;
  /** Deadline (epoch ms) fixed when the row was first created. Never changes afterwards. */
  deadlineAt: number | null;
  /** When a check's model call failed upstream (ISO). A pending row with a fault settles off with no stake, never missed. */
  faultedAt: string | null;
}
