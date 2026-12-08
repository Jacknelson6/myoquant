import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import test from "node:test";

// The layout system as code: one set of corners, no white buttons, no dead styles, files or dependencies.
// These read the source the way a reviewer would, so a one-off value fails here before it reaches a screen.

const ROOT = resolve(import.meta.dirname, "..");
const SRC = join(ROOT, "src");

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, out);
    else if (/\.(tsx?|css)$/.test(name)) out.push(path);
  }
  return out;
}

const FILES = walk(SRC);
const CODE = FILES.filter((f) => /\.tsx?$/.test(f));
const rel = (f: string) => relative(ROOT, f);

// Illustrations draw real objects (a phone frame, an app icon) whose nested corners are part of the picture.
const ILLUSTRATIONS = new Set(["src/components/install-guide.tsx", "src/components/landing/primitives.tsx", "src/components/landing/hero.tsx"]);

/**
 * The corners: 16px for buttons, inputs and rows, 20px for cards, 24px for sheets and the nav bar, full for pills
 * and dots, 4px for small marks inside a chart or a checkbox. Anything else is a one-off.
 */
const ALLOWED_CORNERS = new Set(["full", "none", "[4px]", "[16px]", "[20px]", "[24px]"]);

test("every corner comes from the shared set", () => {
  const offenders: string[] = [];
  for (const file of CODE) {
    if (ILLUSTRATIONS.has(rel(file))) continue;
    const text = readFileSync(file, "utf8");
    for (const m of text.matchAll(/(?<![\w-])rounded(?:-(?:t|b|l|r|tl|tr|bl|br|s|e))?(?:-([\w.[\]]+))?(?![\w-])/g)) {
      const value = m[1] ?? "base";
      // Prose such as "rounded down" in a comment is not a class.
      const line = text.slice(text.lastIndexOf("\n", m.index) + 1, text.indexOf("\n", m.index));
      if (/^\s*(\/\*|\*|\/\/)/.test(line)) continue;
      if (!ALLOWED_CORNERS.has(value)) offenders.push(`${rel(file)}: ${m[0]}`);
    }
  }
  assert.deepEqual(offenders, []);
});

