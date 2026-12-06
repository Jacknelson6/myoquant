// Makes the smaller copies of every Ember art master (public/{art/icons,badges,levels,xp,myo}/*.webp, 512px) at the
// widths in ART_WIDTHS (src/lib/progress/art-sources.ts), so each image downloads the file nearest its shown size.
// Run after adding or changing art: `node scripts/art-variants.mjs`. Outputs are committed.
import { readdirSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";

const WIDTHS = [64, 128, 256];
const DIRS = ["art/icons", "badges", "levels", "xp", "myo"];
const pub = join(import.meta.dirname, "..", "public");

let made = 0;
for (const dir of DIRS) {
  for (const file of readdirSync(join(pub, dir)).filter((f) => /^[a-z0-9-]+\.webp$/.test(f))) {
    const master = join(pub, dir, file);
    for (const w of WIDTHS) {
      await sharp(master).resize({ width: w, height: w, fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
        .webp({ quality: 82, alphaQuality: 90, effort: 6 })
        .toFile(join(pub, dir, file.replace(/\.webp$/, `.${w}.webp`)));
      made++;
    }
  }
}
console.log(`art variants: ${made} files`);
