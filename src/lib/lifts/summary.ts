import { estimate1RM, isLoggedSet } from "../training/metrics";
import type { WorkoutExercise } from "../training/types";

const DAY = 86_400_000;
const WINDOW = 28 * DAY;
const SPARK_POINTS = 12;

export interface LiftSession {
  completedAt: number;
  exercises: Pick<WorkoutExercise, "exerciseId" | "sets" | "targetSets" | "targetReps">[];
}

export interface LiftEntry {
  date: number;
  /** The session's best set: the highest estimated max (most reps for bodyweight work). */
  weight: number;
  reps: number;
  e1rm: number;
  /** The heaviest weight lifted that session. */
  topWeight: number;
  /** Strictly beat every earlier session. */
  isBest: boolean;
}

export interface LiftSummary {
  id: string;
  name: string;
  muscle: string;
  sessions: number;
  lastDate: number;
  /** No added load was ever logged, so the trend tracks reps instead of an estimated max. */
  bodyweightOnly: boolean;
  best: { weight: number; reps: number; e1rm: number; date: number };
  /** Oldest first. */
  history: LiftEntry[];
  /** The trend values (estimated max, or reps for bodyweight lifts) of the last sessions, oldest first. */
  spark: number[];
  /** Best of the last 4 weeks minus best of the 4 weeks before; null when either window is empty. */
  change4w: number | null;
  /** Every session falls inside the last 4 weeks. */
  isNew: boolean;
}

type Lookup = (id: string) => { name: string; primaryMuscle: string } | undefined;

const round1 = (n: number) => Math.round(n * 10) / 10;

/** Every logged lift with its per-session best, newest first. Pure: callers pass the sessions and an exercise lookup. */
export function liftSummaries(sessions: LiftSession[], lookup: Lookup, now: number): LiftSummary[] {
  const raw = new Map<string, { name: string; muscle: string; entries: Omit<LiftEntry, "isBest">[] }>();
  for (const session of sessions) {
    for (const ex of session.exercises) {
      const logged = ex.sets.filter(isLoggedSet);
      if (logged.length === 0) continue;
      const info = lookup(ex.exerciseId);
      if (!info) continue;
      const scored = logged.map((s) => ({ s, e1rm: estimate1RM(s.weight, s.reps) }));
      const best = scored.reduce((a, b) => (b.e1rm > a.e1rm || (b.e1rm === a.e1rm && b.s.reps > a.s.reps) ? b : a));
      const entry = {
        date: session.completedAt, weight: best.s.weight, reps: best.s.reps, e1rm: best.e1rm,
        topWeight: Math.max(...logged.map((s) => s.weight)),
      };
      const existing = raw.get(ex.exerciseId);
      if (existing) existing.entries.push(entry);
      else raw.set(ex.exerciseId, { name: info.name, muscle: info.primaryMuscle, entries: [entry] });
    }
  }

  const out: LiftSummary[] = [];
  for (const [id, { name, muscle, entries }] of raw) {
    entries.sort((a, b) => a.date - b.date);
    const bodyweightOnly = entries.every((e) => e.e1rm === 0);
    const score = (e: { e1rm: number; reps: number }) => (bodyweightOnly ? e.reps : e.e1rm);
    let running = -Infinity;
    const history = entries.map((e) => {
      const isBest = score(e) > running;
      if (isBest) running = score(e);
      return { ...e, isBest };
    });
    const best = history.reduce((a, b) => (score(b) > score(a) ? b : a));
    const recent = history.filter((e) => e.date > now - WINDOW && e.date <= now);
    const before = history.filter((e) => e.date > now - 2 * WINDOW && e.date <= now - WINDOW);
    const change4w = recent.length && before.length
      ? round1(Math.max(...recent.map(score)) - Math.max(...before.map(score)))
      : null;
    out.push({
      id, name, muscle, bodyweightOnly,
      sessions: history.length,
      lastDate: history[history.length - 1].date,
      best: { weight: best.weight, reps: best.reps, e1rm: best.e1rm, date: best.date },
      history,
      spark: history.slice(-SPARK_POINTS).map(score),
      change4w,
      isNew: history[0].date > now - WINDOW,
    });
  }
  return out.sort((a, b) => b.lastDate - a.lastDate);
}

const normalize = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Local search by exercise name and muscle: every word must appear, in any order. Keeps the input order. */
export function filterLifts<T extends Pick<LiftSummary, "name" | "muscle">>(lifts: T[], query: string): T[] {
  const words = normalize(query).split(" ").filter(Boolean);
  if (words.length === 0) return lifts;
  return lifts.filter((l) => {
    const hay = ` ${normalize(`${l.name} ${l.muscle}`)}`;
    return words.every((w) => hay.includes(w));
  });
}

/** Where the latest session ranks among all of this lift's sessions (1 is the best). Ties share the better rank. */
export function ownRank(lift: Pick<LiftSummary, "history" | "bodyweightOnly">): { rank: number; of: number } {
  const score = (e: LiftEntry) => (lift.bodyweightOnly ? e.reps : e.e1rm);
  const latest = score(lift.history[lift.history.length - 1]);
  return { rank: 1 + lift.history.filter((e) => score(e) > latest).length, of: lift.history.length };
}

const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `\u2212${Math.abs(n)}` : "0");

/** The 4-week change as a label: "+2.5 kg", "+2 reps", "No change", "New", or null when there is nothing to compare. */
export function changeLabel(lift: Pick<LiftSummary, "change4w" | "isNew" | "bodyweightOnly">, unit: string): string | null {
  if (lift.change4w === null) return lift.isNew ? "New" : null;
  if (lift.change4w === 0) return "No change";
  const what = lift.bodyweightOnly ? (Math.abs(lift.change4w) === 1 ? "rep" : "reps") : unit;
  return `${signed(lift.change4w)} ${what}`;
}
