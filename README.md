# Myoquant

**The open-source hypertrophy coach.** Myoquant plans each training block, gives every set its own weight and reps target with a one-line reason, and adjusts your weekly sets to how you actually recover. The rules follow Renaissance Periodization's published research, cited rule by rule.

It's an installable web app (PWA) that works offline in the gym, syncs through Supabase, and can be connected to Claude or ChatGPT over MCP.

- **Every set has a target.** Reps climb until you pass the top of the rep range, then the weight goes up by the smallest real step for your equipment. Sets that would fall out of range go lighter.
- **The plan adapts weekly.** Soreness and performance decide whether a muscle gets more sets, holds, or gets a lighter day. Deloads and lighter days are suggestions you accept.
- **Offline first.** Every save goes into a durable queue and syncs when you're back online.
- **Your AI, your data.** Connect Claude or ChatGPT; every change is previewed before it's applied and can be undone.

Read `GLOSSARY.md` for the vocabulary and `docs/adr/` for the main architecture decisions.

## Setup

```bash
# 1. Install dependencies
npm install

# 2. Configure environment
cp .env.example .env.local
#    then fill in your Supabase URL + anon key

# 3. Run the dev server
npm run dev          # http://localhost:3000
```

### Environment variables

| Variable | Required | Notes |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | yes | Supabase project URL (Settings → API) |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | yes | Supabase anon/public key (Settings → API) |

> ⚠️ This is a **static-export** app, so these values are **inlined at build time**.
> They must be set in the environment that runs `npm run build`, including your deploy
> host, or the app ships with a non-functional placeholder backend (you'll see a
> "Backend not configured" banner).

## Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Dev server (Turbopack) |
| `npm run build` | Production build (**webpack**, required so the PWA service worker is generated) |
| `npm run start` | Serve the built app |
| `npm run lint` | ESLint |

The static site is emitted to `out/`.

## AI agent connections (MCP)

The Supabase-backed MCP lets users read training data and analytics, build mesocycles,
adjust unfinished weeks, log workouts, edit settings, and manage their exercise
library. Changes use preview/apply, revision checks, audit history and safe undo.

Connect with OAuth, no API keys: in Claude or ChatGPT, add a custom connector with the URL
`https://myoquant.com/mcp`, sign in on the consent screen, and choose what it can do
(`data:read` is always included; write and export permissions are off until you tick them). Revoke an app any time in **Settings > Connected apps**.

See [MCP setup, capabilities and the OAuth deploy procedure](docs/MCP.md). The endpoint is a
Supabase Edge Function; the app stays a static PWA. Before connections work, the
owner must enable the Supabase OAuth server (after switching to asymmetric JWT signing
keys), add `https://myoquant.com/auth**` to Auth Redirect URLs, apply the migrations and
deploy the function. Do not run `supabase config push`; it would reset auth settings
such as `site_url`.

## Database

The Supabase schema lives in `supabase/migrations/` as committed SQL (CREATE TABLE + RLS).
Apply it to a project with the Supabase CLI:

```bash
supabase link --project-ref <your-project-ref>
supabase db push
```

Row Level Security must be **on** for every table before pointing a deployed build at
the database: the anon key ships in the client bundle, so client-side filters are not a
security boundary.

## Deploy

Static output in `out/`. Host-agnostic (a `netlify.toml` is included as one option).
Set the Supabase env vars on the host **before** the first build.

## Overhaul plan

See [`docs/OVERHAUL-PLAN.md`](docs/OVERHAUL-PLAN.md) for the phased roadmap and current status.
