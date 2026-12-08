import { z } from "zod";
import type { WakeSettings } from "./types.ts";

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const schema = z.object({
  enabled: z.boolean(),
  timezone: z.string().min(1).max(64).refine(tz => { try { new Intl.DateTimeFormat("en-US", { timeZone: tz }); return true; } catch { return false; } }),
  schedule: z.array(time.nullable()).length(7),
  graceMinutes: z.number().int().min(5).max(60),
  stakeCents: z.number().int().min(100).max(10_000),
  recipientName: z.string().trim().min(1).max(60),
  payUrl: z.string().trim().max(300).url().refine(u => u.startsWith("https://")),
  targets: z.array(z.string().trim().min(3).max(60)).min(1).max(12),
  offDates: z.array(date).max(60),
}).strict();

export function parseSettingsInput(raw: unknown): Omit<WakeSettings, "activeFrom" | "rulesFrom"> | null {
  const parsed = schema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}
