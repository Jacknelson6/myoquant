// Regenerate PWA / homescreen icons from the Myoquant brand mark ("The Ramp":
// four ascending mesocycle volume bars + a muted deload bar, monochrome).
// Run: node scripts/generate-icons.mjs   (sharp ships with Next.js)
//
// Outputs:
//   public/apple-touch-icon.png       180x180  opaque, full-bleed (iOS masks it)
//   public/icon-192x192.png           192x192  rounded tile      (manifest "any")
//   public/icon-512x512.png           512x512  rounded tile      (manifest "any")
//   public/icon-maskable-512x512.png  512x512  opaque, padded    (Android "maskable")
//   src/app/icon.png                  64x64    favicon (Next app-router convention)
import sharp from "sharp";

// Monochrome ramp: bars brighten toward the peak week, the deload stays dim.
const BARS = `
  <rect x="60"  y="276" width="56" height="140" rx="14" fill="#ffffff" fill-opacity="0.42"/>
  <rect x="144" y="206" width="56" height="210" rx="14" fill="#ffffff" fill-opacity="0.6"/>
  <rect x="228" y="136" width="56" height="280" rx="14" fill="#ffffff" fill-opacity="0.8"/>
  <rect x="312" y="66"  width="56" height="350" rx="14" fill="#ffffff"/>
  <rect x="396" y="320" width="56" height="96"  rx="14" fill="#ffffff" fill-opacity="0.2"/>`;

// Liquid-glass tile: charcoal with a soft top-left light and a hairline rim.
const DEFS = `<defs>
  <linearGradient id="tile" x1="0" y1="0" x2="0.6" y2="1">
    <stop offset="0" stop-color="#2c2e33"/><stop offset="0.55" stop-color="#16171a"/><stop offset="1" stop-color="#0e0f11"/>
  </linearGradient>
  <radialGradient id="glow" cx="0.22" cy="0.08" r="0.75">
    <stop offset="0" stop-color="#ffffff" stop-opacity="0.12"/><stop offset="1" stop-color="#ffffff" stop-opacity="0"/>
  </radialGradient>
</defs>`;

// Full-bleed opaque square — no rounded corners/transparency (iOS + maskable).
const OPAQUE = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">${DEFS}
  <rect width="512" height="512" fill="url(#tile)"/><rect width="512" height="512" fill="url(#glow)"/>${BARS}
</svg>`;

// Rounded tile for manifest "any" (transparent corners, reads as an app icon).
const ROUNDED = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">${DEFS}
  <rect width="512" height="512" rx="112" fill="url(#tile)"/><rect width="512" height="512" rx="112" fill="url(#glow)"/>
  <rect x="1.5" y="1.5" width="509" height="509" rx="110.5" fill="none" stroke="#ffffff" stroke-opacity="0.12" stroke-width="3"/>${BARS}
</svg>`;

// Maskable: content inside the 80% safe zone (scale bars toward center).
const MASKABLE = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">${DEFS}
  <rect width="512" height="512" fill="url(#tile)"/><rect width="512" height="512" fill="url(#glow)"/>
  <g transform="translate(51.2,51.2) scale(0.8)">${BARS}</g>
</svg>`;

async function png(svg, size, out, flatten = false) {
  let pipe = sharp(Buffer.from(svg)).resize(size, size);
  if (flatten) pipe = pipe.flatten({ background: "#0e0f11" });
  await pipe.png().toFile(out);
  console.log("wrote", out);
}

await png(OPAQUE, 180, "public/apple-touch-icon.png", true);
await png(ROUNDED, 192, "public/icon-192x192.png");
await png(ROUNDED, 512, "public/icon-512x512.png");
await png(MASKABLE, 512, "public/icon-maskable-512x512.png", true);
await png(ROUNDED, 64, "src/app/icon.png");

// Keep public/icon.svg (browser favicon) in sync with the rounded tile.
import { writeFileSync } from "node:fs";
writeFileSync("public/icon.svg", ROUNDED.trim() + "\n");
console.log("wrote public/icon.svg");