test("buttons are never white: no light fill under dark text", () => {
  const offenders: string[] = [];
  for (const file of CODE) {
    const text = readFileSync(file, "utf8");
    for (const m of text.matchAll(/["'`]([^"'`]*)["'`]/g)) {
      const cls = m[1];
      if (/(?:^|\s)text-background(?:\s|$)/.test(cls) && /(?:^|\s)bg-(?:accent|foreground|white)(?:\s|$)/.test(cls)) {
        offenders.push(`${rel(file)}: ${cls.trim().slice(0, 80)}`);
      }
    }
  }
  assert.deepEqual(offenders, []);
});

test("every class defined in globals.css is used somewhere", () => {
  const css = readFileSync(join(SRC, "app/globals.css"), "utf8");
  const defined = new Set([...css.matchAll(/^\s*\.([a-z][\w-]*)/gm)].map((m) => m[1]));
  const code = CODE.map((f) => readFileSync(f, "utf8")).join("\n");
  const unused = [...defined].filter((c) => !new RegExp(`(?<![\\w-])${c}(?![\\w-])`).test(code));
  assert.deepEqual(unused, []);
});

test("every css variable defined in globals.css is read somewhere", () => {
  const css = readFileSync(join(SRC, "app/globals.css"), "utf8");
  const all = FILES.map((f) => readFileSync(f, "utf8")).join("\n");
  // Theme tokens become utilities (text-*, bg-*, font-*), so only the plain :root variables are checked here.
  const root = [...css.matchAll(/:root\s*\{([^}]*)\}/g)].map((m) => m[1]).join("\n");
  const vars = [...root.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]);
  const unread = vars.filter((v) => !all.includes(`var(${v}`) && !all.includes(`[var(${v})]`));
  assert.deepEqual(unread, []);
});

test("every source file outside the app router has an importer", () => {
  const importers = [...CODE, ...walk(join(ROOT, "tests")).filter((f) => /\.tsx?$/.test(f))];
  const imported = new Set<string>();
  for (const file of importers) {
    const text = readFileSync(file, "utf8");
    for (const m of text.matchAll(/(?:from\s+|import\s*\(\s*)["']([^"']+)["']/g)) {
      const spec = m[1];
      let base: string;
      if (spec.startsWith("@/")) base = join(SRC, spec.slice(2));
      else if (spec.startsWith(".")) base = resolve(dirname(file), spec);
      else continue;
      for (const c of [base, `${base}.ts`, `${base}.tsx`, join(base, "index.ts"), join(base, "index.tsx")]) imported.add(c);
    }
  }
  const orphans = CODE.filter((f) => !f.startsWith(join(SRC, "app")) && !imported.has(f))
    .map(rel)
    // The connector's repository is wired by the edge function, outside src (owned by the connector work).
    .filter((f) => f !== "src/lib/agents/repository.ts");
  assert.deepEqual(orphans, []);
});

test("no 3D libraries ship with the app", () => {
  const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
  const deps = { ...pkg.dependencies, ...pkg.devDependencies };
  assert.deepEqual(Object.keys(deps).filter((d) => d === "three" || d.startsWith("@react-three/") || d === "@types/three"), []);
  assert.equal(existsSync(join(ROOT, "package-lock.json")), true);
  const lock = JSON.parse(readFileSync(join(ROOT, "package-lock.json"), "utf8"));
  assert.deepEqual(Object.keys(lock.packages).filter((p) => /node_modules\/(three|@react-three\/)/.test(p)), []);
});

test("sheets have no bottom corners and no close button on phones", () => {
  const sheet = readFileSync(join(SRC, "components/ui/sheet.tsx"), "utf8");
  assert.match(sheet, /rounded-b-none/);
  // The X shows only from the desktop breakpoint up.
  assert.match(sheet, /aria-label="Close"[\s\S]*?className="[^"]*\bhidden\b[^"]*\bdesktop:flex\b/);
  // No hand-rolled drawer outside the Sheet and the recovery check-in (which follows the same rules).
  const drawers = CODE.filter((f) => /fixed inset-0[^"]*items-end/.test(readFileSync(f, "utf8"))).map(rel).sort();
  assert.deepEqual(drawers, ["src/components/recovery-checkin.tsx", "src/components/ui/sheet.tsx"]);
});

test("one loading look: the skeleton class, never a pulse", () => {
  const offenders = CODE.filter((f) => /\banimate-pulse\b/.test(readFileSync(f, "utf8"))).map(rel);
  assert.deepEqual(offenders, []);
});

// The install guide draws a phone screen in miniature; its tiny labels are part of the picture.
const TYPE_EXEMPT = new Set(["src/components/install-guide.tsx"]);

/**
 * The type scale in globals.css: 3xs 10 · 2xs 11 · xs 12 · sm 13 · base 15 · md 17 · lg 18 · xl 21 · 2xl 23 · 3xl 26 ·
 * title 28 · 4xl 34 · display 44 · display-lg 52 · display-xl 60 · hero 88. Tailwind's own 5xl to 9xl are off the scale.
 */
test("every font size comes from the type scale", () => {
  const css = readFileSync(join(SRC, "app/globals.css"), "utf8");
  for (const t of ["3xs", "2xs", "xs", "sm", "base", "md", "lg", "xl", "2xl", "3xl", "title", "4xl", "display", "display-lg", "display-xl", "hero"]) {
    assert.match(css, new RegExp(`--text-${t}:\\s*[\\d.]+rem`), `--text-${t} is on the scale`);
  }
  const offenders: string[] = [];
  for (const file of CODE) {
    if (TYPE_EXEMPT.has(rel(file))) continue;
    const text = readFileSync(file, "utf8");
    for (const m of text.matchAll(/(?<![\w-])text-(\[\d[\d.]*(?:px|rem|em)\]|[5-9]xl|xxs)(?![\w-])/g)) offenders.push(`${rel(file)}: ${m[0]}`);
  }
  assert.deepEqual(offenders, []);
});

test("empty states share one pattern: art, a short headline, at most one ember button, no paragraph on phones", () => {
  const empty = readFileSync(join(SRC, "components/ui/empty-state.tsx"), "utf8");
  assert.match(empty, /<Button\b/);
  assert.doesNotMatch(empty, /variant=/, "the action is the primary ember button");
  assert.match(empty, /className="[^"]*\bhidden\b[^"]*\bmd:block\b[^"]*"/, "the body line is hidden on phones");
  assert.match(readFileSync(join(SRC, "components/ui/index.ts"), "utf8"), /EmptyState/);
  const screens = [
    "src/app/dashboard/page.tsx",
    "src/app/workout/page.tsx",
    "src/app/mesocycle/page.tsx",
    "src/components/workout/history-list.tsx",
    "src/components/lifts/lift-list.tsx",
    "src/components/volume-bars.tsx",
    "src/components/settings/landmarks-section.tsx",
    "src/components/session-log-sheet.tsx",
  ];
  assert.deepEqual(screens.filter((f) => !/<EmptyState\b/.test(readFileSync(join(ROOT, f), "utf8"))), []);
  // The hand-rolled versions they replaced: a centered muted line standing in for content.
  const handRolled = CODE.filter((f) => /className="[^"]*\bpy-[68]\b[^"]*\btext-center\b[^"]*\btext-text-muted\b/.test(readFileSync(f, "utf8"))).map(rel);
  assert.deepEqual(handRolled, []);
});

test("sub copy is hidden on phones: step subtitles, settings intros", () => {
  for (const f of ["components/new-mesocycle/step-layout.tsx", "components/settings/settings-row.tsx"]) {
    const text = readFileSync(join(SRC, f), "utf8");
    assert.match(text, /<p className="[^"]*\bhidden\b[^"]*\bmd:block\b[^"]*">\{(subtitle|intro)\}/, f);
  }
});

test("cn keeps a scale size beside a text colour and still resolves two sizes", async () => {
  const { cn } = await import("../src/lib/utils.ts");
  for (const size of ["text-3xs", "text-2xs", "text-md", "text-title", "text-display", "text-display-lg", "text-display-xl", "text-hero"]) {
    assert.equal(cn(size, "text-foreground"), `${size} text-foreground`);
    assert.equal(cn(size, "text-sm"), "text-sm");
  }
});

test("one selected chip look, DESIGN.md's: the shared SELECTED_CHIP class, never a hand-rolled one", async () => {
  const design = readFileSync(join(ROOT, "DESIGN.md"), "utf8");
  const { SELECTED_CHIP } = await import("../src/components/ui/chip.ts");
  assert.ok(design.includes(`**Selected chip**: \`${SELECTED_CHIP}\``), "DESIGN.md documents the class the code uses");
  const offenders = CODE.filter((f) => /bg-white\/\[0\.1[0-9]?\] text-foreground ring-1 ring-inset ring-white\/25|"bg-white\/\[0\.14\] text-foreground/.test(readFileSync(f, "utf8"))).map(rel);
  assert.deepEqual(offenders, []);
  const segmented = readFileSync(join(SRC, "components/ui/segmented.tsx"), "utf8");
  assert.match(segmented, /SELECTED_CHIP|bg-white\/\[0\.12\]/, "the Segmented thumb is the same fill");
});

test("no selected state is a hand-rolled 0.10 or 0.14 fill: a selected branch or a sliding thumb uses SELECTED_CHIP's fill", () => {
  const offenders: string[] = [];
  for (const file of CODE) {
    if (ILLUSTRATIONS.has(rel(file)) || TYPE_EXEMPT.has(rel(file))) continue;
    const text = readFileSync(file, "utf8");
    // The true branch of a selected ternary: `on ? "bg-white/[0.1] ..."`.
    for (const m of text.matchAll(/\?\s*["'`]([^"'`]*)["'`]/g)) {
      if (/(?:^|\s)bg-white\/\[0\.1[04]?\](?:\s|$)/.test(m[1])) offenders.push(`${rel(file)}: ${m[1].trim().slice(0, 60)}`);
    }
    // A sliding selection thumb (a layoutId span).
    for (const m of text.matchAll(/layoutId=[^>]*?className="([^"]*)"/g)) {
      if (/(?:^|\s)bg-white\/\[0\.1[04]?\](?:\s|$)/.test(m[1])) offenders.push(`${rel(file)}: thumb ${m[1].trim().slice(0, 60)}`);
    }
  }
  assert.deepEqual(offenders, []);
});

test("the workout logger's inputs and buttons take the 16px corner; only chips and number dots stay pills", () => {
  const offenders: string[] = [];
  for (const f of ["components/workout/set-row.tsx", "components/workout/rest-timer.tsx"]) {
    const text = readFileSync(join(SRC, f), "utf8");
    for (const m of text.matchAll(/["'`]([^"'`]*)["'`]/g)) {
      const cls = m[1];
      // A 44px tall control (the weight and reps inputs, the Log set ring, the rest timer's buttons) or the set row itself.
      const control = /(?:^|\s)h-11(?:\s|$)/.test(cls) || /(?:^|\s)grid-cols-\[32px/.test(cls);
      // Rest length presets are chips: flex-1 pills in a row.
      const chip = /(?:^|\s)flex-1(?:\s|$)/.test(cls);
      if (control && !chip && /(?:^|\s)rounded-full(?:\s|$)/.test(cls)) offenders.push(`${f}: ${cls.trim().slice(0, 60)}`);
    }
  }
  assert.deepEqual(offenders, []);
});

test("no em dash anywhere in the app's source or public text", () => {
  const publicText = walkAll(join(ROOT, "public")).filter((f) => /\.(json|html|txt|md|xml|webmanifest|js)$/.test(f) && !/\.map$/.test(f));
  const offenders = [...FILES, ...publicText].filter((f) => readFileSync(f, "utf8").includes("—")).map(rel);
  assert.deepEqual(offenders, []);
});

function walkAll(dir: string, out: string[] = []): string[] {
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walkAll(path, out);
    else out.push(path);
  }
  return out;
}

/**
 * User-facing names: a training block is a "plan" on screen (code may say mesocycle or routine). A literal reads as
 * copy when it starts with a capital or ends a sentence; Tailwind's `block` class never does.
 */
test("copy says plan, never block, mesocycle or routine", () => {
  const offenders: string[] = [];
  for (const file of CODE) {
    if (rel(file).startsWith("src/lib/agents/")) continue; // the connector's own wording, owned elsewhere
    const text = readFileSync(file, "utf8");
    for (const m of text.matchAll(/"([^"\n]*)"|`([^`\n]*)`|>([^<>{}=;()"`]+)</g)) {
      const s = (m[1] ?? m[2] ?? m[3]).trim();
      const line = text.slice(text.lastIndexOf("\n", m.index) + 1, text.indexOf("\n", m.index));
      if (/^\s*(\/\*|\*|\/\/)/.test(line)) continue;
      const copy = /^[A-Z]/.test(s) || /[.?!]$/.test(s) || m[3] !== undefined;
      if (!copy || !/\s/.test(s)) continue;
      // Teaching the word itself is fine: "coaches call it a mesocycle".
      const words = s.replace(/call it a mesocycle/g, "");
      if (/(?<![\w:-])(blocks?|mesocycles?|routines?)\b/i.test(words)) offenders.push(`${rel(file)}: ${s.slice(0, 70)}`);
    }
  }
  assert.deepEqual(offenders, []);
});

test("top-level page titles share one step: text-title, normal weight, a 30px Ember icon", () => {
  const pages = ["workout", "mesocycle", "progress", "settings"];
  const offenders: string[] = [];
  for (const p of pages) {
    const text = readFileSync(join(SRC, "app", p, "page.tsx"), "utf8");
    const titles = [...text.matchAll(/<h1 className="([^"]*)">(.*?)<\/h1>/g)];
    if (titles.length === 0) offenders.push(`${p}: no title`);
    for (const [, cls, inner] of titles) {
      if (!/(?:^|\s)text-title(?:\s|$)/.test(cls) || !/(?:^|\s)font-normal(?:\s|$)/.test(cls)) offenders.push(`${p}: ${cls}`);
      if (/<EmberIcon/.test(inner) && !/size=\{30\}/.test(inner)) offenders.push(`${p}: icon ${inner.slice(0, 40)}`);
    }
  }
  assert.deepEqual(offenders, []);
});

test("sub pages use the one SubPage frame: sticky round back, swipe back, same large title", () => {
  const subPages = ["exercises", "streak", "progress/learn", "progress/badges", "settings/advanced"];
  const offenders: string[] = [];
  for (const p of subPages) {
    const text = readFileSync(join(SRC, "app", p, "page.tsx"), "utf8");
    if (!/<SubPage\b/.test(text)) offenders.push(`${p}: no SubPage`);
    if (/<h1\b/.test(text)) offenders.push(`${p}: own h1`);
  }
  // No hand-rolled back links anywhere in the app routes: a ChevronLeft inside a Link is the old pattern.
  for (const file of walk(join(SRC, "app"))) {
    const text = readFileSync(file, "utf8");
    if (/<Link[^>]*>\s*<ChevronLeft/.test(text)) offenders.push(`${file.slice(SRC.length + 1)}: hand-built back link`);
  }
  assert.deepEqual(offenders, []);
});

test("empty states show the ember icon in colour, and Progress's empty cards carry the one ember button", () => {
  const dimmed = CODE.filter((f) => /<EmptyState\b[^>]*art=\{<EmberIcon[^>]*\bdim\b/.test(readFileSync(f, "utf8"))).map(rel);
  assert.deepEqual(dimmed, []);
  for (const f of ["src/components/volume-bars.tsx", "src/components/lifts/lift-list.tsx"]) {
    assert.match(readFileSync(join(ROOT, f), "utf8"), /<EmptyState\b[\s\S]*?\baction=\{\{ label: "[^"]+", onClick/, f);
  }
});

test("QA's phone subtext is hidden below md: plan builder, plan calendar, history sheet, settings hints, landing body", () => {
  const PHONE_HIDDEN = String.raw`className="[^"]*\bhidden\b[^"]*\bmd:(?:block|inline)\b[^"]*"`;
  const cases: [string, RegExp][] = [
    ["components/new-mesocycle/day-card.tsx", new RegExp(`${PHONE_HIDDEN}>\\s*Add a muscle or an exercise`)],
    ["components/new-mesocycle/review-step.tsx", new RegExp(`${PHONE_HIDDEN}>\\s*\\{plural\\(draft\\.durationWeeks - 1`)],
    ["components/new-mesocycle/priorities-step.tsx", new RegExp(`${PHONE_HIDDEN}>\\{desc\\}`)],
    ["components/workout/calendar-grid.tsx", new RegExp(`${PHONE_HIDDEN}>\\s*\\{weeks\\} weeks, last one is the deload`)],
    ["components/workout/overlays.tsx", /description="Tap any day to look at it\. Ticks are done\."\s+subtext\b/],
    ["components/workout/overlays.tsx", /description="Every time you've logged it"\s+subtext\b/],
    ["components/settings/account-section.tsx", /hint="Clearing your browser's data deletes it[^"]*"\s+subtext\b/],
    ["components/agent-connections.tsx", /hint="Connecting an AI needs accounts[^"]*"\s+subtext\b/],
    // Local mode: no hint at all; tapping the row opens the Create account sheet (#62).
    ["components/settings/recovery-section.tsx", /label="Connect Oura"\s+onClick=\{\(\) => setNeedAccount\(true\)\}/],
    // The components behind the `subtext` flag.
    ["components/ui/sheet.tsx", /subtext \? "hidden md:block" : ""/],
    ["components/settings/settings-row.tsx", /subtext \? "hidden md:block" : "block"/],
  ];
  const missing = cases.filter(([f, re]) => !re.test(readFileSync(join(SRC, f), "utf8"))).map(([f, re]) => `${f}: ${String(re).slice(0, 60)}`);
  assert.deepEqual(missing, []);
});

test("button looks come only from the shared Button kit", () => {
  // btn-ember, btn-priority and btn-glass are the kit's fills; screens use <Button> or <LinkButton>.
  const OWNERS = new Set(["src/components/ui/button.tsx", "src/components/landing/primitives.tsx"]);
  const offenders: string[] = [];
  for (const file of CODE) {
    if (OWNERS.has(rel(file))) continue;
    const text = readFileSync(file, "utf8");
    for (const m of text.matchAll(/["'`]([^"'`\n]*)["'`]/g)) {
      if (/(?:^|\s)btn-(?:ember|priority|glass)(?:\s|$)/.test(m[1])) offenders.push(`${rel(file)}: ${m[1].trim().slice(0, 80)}`);
    }
  }
  assert.deepEqual(offenders, []);
});

test("single choices and on/off settings come from the kit: no hand-built radiogroup, radio or switch outside ui", () => {
  // Segmented (2 to 4 options), ChoiceGroup with Chip or RadioTile (more, or tiles) and Switch own these roles.
  // Allowlist a file here only with a one-line reason.
  const ALLOWED = new Map<string, string>();
  const offenders: string[] = [];
  for (const file of CODE) {
    if (rel(file).startsWith("src/components/ui/") || ALLOWED.has(rel(file))) continue;
    const text = readFileSync(file, "utf8");
    for (const m of text.matchAll(/role="(radiogroup|radio|switch)"/g)) offenders.push(`${rel(file)}: role="${m[1]}"`);
  }
  assert.deepEqual(offenders, []);
});
