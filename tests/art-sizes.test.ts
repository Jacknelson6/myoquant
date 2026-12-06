import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import sharp from "sharp";
import { ART_WIDTHS, artSources, artVariant } from "../src/lib/progress/art-sources.ts";

// Ember art is drawn at many sizes (a 24px icon, a 176px badge) from 512px masters. Each image asks for the file
// nearest its shown size at 1x and 2x, so a small icon never downloads the master.

test("an image asks for the smallest file that covers its shown size, at 1x and 2x", () => {
  assert.deepEqual(artSources("/badges/streak-gold.webp", 40), {
    src: "/badges/streak-gold.64.webp", srcSet: "/badges/streak-gold.64.webp 1x, /badges/streak-gold.128.webp 2x",
  });
  assert.deepEqual(artSources("/art/icons/home.webp", 24), { src: "/art/icons/home.64.webp", srcSet: "/art/icons/home.64.webp 1x" },
    "a tiny icon needs one small file for both densities");
  assert.deepEqual(artSources("/badges/streak-gold.webp", 176), {
    src: "/badges/streak-gold.256.webp", srcSet: "/badges/streak-gold.256.webp 1x, /badges/streak-gold.webp 2x",
  }, "past the largest variant, 2x uses the master");
  assert.deepEqual(artSources("/levels/shield-gold.webp", 600).srcSet, "/levels/shield-gold.webp 1x");
});

test("every art master has each smaller variant on disk at its width", async () => {
  const pub = join(import.meta.dirname, "..", "public");
  const dirs = ["art/icons", "badges", "levels", "xp", "myo"];
  let checked = 0;
  for (const dir of dirs) {
    const masters = readdirSync(join(pub, dir)).filter(f => /^[a-z0-9-]+\.webp$/.test(f));
    assert.ok(masters.length > 0, `${dir} has art`);
    for (const f of masters) {
      for (const w of ART_WIDTHS) {
        const path = join(pub, artVariant(`/${dir}/${f}`, w));
        const meta = await sharp(path).metadata();
        assert.equal(meta.width, w, `${path} is ${w}px wide`);
        checked++;
      }
    }
  }
  assert.ok(checked > 200);
});
