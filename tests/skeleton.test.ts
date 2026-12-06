import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PageSkeleton } from "../src/components/ui/skeleton.tsx";

// A fast load never flashes a skeleton: it stays invisible for a moment, yet holds the page's shape from the first
// frame so content arriving later lands in place instead of pushing things down.

test("the page skeleton waits before it shows and reserves its blocks' space at once", () => {
  const html = renderToStaticMarkup(createElement(PageSkeleton, { title: "w-52", blocks: ["h-[132px]", "h-56"] }));
  assert.match(html, /class="[^"]*\bskeleton-delayed\b/, "fades in after the delay (globals.css)");
  assert.match(html, /h-\[132px\]/); assert.match(html, /h-56/);
  assert.doesNotMatch(html, /display:\s*none|class="[^"]*\b(hidden|invisible)\b/, "hidden by opacity only, so it keeps its space");
});
