import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { checkBudgets, chunksInHtml, measureRoutes, routeForHtmlFile } from "../scripts/route-budget.mjs";

// The per-route weight budget that runs after `next build`. These cover its logic on a tiny fake export;
// the real numbers come from the build itself.

test("chunksInHtml finds script tags and chunks named in the inline page data, once each", () => {
  const html = [
    '<script src="/_next/static/chunks/webpack-aa.js" async=""></script>',
    '<script src="/_next/static/chunks/main-app-bb.js" async=""></script>',
    '<script>self.__next_f.push([1,"2:I[123,[\\"static/chunks/111-cc.js\\",\\"static/chunks/app/page-dd.js\\"],\\"default\\"]"])</script>',
    '<script src="/_next/static/chunks/main-app-bb.js" async=""></script>',
    '<link rel="stylesheet" href="/_next/static/css/x.css"/>',
  ].join("");
  assert.deepEqual(chunksInHtml(html).sort(), [
    "static/chunks/111-cc.js",
    "static/chunks/app/page-dd.js",
    "static/chunks/main-app-bb.js",
    "static/chunks/webpack-aa.js",
  ]);
});

test("chunksInHtml skips noModule polyfills, which modern browsers never download", () => {
  const html =
    '<script src="/_next/static/chunks/polyfills-pp.js" noModule=""></script><script src="/_next/static/chunks/main-app-bb.js" async=""></script>';
  assert.deepEqual(chunksInHtml(html), ["static/chunks/main-app-bb.js"]);
});

test("routeForHtmlFile maps exported html files to routes", () => {
  assert.equal(routeForHtmlFile("index.html"), "/");
  assert.equal(routeForHtmlFile("dashboard.html"), "/dashboard");
  assert.equal(routeForHtmlFile("progress/badges.html"), "/progress/badges");
  assert.equal(routeForHtmlFile("progress/learn/index.html"), "/progress/learn");
  assert.equal(routeForHtmlFile("404.html"), null);
  assert.equal(routeForHtmlFile("_not-found.html"), null);
});

test("checkBudgets passes routes at or under budget and fails heavier or unbudgeted ones", () => {
  const result = checkBudgets(
    { "/": 100, "/dashboard": 151, "/new": 10 },
    { "/": 100, "/dashboard": 150, "/gone": 50 },
  );
  assert.equal(result.ok, false);
  assert.deepEqual(result.over, [{ route: "/dashboard", kb: 151, budget: 150 }]);
  assert.deepEqual(result.unbudgeted, ["/new"]);
  assert.deepEqual(result.stale, ["/gone"]);
  assert.equal(checkBudgets({ "/": 99.5 }, { "/": 100 }).ok, true);
});

test("measureRoutes sums gzipped JS per route from a static export", () => {
  const out = mkdtempSync(join(tmpdir(), "route-budget-"));
  mkdirSync(join(out, "_next/static/chunks/app"), { recursive: true });
  // Incompressible-ish payloads so gzip sizes differ clearly.
  const noise = (n: number, seed: number) => {
    let s = seed;
    return Array.from({ length: n }, () => ((s = (s * 1103515245 + 12345) % 2 ** 31), String.fromCharCode(33 + (s % 90)))).join("");
  };
  writeFileSync(join(out, "_next/static/chunks/shared.js"), noise(4000, 1));
  writeFileSync(join(out, "_next/static/chunks/app/heavy.js"), noise(8000, 2));
  writeFileSync(join(out, "index.html"), '<script src="/_next/static/chunks/shared.js"></script>');
  writeFileSync(
    join(out, "dashboard.html"),
    '<script src="/_next/static/chunks/shared.js"></script><script src="/_next/static/chunks/app/heavy.js"></script>',
  );
  const sizes = measureRoutes(out);
  assert.deepEqual(Object.keys(sizes).sort(), ["/", "/dashboard"]);
  assert.ok(sizes["/"] > 2 && sizes["/"] < 4, `home ${sizes["/"]} kB`);
  assert.ok(sizes["/dashboard"] > sizes["/"] + 4, `dashboard ${sizes["/dashboard"]} kB`);
});
