// Regenerate the social share card (public/og.png, 1200x630) from the landing
// hero photo, in the monochrome brand. Run: node scripts/generate-og.mjs
import sharp from "sharp";

const W = 1200, H = 630;
const FONT = "Geist, 'Helvetica Neue', Helvetica, Arial, sans-serif";
const bars = [
  [0, 0.42, 140], [1, 0.6, 210], [2, 0.8, 280], [3, 1, 350], [4, 0.2, 96],
].map(([i, o, h]) => `<rect x="${60 + i * 84}" y="${416 - h}" width="56" height="${h}" rx="14" fill="#fff" fill-opacity="${o}"/>`).join("");

const overlay = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
  <defs>
    <linearGradient id="fade" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#0e0f11" stop-opacity="0.96"/>
      <stop offset="0.5" stop-color="#0e0f11" stop-opacity="0.7"/>
      <stop offset="1" stop-color="#0e0f11" stop-opacity="0.05"/>
    </linearGradient>
  </defs>
  <rect width="${W}" height="${H}" fill="url(#fade)"/>
  <g transform="translate(80,78) scale(0.09)">${bars}</g>
  <text x="128" y="112" font-family="${FONT}" font-size="30" font-weight="500" fill="#f4f6f8" letter-spacing="-0.5">myoquant</text>
  <text x="80" y="330" font-family="${FONT}" font-size="76" font-weight="300" fill="#f4f6f8" fill-opacity="0.55" letter-spacing="-2.5">Your personal</text>
  <text x="80" y="415" font-family="${FONT}" font-size="76" font-weight="300" fill="#f4f6f8" letter-spacing="-2.5">hypertrophy coach</text>
  <text x="82" y="500" font-family="${FONT}" font-size="26" font-weight="400" fill="#f4f6f8" fill-opacity="0.7">Plans every block. Coaches every set. Adapts every week.</text>
</svg>`;

await sharp("public/landing/hero.jpg")
  .resize(W, H, { fit: "cover", position: "right" })
  .grayscale()
  .composite([{ input: Buffer.from(overlay) }])
  .png({ compressionLevel: 9 })
  .toFile("public/og.png");
console.log("wrote public/og.png");
