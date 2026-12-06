#!/usr/bin/env node
// Per-route page weight budget for the static export.
// For every exported page it sums the gzipped size of each JS chunk the page loads on first visit
// (script tags plus the client chunks named in the inline page data), then compares the total with
// scripts/route-budget.json. Over budget, or a page with no budget, exits 1 so `npm run build` fails.
//   node scripts/route-budget.mjs           check out/ against the budget
//   node scripts/route-budget.mjs --print   print the sizes only (use it to set new budgets)
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

/** JS chunk paths (relative to /_next/) a page's HTML loads, each once. */
export function chunksInHtml(html) {
  const chunk = /static\/chunks\/[A-Za-z0-9_\-./[\]%]+?\.js/g;
  // Legacy polyfills (noModule) are skipped by every browser the app supports.
  const legacy = new Set();
  for (const tag of html.matchAll(/<script\b[^>]*\bnoModule\b[^>]*>/gi)) for (const m of tag[0].matchAll(chunk)) legacy.add(m[0]);
  const found = new Set();
  for (const m of html.matchAll(chunk)) if (!legacy.has(m[0])) found.add(m[0]);
  return [...found];
}

/** Route for an exported HTML file, or null for error pages. */
export function routeForHtmlFile(file) {
  const path = file.split(sep).join("/").replace(/\.html$/, "").replace(/(^|\/)index$/, "");
  const base = path.split("/").pop() ?? "";
  if (base === "404" || base === "500" || base.startsWith("_")) return null;
  return "/" + path;
}

/**
 * Route to kB (gzipped, one decimal) of JS loaded on first visit.
 * @param {string} outDir
 * @returns {Record<string, number>}
 */
export function measureRoutes(outDir) {
  const gz = new Map();
  const sizeOf = (chunk) => {
    if (!gz.has(chunk)) {
      let bytes = 0;
      try {
        bytes = gzipSync(readFileSync(join(outDir, "_next", chunk))).length;
      } catch {
        bytes = 0; // named in page data but not emitted (should not happen)
      }
      gz.set(chunk, bytes);
    }
    return gz.get(chunk);
  };
  /** @type {Record<string, number>} */
  const sizes = {};
  for (const file of htmlFiles(outDir)) {
    const route = routeForHtmlFile(relative(outDir, file));
    if (!route) continue;
    const bytes = chunksInHtml(readFileSync(file, "utf8")).reduce((sum, c) => sum + sizeOf(c), 0);
    sizes[route] = Math.round(bytes / 102.4) / 10;
  }
  return sizes;
}

function htmlFiles(dir) {
  const files = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "_next") continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...htmlFiles(full));
    else if (entry.name.endsWith(".html")) files.push(full);
  }
  return files;
}

/** Compare measured sizes (kB) with budgets (kB). */
export function checkBudgets(sizes, budgets) {
  const over = [];
  const unbudgeted = [];
  for (const [route, kb] of Object.entries(sizes)) {
    if (!(route in budgets)) unbudgeted.push(route);
    else if (kb > budgets[route]) over.push({ route, kb, budget: budgets[route] });
  }
  const stale = Object.keys(budgets).filter((route) => !(route in sizes));
  return { ok: over.length === 0 && unbudgeted.length === 0, over, unbudgeted, stale };
}

function main() {
  const root = fileURLToPath(new URL("..", import.meta.url));
  const sizes = measureRoutes(join(root, "out"));
  const routes = Object.keys(sizes).sort();
  if (routes.length === 0) {
    console.error("route-budget: no pages found in out/. Run next build first.");
    process.exit(1);
  }
  if (process.argv.includes("--print")) {
    for (const r of routes) console.log(`${r}\t${sizes[r]} kB`);
    return;
  }
  const { budgets } = JSON.parse(readFileSync(join(root, "scripts/route-budget.json"), "utf8"));
  const result = checkBudgets(sizes, budgets);
  for (const r of routes) {
    const flag = result.over.some((o) => o.route === r) ? "  OVER" : r in budgets ? "" : "  NO BUDGET";
    console.log(`${r.padEnd(20)} ${String(sizes[r]).padStart(7)} kB / ${budgets[r] ?? "-"} kB${flag}`);
  }
  if (result.stale.length) console.log(`route-budget: budgets for missing routes: ${result.stale.join(", ")}`);
  if (!result.ok) {
    console.error(
      "route-budget: failed. Split heavy code out of the page, or raise its budget in scripts/route-budget.json on purpose.",
    );
    process.exit(1);
  }
  console.log("route-budget: every route is within budget (first-load JS, gzipped).");
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
