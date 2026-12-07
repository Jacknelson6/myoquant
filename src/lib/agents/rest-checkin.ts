// log_rest_checkin (spec #81, ticket #88): the connector saves a Rest day check-in with the app card's rules
// (src/lib/training/rest-checkin.ts): one record per day, soreness only for muscles trained in the last three days,
// the same answers again change nothing. The lifter's own answers, not wearable data, so ADR 0004 does not apply.
import { ENERGY_LABELS, musclesForRestCheckinDay, restCheckinOn, saveRestCheckin, SLEEP_LABELS, SORENESS_LABELS } from "../training/rest-checkin.ts";
import { isDay, possibleToday } from "../training/recovery.ts";
import type { Exercise, MuscleGroup } from "../training/types.ts";
import type { Operation } from "./schema.ts";
import { AgentError, type Patch, type Snapshot } from "./types.ts";

type LogRestCheckin = Extract<Operation, { action: "log_rest_checkin" }>;

/**
 * The patch and inverse for one log_rest_checkin. Answers given are added to the day's record (untouched answers stay,
 * as the app card shows the saved answers); undo puts back the earlier record, or removes one the connector created.
 * `day` is the lifter's local day, sent by the AI: the server may run in UTC, so it is never derived from the server's
 * clock. Only the lifter's today is taken (no backfill), checked as the UTC day plus one day either side.
 */
export function logRestCheckin(state: Snapshot, op: LogRestCheckin, now: number, lookup: (id: string) => Exercise | undefined):
  { patch: Pick<Patch, "restCheckins">; inverse: Pick<Patch, "restCheckins" | "deleteRestCheckinDays">; summary: string } {
  const day = op.day, today = possibleToday(now);
  if (!isDay(day) || day < today.earliest || day > today.latest) {
    throw new AgentError("invalid_day", `A rest day check-in is logged only for the lifter's today, their local calendar day (between ${today.earliest} and ${today.latest} right now). Ask the lifter which day it is for them and send that.`);
  }
  const rated = Object.keys(op.soreness ?? {}) as MuscleGroup[];
  if (!rated.length && !op.sleep && !op.energy) throw new AgentError("invalid_change", "Give at least one answer: soreness, sleep or energy.");
  const askable = musclesForRestCheckinDay(state.mesocycles, day, now, lookup);
  const notTrained = rated.filter(m => !askable.includes(m));
  if (notTrained.length) {
    throw new AgentError("muscle_not_trained", `Soreness is asked only for muscles trained in the 3 days up to ${day}: ${askable.join(", ") || "none"}. Not trained: ${notTrained.join(", ")}.`);
  }
  const list = state.restCheckins ?? [], before = restCheckinOn(list, day);
  const saved = saveRestCheckin(list, { day, soreness: { ...before?.soreness, ...op.soreness },
    ...(op.sleep ?? before?.sleep ? { sleep: op.sleep ?? before?.sleep } : {}), ...(op.energy ?? before?.energy ? { energy: op.energy ?? before?.energy } : {}) }, now);
  const record = saved === list ? undefined : restCheckinOn(saved, day);
  if (!record) return { patch: {}, inverse: {}, summary: "" };
  const answers = [...Object.entries(record.soreness).map(([m, s]) => `${m} ${SORENESS_LABELS[s].toLowerCase()}`),
    ...(record.sleep ? [`sleep ${SLEEP_LABELS[record.sleep].toLowerCase()}`] : []), ...(record.energy ? [`energy ${ENERGY_LABELS[record.energy].toLowerCase()}`] : [])];
  return { patch: { restCheckins: [record] }, inverse: before ? { restCheckins: [before] } : { deleteRestCheckinDays: [day] },
    summary: `${before ? "Update" : "Save"} the rest day check-in for ${day}: ${answers.join(", ")}.` };
}
