import assert from "node:assert/strict";
import { readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

// Smoke test for every app route: the page module must import in node (no browser-only code at load)
// and its default export must be a React component. It does not render; that needs a browser.
const APP = fileURLToPath(new URL("../src/app/", import.meta.url));

const ROUTES: Record<string, string> = {
  "/": "page.tsx",
  "/pricing": "pricing/page.tsx",
  "/features": "features/page.tsx",
  "/privacy": "privacy/page.tsx",
  "/terms": "terms/page.tsx",
  "/auth": "auth/page.tsx",
  "/dashboard": "dashboard/page.tsx",
  "/workout": "workout/page.tsx",
  "/mesocycle": "mesocycle/page.tsx",
  "/progress": "progress/page.tsx",
  "/progress/badges": "progress/badges/page.tsx",
  "/progress/learn": "progress/learn/page.tsx",
  "/settings": "settings/page.tsx",
  "/settings/advanced": "settings/advanced/page.tsx",
  "/streak": "streak/page.tsx",
  "/wake": "wake/page.tsx",
  "/wake/setup": "wake/setup/page.tsx",
  "/wake/ledger": "wake/ledger/page.tsx",
  "/p": "p/page.tsx",
  "/guidebook": "guidebook/page.tsx",
  "/exercises": "exercises/page.tsx",
  "/oauth/consent": "oauth/consent/page.tsx",
  "not-found": "not-found.tsx",
};

const isComponent = (x: unknown) =>
  typeof x === "function" || (typeof x === "object" && x !== null && "$$typeof" in x); // memo and forwardRef components are objects

for (const [route, file] of Object.entries(ROUTES)) {
  test(`route ${route} imports and default-exports a component`, async () => {
    const mod = await import(pathToFileURL(join(APP, file)).href);
    assert.ok(isComponent(mod.default), `${file} must default-export a component`);
  });
}

test("every page under src/app is covered by this list", () => {
  const found: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) walk(full);
      else if (/^(page|not-found)\.tsx$/.test(name)) found.push(relative(APP, full));
    }
  };
  walk(APP);
  assert.deepEqual(found.sort(), Object.values(ROUTES).sort(), "add new pages to ROUTES");
});
