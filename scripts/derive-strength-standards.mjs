// Derive the "How you compare" strength table from the OpenPowerlifting bulk CSV (public domain).
// Run: node --max-old-space-size=6144 scripts/derive-strength-standards.mjs <openpowerlifting.csv> [snapshot-date]
// Writes src/lib/lifts/standards/openpowerlifting.json. Method and caveats: src/lib/lifts/standards/README.md.
// The CSV itself never goes in the repo.
import { createReadStream, writeFileSync } from "node:fs";
import { createInterface } from "node:readline";

const [csvPath, snapshot = "unknown"] = process.argv.slice(2);
if (!csvPath) {
  console.error("Usage: node scripts/derive-strength-standards.mjs <openpowerlifting.csv> [snapshot-date]");
  process.exit(1);
}

const PERCENTILES = [5, 10, 20, 30, 40, 50, 60, 70, 80, 90, 95];
const MIN_SAMPLE = 50;
// IPF bodyweight classes (upper bounds, kg). Lifters are binned by their weigh-in, not the federation's class.
const CLASSES = { male: [59, 66, 74, 83, 93, 105, 120], female: [47, 52, 57, 63, 69, 76, 84] };
const AGE_BANDS = [
  { key: "u24", max: 23 }, { key: "24-39", max: 39 }, { key: "40-49", max: 49 }, { key: "50-59", max: 59 }, { key: "60+", max: 200 },
];
const LIFTS = { squat: "Best3SquatKg", bench: "Best3BenchKg", deadlift: "Best3DeadliftKg" };

/** Split one CSV line, honouring double-quoted fields. */
function splitCsv(line) {
  const out = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quoted) {
      if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (c === '"') quoted = false;
      else cur += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") { out.push(cur); cur = ""; }
    else cur += c;
  }
  out.push(cur);
  return out;
}

const classOf = (kg, bounds) => {
  for (const b of bounds) if (kg <= b) return String(b);
  return `${bounds[bounds.length - 1]}+`;
};
const bandOf = (age) => AGE_BANDS.find((b) => age <= b.max).key;

// One value per lifter per group: their best result there, so frequent competitors are not over-counted.
const best = new Map();
const keep = (key, kg) => { const prev = best.get(key); if (prev === undefined || kg > prev) best.set(key, kg); };

let header = null;
let rows = 0;
let used = 0;
const rl = createInterface({ input: createReadStream(csvPath), crlfDelay: Infinity });
for await (const line of rl) {
  if (!header) { header = Object.fromEntries(splitCsv(line).map((h, i) => [h, i])); continue; }
  rows++;
  const f = splitCsv(line);
  if (f[header.Equipment] !== "Raw") continue;
  const sex = f[header.Sex] === "M" ? "male" : f[header.Sex] === "F" ? "female" : null;
  if (!sex) continue;
  const place = f[header.Place];
  if (place === "DQ" || place === "DD" || place === "NS") continue;
  const bw = Number(f[header.BodyweightKg]);
  if (!(bw > 0)) continue;
  const ageRaw = f[header.Age];
  const age = ageRaw === "" ? null : Number(ageRaw);
  const cls = classOf(bw, CLASSES[sex]);
  const name = f[header.Name];
  let any = false;
  for (const [lift, col] of Object.entries(LIFTS)) {
    const kg = Number(f[header[col]]);
    if (!(kg > 0)) continue; // blank, or a failed attempt (negative)
    any = true;
    keep(`${name}|${lift}|${sex}|${cls}|all`, kg);
    if (age !== null && Number.isFinite(age) && age >= 14) keep(`${name}|${lift}|${sex}|${cls}|${bandOf(age)}`, kg);
  }
  if (any) used++;
}

const groups = new Map();
for (const [key, kg] of best) {
  const group = key.slice(key.indexOf("|") + 1);
  let list = groups.get(group);
  if (!list) groups.set(group, (list = []));
  list.push(kg);
}

/** Nearest-rank-with-interpolation percentile, rounded to 0.5 kg. */
function pct(sorted, p) {
  const pos = (p / 100) * (sorted.length - 1);
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  const v = sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
  return Math.round(v * 2) / 2;
}

const cells = { squat: { male: {}, female: {} }, bench: { male: {}, female: {} }, deadlift: { male: {}, female: {} } };
for (const [group, list] of [...groups].sort(([a], [b]) => a.localeCompare(b))) {
  if (list.length < MIN_SAMPLE) continue;
  const [lift, sex, cls, band] = group.split("|");
  list.sort((a, b) => a - b);
  (cells[lift][sex][cls] ??= {})[band] = { n: list.length, p: PERCENTILES.map((p) => pct(list, p)) };
}

const table = {
  source: "OpenPowerlifting (https://www.openpowerlifting.org), public domain",
  snapshot,
  note: "Raw (sleeves only) full-power and single-lift entries, best result per lifter per group. Competitive lifters, so it skews strong.",
  percentiles: PERCENTILES,
  minSample: MIN_SAMPLE,
  classes: CLASSES,
  ageBands: AGE_BANDS,
  cells,
};
const out = new URL("../src/lib/lifts/standards/openpowerlifting.json", import.meta.url);
writeFileSync(out, `${JSON.stringify(table)}\n`);
console.log(`rows ${rows}, used ${used}, groups ${groups.size}, written ${out.pathname}`);
