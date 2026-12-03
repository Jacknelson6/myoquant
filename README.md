<div align="center">

<a href="https://myoquant.com">
  <img src=".github/readme-banner.png" alt="Myoquant, the open-source hypertrophy coach: the app on three iPhones beside the Myoquant logo" width="100%" />
</a>

<h1>Myoquant</h1>

<p>
  <a href="https://myoquant.com"><img alt="Website" src="https://img.shields.io/badge/website-myoquant.com-22252b?style=flat-square&labelColor=131417" /></a>
  <a href="LICENSE"><img alt="MIT License" src="https://img.shields.io/badge/license-MIT-22252b?style=flat-square&labelColor=131417" /></a>
  <img alt="Next.js 16" src="https://img.shields.io/badge/Next.js-16-22252b?style=flat-square&logo=nextdotjs&logoColor=white&labelColor=131417" />
  <img alt="Supabase" src="https://img.shields.io/badge/Supabase-backend-22252b?style=flat-square&logo=supabase&logoColor=white&labelColor=131417" />
  <img alt="Installable PWA" src="https://img.shields.io/badge/PWA-offline_first-22252b?style=flat-square&logo=pwa&logoColor=white&labelColor=131417" />
  <img alt="MCP" src="https://img.shields.io/badge/MCP-Claude_%7C_ChatGPT-22252b?style=flat-square&labelColor=131417" />
</p>

<p>
  <a href="https://myoquant.com"><strong>Start training free</strong></a>
  &nbsp;·&nbsp;
  <a href="docs/SELF-HOSTING.md">Use it free, no account</a>
  &nbsp;·&nbsp;
  <a href="#run-it-yourself">Run it yourself</a>
  &nbsp;·&nbsp;
  <a href="#bring-your-own-ai">Bring your own AI</a>
  &nbsp;·&nbsp;
  <a href="docs/adr">Architecture</a>
</p>

</div>

<br />

## Why Myoquant

Most lifting apps are a notebook. Myoquant is a coach: it builds the whole training block, tells you what to lift on every set and why, and changes next week based on how you actually recovered. The rules follow Renaissance Periodization's published hypertrophy research.

- **Every set has a target.** Each set gets its own weight and reps, with a one-line reason in plain English. Reps climb until you pass the top of the range, then the weight goes up by the smallest real step for your equipment.
- **The plan adapts weekly.** Soreness and performance decide whether a muscle gets more sets, holds, or gets a lighter day. Deloads and lighter days are suggestions you accept, never silent changes.
- **No account needed.** Use it without signing up and your training stays on your phone. Install it from your phone's browser and it works offline; with an account, every save queues and syncs when you're back online.
- **Bring your own AI.** Connect Claude or ChatGPT over MCP. It can build your next block or log a workout, and you preview every change before it's applied.

## How it works

1. **Build your mesocycle.** Sort muscles into Emphasize, Grow, Train or Maintain and pick your training days. Myoquant builds the block, or you build it by hand.
2. **Check in before you train.** Tell it when each muscle stopped feeling sore. That one tap decides whether you add sets this week.
3. **Log your sets.** Every set shows a target and a coach line. Tap to log it and the rest timer starts on its own.
4. **Watch it adapt.** See sets per muscle and your new bests. Next week's sets move up or hold based on how you recovered.

## Bring your own AI

Myoquant ships an MCP server, so Claude, ChatGPT or any MCP client can read your training data and make real changes for you. No API keys: you sign in with OAuth and choose what each app can do.

```text
https://myoquant.com/mcp
```

- **Your data stays yours.** `data:read` is always included; write and export permissions are off until you tick them. Revoke an app any time in **Settings > Connected apps**.
- **Every change is previewed.** Agents propose a change, you see the exact diff, then it's applied.
- **Undo what it changed.** Reverse an applied change, as long as nothing newer has been saved.

Setup, capabilities and the OAuth deploy procedure are in [`docs/MCP.md`](docs/MCP.md).

## Run it yourself

The quickest free options are in [`docs/SELF-HOSTING.md`](docs/SELF-HOSTING.md): your own copy on Cloudflare Pages (or Netlify) with no backend at all, then optionally your own Supabase for sync, an AI key from OpenRouter, Anthropic, OpenAI or Gemini for the weekly review, and your own MCP connection.

To develop, you need Node 20+. A [Supabase](https://supabase.com) project is optional: without one the app runs local-only, with data kept in the browser.

```bash
git clone https://github.com/Jacknelson6/myoquant.git
cd myoquant
npm install
cp .env.example .env.local   # optional: your Supabase URL and anon key
npm run dev                  # http://localhost:3000
```

| Variable | Required | Where to find it |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | for accounts and sync | Supabase project URL (Settings > API) |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | for accounts and sync | Supabase anon/public key (Settings > API) |

> [!IMPORTANT]
> Myoquant is a **static export**, so these values are inlined at build time. Set them wherever `npm run build` runs, including your deploy host. A build without them is a local-only app: no sign-in, data stays in each browser.

### Database

The schema lives in [`supabase/migrations/`](supabase/migrations) as committed SQL with Row Level Security. Apply it with the Supabase CLI:

```bash
supabase link --project-ref <your-project-ref>
supabase db push
```

> [!WARNING]
> Keep RLS **on** for every table. The anon key ships in the client bundle, so client-side filters are not a security boundary.

### Deploy

`npm run build` writes a static site to `out/`. myoquant.com runs on **Cloudflare** (free, no per-deploy cost): build command `npm run build`, deploy command `npx wrangler deploy`; [`wrangler.jsonc`](wrangler.jsonc) serves `out/` and [`cloudflare/worker.ts`](cloudflare/worker.ts) forwards `/mcp` to your Supabase project (a Pages project uses [`functions/`](functions) instead). A [`netlify.toml`](netlify.toml) is kept for Netlify. Set the Supabase variables on the host before the first build. The MCP endpoint is a Supabase Edge Function in [`supabase/functions/`](supabase/functions); see [`docs/MCP.md`](docs/MCP.md) to deploy it.

### Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Dev server (Turbopack) |
| `npm run build` | Production build (webpack, needed for the PWA service worker) |
| `npm run start` | Serve the built app |
| `npm run lint` | ESLint |
| `npm run typecheck` | TypeScript, no emit |
| `npm run test:mcp` | Engine, sync and MCP test suite |

## Make it yours

Fork it, change the UI, adjust the training rules, self-host it. Good places to start:

- [`src/lib/training/engine/`](src/lib/training/engine) holds the coaching rules: per-set progression, weekly volume and session building.
- [`GLOSSARY.md`](GLOSSARY.md) defines the vocabulary (mesocycle, MEV, MRV, reps in reserve and the rest).
- [`docs/adr/`](docs/adr) records the main architecture decisions.
- [`DESIGN.md`](DESIGN.md) documents the visual system.

Issues and pull requests are welcome. Run `npm run lint`, `npm run typecheck` and `npm run test:mcp` before opening one.

## License

[MIT](LICENSE) © 2026 Jack Nelson. Myoquant is an independent project and is not affiliated with Renaissance Periodization.
