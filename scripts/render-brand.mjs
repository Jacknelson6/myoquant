// Render the brand banner (scripts/brand/banner.html) into the README banner
// (.github/readme-banner.png, 1280x640 @2x, rounded) and the social share card
// (public/og.png, 1200x630, full-bleed). Uses the real app screens in
// public/landing/screens and the Ramp mark. Needs Playwright's bundled Chromium,
// installed OUTSIDE the repo:  NODE_PATH=/path/to/scratch/pw/node_modules node scripts/render-brand.mjs
// Never launches Google Chrome.
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const { chromium } = createRequire(import.meta.url)('playwright');
const page = pathToFileURL(resolve('scripts/brand/banner.html')).href;
const browser = await chromium.launch();

async function shot(url, viewport, scale, path, transparent) {
  const p = await browser.newPage({ viewport, deviceScaleFactor: scale });
  await p.goto(url, { waitUntil: 'networkidle' });
  await p.evaluate(() => document.fonts.ready);
  await p.screenshot({ path, omitBackground: transparent, clip: { x: 0, y: 0, ...viewport } });
  await p.close();
  console.log('wrote', path);
}

await shot(page, { width: 1280, height: 640 }, 2, '.github/readme-banner.png', true);
await shot(`${page}?og`, { width: 1280, height: 672 }, 1200 / 1280, 'public/og.png', false);
await browser.close();
