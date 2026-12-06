// A plan as a self-contained, read-only snapshot: the shape behind share links, the Markdown download and the PDF
// (print) view. Pure, so the share page can render a snapshot without the store or the exercise library.
import type { Exercise, Mesocycle, MuscleGroup } from "./training/types.ts";
import { ALL_MUSCLE_GROUPS } from "./training/types.ts";

export interface PlanSnapshot {
  v: 1;
  name: string;
  split: string;
  weeks: number;
  workouts: { name: string; exercises: { name: string; sets: number; reps: string }[] }[];
  /** Planned sets per week for each trained muscle; the last week is the deload. */
  volume: { muscle: MuscleGroup; sets: number[] }[];
}

const MAX_TEXT = 120;
const clip = (s: string) => (s.length > MAX_TEXT ? `${s.slice(0, MAX_TEXT - 1)}…` : s);

/** Build the snapshot. `lookup` names an exercise id (library or custom); unknown ids read "Exercise". */
export function planSnapshot(meso: Mesocycle, lookup: (id: string) => Exercise | undefined): PlanSnapshot {
  return {
    v: 1,
    name: clip(meso.name),
    split: clip(String(meso.split)),
    weeks: meso.durationWeeks,
    workouts: meso.workouts.map((w) => ({
      name: clip(w.name),
      exercises: w.exercises.map((ex) => ({
        name: clip(lookup(ex.exerciseId)?.name ?? "Exercise"),
        sets: ex.targetSets,
        reps: ex.repRange ? `${ex.repRange.min}-${ex.repRange.max}` : String(ex.targetReps),
      })),
    })),
    volume: ALL_MUSCLE_GROUPS
      .map((muscle) => ({ muscle, sets: (meso.volumeProgression?.[muscle] ?? []).filter((n) => typeof n === "number") }))
      .filter((v) => v.sets.some((n) => n > 0)),
  };
}

/** Read a snapshot from untrusted JSON (a share row). Returns null when it is not a v1 snapshot. */
export function parsePlanSnapshot(raw: unknown): PlanSnapshot | null {
  if (!raw || typeof raw !== "object") return null;
  const s = raw as Partial<PlanSnapshot>;
  if (s.v !== 1 || typeof s.name !== "string" || typeof s.split !== "string" || typeof s.weeks !== "number") return null;
  if (!Array.isArray(s.workouts) || !Array.isArray(s.volume)) return null;
  const str = (v: unknown) => (typeof v === "string" ? clip(v) : "");
  return {
    v: 1,
    name: str(s.name),
    split: str(s.split),
    weeks: s.weeks,
    workouts: s.workouts.map((w) => ({
      name: str(w?.name),
      exercises: (Array.isArray(w?.exercises) ? w.exercises : []).map((e) => ({
        name: str(e?.name),
        sets: typeof e?.sets === "number" ? e.sets : 0,
        reps: str(e?.reps),
      })),
    })),
    volume: s.volume
      .filter((v) => v && typeof v.muscle === "string" && Array.isArray(v.sets))
      .map((v) => ({ muscle: v.muscle, sets: v.sets.filter((n) => typeof n === "number") })),
  };
}

const weekLabel = (i: number, total: number) => (i === total - 1 ? "Deload" : `W${i + 1}`);

/** The plan as Markdown: name, split and length, each workout's exercises, then weekly sets per muscle. */
export function planMarkdown(s: PlanSnapshot): string {
  const lines: string[] = [`# ${s.name}`, "", `${s.split} · ${s.weeks} weeks`, ""];
  for (const w of s.workouts) {
    lines.push(`## ${w.name}`, "");
    if (w.exercises.length === 0) lines.push("No exercises yet.");
    for (const e of w.exercises) lines.push(`- ${e.name}: ${e.sets} × ${e.reps}`);
    lines.push("");
  }
  if (s.volume.length > 0) {
    const cols = Math.max(...s.volume.map((v) => v.sets.length));
    lines.push("## Weekly sets per muscle", "");
    lines.push(`| Muscle | ${Array.from({ length: cols }, (_, i) => weekLabel(i, cols)).join(" | ")} |`);
    lines.push(`| --- | ${Array.from({ length: cols }, () => "---").join(" | ")} |`);
    for (const v of s.volume) lines.push(`| ${v.muscle} | ${Array.from({ length: cols }, (_, i) => v.sets[i] ?? "").join(" | ")} |`);
    lines.push("");
  }
  return lines.join("\n");
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** A standalone print-styled HTML page of the plan, for "Download as PDF" through the browser's print dialog. */
export function planPrintHtml(s: PlanSnapshot): string {
  const cols = s.volume.length > 0 ? Math.max(...s.volume.map((v) => v.sets.length)) : 0;
  const workouts = s.workouts.map((w) => `
    <section><h2>${esc(w.name)}</h2>
      <table><tbody>${w.exercises.map((e) => `<tr><td>${esc(e.name)}</td><td class="n">${e.sets} × ${esc(e.reps)}</td></tr>`).join("") || `<tr><td>No exercises yet.</td></tr>`}</tbody></table>
    </section>`).join("");
  const volume = cols === 0 ? "" : `
    <section><h2>Weekly sets per muscle</h2>
      <table><thead><tr><th>Muscle</th>${Array.from({ length: cols }, (_, i) => `<th class="n">${weekLabel(i, cols)}</th>`).join("")}</tr></thead>
      <tbody>${s.volume.map((v) => `<tr><td>${esc(v.muscle)}</td>${Array.from({ length: cols }, (_, i) => `<td class="n">${v.sets[i] ?? ""}</td>`).join("")}</tr>`).join("")}</tbody></table>
    </section>`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(s.name)}</title>
<style>
  @page { margin: 16mm; }
  body { font: 13px/1.45 -apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif; color: #111; margin: 24px; }
  h1 { font-size: 24px; font-weight: 600; margin: 0 0 4px; }
  .meta { color: #666; margin: 0 0 20px; }
  h2 { font-size: 15px; font-weight: 600; margin: 18px 0 6px; }
  section { break-inside: avoid; }
  table { width: 100%; border-collapse: collapse; }
  td, th { text-align: left; padding: 5px 0; border-bottom: 1px solid #e5e5e5; }
  th { font-weight: 500; color: #666; }
  .n { text-align: right; font-variant-numeric: tabular-nums; padding-left: 8px; }
</style></head><body>
  <h1>${esc(s.name)}</h1>
  <p class="meta">${esc(s.split)} · ${s.weeks} weeks</p>
  ${workouts}${volume}
</body></html>`;
}

/** A file-safe name for downloads: "Four-week block" -> "four-week-block". */
export function planFileName(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "plan";
}

/** A random, URL-safe share slug (base62). */
export function newShareSlug(length = 12): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  return Array.from(bytes, (b) => alphabet[b % 62]).join("");
}
