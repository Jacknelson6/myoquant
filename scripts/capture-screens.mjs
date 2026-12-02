// Captures the real app screens used on the landing page (public/landing/screens).
// Needs the local QA mock + export server (see scripts/qa) and Playwright's bundled Chromium,
// installed OUTSIDE the repo:  NODE_PATH=/path/to/scratch/pw/node_modules node scripts/capture-screens.mjs
// Never launches Google Chrome.
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

const { chromium } = createRequire(import.meta.url)('playwright');
const BASE = process.env.BASE ?? 'http://127.0.0.1:3129';
const OUT = resolve(process.env.OUT ?? 'public/landing/screens');
mkdirSync(OUT, { recursive: true });

const token = JSON.stringify({
  access_token: 'qa', refresh_token: 'qa', token_type: 'bearer', expires_in: 999999,
  expires_at: Math.floor(Date.now() / 1000) + 999999,
  user: { id: '11111111-1111-4111-8111-111111111111', aud: 'authenticated', role: 'authenticated', email: 'qa@example.test' },
});

const browser = await chromium.launch();

async function page() {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, reducedMotion: 'reduce' });
  await ctx.addInitScript((t) => {
    localStorage.setItem('sb-127-auth-token', t);
    // Hide the dev-only banner if it ever renders.
    const hide = () => document.querySelectorAll('[role="alert"],[role="status"]').forEach((e) => { if (/Backend not configured/i.test(e.textContent ?? '')) e.style.display = 'none'; });
    new MutationObserver(hide).observe(document, { childList: true, subtree: true });
  }, token);
  const p = await ctx.newPage();
  return p;
}
const go = async (p, path) => { await p.goto(BASE + path); await p.waitForTimeout(2200); };
const shot = async (p, name, clip) => { await p.waitForTimeout(700); await p.screenshot({ path: `${OUT}/${name}.png`, ...(clip ? { clip } : {}) }); console.log('saved', name); };

// Screens 1 to 6 share one signed-in session so Progress reflects the workout logged in step 4.
const p = await page();
p.setDefaultTimeout(8000);

// 1. Home
await go(p, '/dashboard');
await shot(p, 'home');
await shot(p, 'crop-coach', { x: 0, y: 470, width: 390, height: 190 });

// 3. Soreness check-in sheet
await go(p, '/dashboard');
await p.getByRole('button', { name: 'Start workout' }).first().click();
await p.waitForTimeout(1200);
await p.getByText('Healed just in time').first().click();
await shot(p, 'checkin');

// 4. Live workout with three sets logged
await p.getByRole('button', { name: 'Start workout' }).last().click();
await p.waitForTimeout(1500);
for (let i = 0; i < 3; i++) {
  await p.getByRole('button', { name: 'Log set' }).first().click({ force: true });
  await p.waitForTimeout(450);
}
await p.waitForTimeout(900);
await shot(p, 'workout');
await shot(p, 'crop-set', { x: 0, y: 90, width: 390, height: 372 });

// Finish the session so Progress has real data.
for (let guard = 0; guard < 40; guard++) {
  const n = await p.evaluate(() => {
    const b = [...document.querySelectorAll('button[aria-label="Log set"]')];
    b.forEach((e) => e.click());
    return b.length;
  });
  if (!n) break;
  await p.waitForTimeout(350);
}
// Answer the post-exercise questions the quick way, then finish. DOM clicks: the sheets re-render as they animate.
const domClick = (page, text) => page.evaluate((t) => {
  const b = [...document.querySelectorAll('button')].find((e) => e.textContent?.trim() === t && !e.disabled);
  b?.click();
  return !!b;
}, text);
for (let i = 0; i < 20; i++) {
  let acted = false;
  for (const name of ['Skip this question', 'None', 'Continue', 'Finish workout', 'See results', 'Skip']) {
    if (await domClick(p, name)) { acted = true; await p.waitForTimeout(600); }
  }
  if (!acted) break;
}
await p.waitForTimeout(1200);
console.log('after finish:', (await p.innerText('body')).replace(/\s+/g, ' ').slice(0, 200));

// 5. Progress, with the session just logged
await domClick(p, 'Save workout');
await p.waitForTimeout(2500);
// 2. Week view: first day done, next day expanded with its coach line
await shot(p, 'week');
await p.getByText('Progress', { exact: true }).last().click({ force: true });
await p.waitForTimeout(2200);
await p.waitForTimeout(2200);
await shot(p, 'progress');

await p.context().close();

// 6. Builder, muscle priorities step
{
  const b = await page();
  b.setDefaultTimeout(8000);
  await go(b, '/mesocycle');
  await b.getByText('Build your own mesocycle').click();
  await b.waitForTimeout(900);
  await b.getByText('Auto-build').click();
  await b.waitForTimeout(900);
  const tap = async (m, n) => {
    for (let i = 0; i < n; i++) {
      await b.evaluate((name) => {
        const el = [...document.querySelectorAll('[role="button"]')].find((e) => e.textContent?.trim().startsWith(name));
        el?.click();
      }, m);
      await b.waitForTimeout(350);
    }
  };
  await tap('Chest', 4); await tap('Back', 3); await tap('Shoulders', 3); await tap('Quads', 2); await tap('Hamstrings', 2); await tap('Biceps', 1); await tap('Triceps', 1);
  await shot(b, 'builder');
  await b.context().close();
}

await browser.close();

// Optimise: PNG to WebP (needs cwebp); keeps each screen well under 250 KB.
try {
  const { execFileSync } = await import('node:child_process');
  const { readdirSync, unlinkSync } = await import('node:fs');
  for (const f of readdirSync(OUT).filter((n) => n.endsWith('.png'))) {
    execFileSync('cwebp', ['-q', '82', '-quiet', `${OUT}/${f}`, '-o', `${OUT}/${f.replace('.png', '.webp')}`]);
    unlinkSync(`${OUT}/${f}`);
  }
} catch (e) { console.log('webp conversion skipped:', e.message); }
