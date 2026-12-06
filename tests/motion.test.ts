import assert from "node:assert/strict";
import test from "node:test";
import * as motion from "../src/lib/motion.ts";

// Every shared animation moves only transform and opacity, which the compositor runs without layout or paint,
// so motion never stalls a tap. Framer's MotionConfig reducedMotion="user" (providers.tsx) then drops the
// transforms for lifters who ask for less motion, leaving at most a fade.

const COMPOSITED = new Set(["opacity", "x", "y", "scale", "scaleX", "scaleY", "rotate", "transition", "transitionEnd"]);
const STATE_KEYS = new Set(["initial", "animate", "exit", "whileTap", "whileHover", "hidden", "visible", "enter", "center"]);

function animatedProps(value: unknown, path: string, out: string[]) {
  if (typeof value === "function") { animatedProps(value(1), `${path}()`, out); return; }
  if (!value || typeof value !== "object" || Array.isArray(value)) return;
  for (const [key, inner] of Object.entries(value)) {
    if (STATE_KEYS.has(key)) {
      const target = typeof inner === "function" ? inner(1) : inner;
      if (target && typeof target === "object") for (const prop of Object.keys(target)) out.push(`${path}.${key}.${prop}`);
    } else if (key !== "transition" && typeof inner === "object") animatedProps(inner, `${path}.${key}`, out);
  }
}

test("the shared motion set animates only transform and opacity", () => {
  const props: string[] = [];
  for (const [name, value] of Object.entries(motion)) animatedProps(value, name, props);
  assert.ok(props.length > 10, "the walk found the presets");
  const layout = props.filter(p => !COMPOSITED.has(p.split(".").at(-1)!));
  assert.deepEqual(layout, [], "no width, height or other layout properties");
});

test("a bar fill is a full-width bar slid in from the left, clamped to the track", () => {
  assert.deepEqual(motion.barFill(0), { x: "-100%" });
  assert.deepEqual(motion.barFill(0.25), { x: "-75%" });
  assert.deepEqual(motion.barFill(1), { x: "0%" });
  assert.deepEqual(motion.barFill(1.6), { x: "0%" });
  assert.deepEqual(motion.barFill(-1), { x: "-100%" });
  assert.deepEqual(motion.barFill(Number.NaN), { x: "-100%" });
});
