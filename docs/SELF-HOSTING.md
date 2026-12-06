# Use Myoquant free

Pick how far you want to go. Every option is free; you only pay an AI provider if you choose to add an AI key in step 4.

| | You get | Setup |
| --- | --- | --- |
| [1. myoquant.com, no account](#1-myoquantcom-no-account) | The full app, data kept on your phone | None |
| [2. Your own copy, local-only](#2-your-own-copy-local-only) | The same, on your own address | About 10 minutes |
| [3. Add your own Supabase](#3-add-your-own-supabase-accounts-and-sync) | Accounts, backup and sync between devices | About 30 minutes |
| [4. Add an AI key](#4-add-an-ai-key-weekly-review) | The weekly AI review | About 5 minutes |
| [5. Connect Claude or ChatGPT](#5-connect-claude-or-chatgpt-mcp) | Your AI can read your training and make changes | About 20 minutes |

Your own copy runs on **Cloudflare Pages**, free with no per-deploy charge (500 builds a month on the free plan; it is what myoquant.com uses). Netlify works too. Steps 3 to 5 build on each other; step 2 is all you need to start.

**Install it on your phone** once it's running. It then opens full screen, works offline in the gym, and the browser keeps its data for good.

- **iPhone (Safari):** tap Share (inside the ⋯ menu on newer iPhones), then **Add to Home Screen**, then **Add**.
- **Android (Chrome):** tap the ⋮ menu, then **Install app** (or **Add to Home screen**).

## 1. myoquant.com, no account

1. Open [myoquant.com](https://myoquant.com) on your phone and tap **Start training free**.
2. Tap **Use without an account**.
3. Install it on your phone (above).

Your training stays in the browser on that phone and is never sent anywhere. To back it up later, create an account in **Settings > Account**; what's on the phone moves into it.

> [!WARNING]
> Phone-only data is gone if you clear the browser's data or lose the phone. Export a backup now and then in **Settings > Data**.

## 2. Your own copy, local-only

With no backend settings, Myoquant builds as a local-only app: no accounts, no server, nothing to pay for. You need a free GitHub account. [Fork this repo](https://github.com/Jacknelson6/myoquant/fork), then pick a host.

**Cloudflare (recommended)**

1. On [Cloudflare](https://dash.cloudflare.com): **Workers & Pages > Create > Import a repository**, choose your fork.
2. Keep the project name `myoquant` (it must match `name` in [`wrangler.jsonc`](../wrangler.jsonc)), build command `npm run build`, deploy command `npx wrangler deploy`. Node 22 comes from the repo's `.nvmrc`. Deploy.

The repo's `wrangler.jsonc` serves the built site and forwards `/mcp` (step 5). Prefer a classic Pages project (**Create > Pages > Connect to Git**, output directory `out`)? That works too, using the `functions/` folder instead.

**Netlify (alternative)**

1. In your fork, delete the four `/mcp` and `/.well-known/oauth-protected-resource` blocks at the top of [`netlify.toml`](../netlify.toml) (step 5 brings them back, pointed at your own backend). Keep everything else.
2. On [Netlify](https://app.netlify.com): **Add new site > Import an existing project**, choose your fork, and deploy. The build settings come from `netlify.toml`.

Netlify's current plans charge credits for every production deploy, so a busy fork can run through the free allowance; Cloudflare Pages has no such charge.

Open your new `*.pages.dev` (or `*.netlify.app`) address on your phone and install it. Each person who opens it gets their own private, phone-only data.

## 3. Add your own Supabase (accounts and sync)

A free [Supabase](https://supabase.com) project adds sign-in, backup and sync between your devices. Supabase pauses free projects after about a week with no activity; unpause from its dashboard.

1. Create a Supabase project. From **Settings > API**, copy the **Project URL**, the **anon public key** and the **project ref** (the `abcdefghijklmnopqrst` part of the URL).
2. Apply the database schema from your fork. It includes Row Level Security; keep it on.

   ```bash
   git clone https://github.com/<you>/myoquant.git && cd myoquant
   npx supabase login
   npx supabase link --project-ref <your-project-ref>
   npx supabase db push
   ```

3. In Supabase, **Authentication > URL Configuration**: set **Site URL** to your copy's address and add `https://<your-address>/auth**` to **Redirect URLs**.
4. On your host, add two environment variables, then redeploy (they are baked in at build time):
   - `NEXT_PUBLIC_SUPABASE_URL` = your Project URL
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY` = your anon public key

   Cloudflare: **Settings > Variables and Secrets** (add them for Production). Netlify: **Site configuration > Environment variables**.

5. Two account safety settings live in the dashboard, not in the migrations. Turn both on:
   - **Authentication > Providers > Email (or Attack Protection):** turn on **Leaked password protection**, so sign-up and password changes refuse passwords found in known breaches.
   - **Settings > Database > Connection pooling (Auth server connections):** switch Auth from a fixed number of connections to a **percentage** (10 to 20% suits a small project), so Auth scales with the database size instead of staying at 10.

Notes on what the database advisor (**Advisors > Security / Performance**) may still show after `db push`:

- **RLS enabled, no policy** on `agent_state`, `agent_credentials`, `agent_previews`, `agent_audit`, `weekly_review_attempts`, `wearable_tokens` and `wearable_oauth_states`: intended. Only the service role and the database's own functions reach these tables.
- **Security definer function executable by authenticated** for `agent_epoch`, `agent_grant_oauth`, `agent_list_keys`, `agent_revoke_key`, `delete_my_data` and `get_plan_share`: intended, the app calls them with the signed-in user's session. `get_plan_share` is also callable without an account; it powers public share links and returns only a live link's snapshot.
- **Unused index**: only drop one after it has stayed unused under real traffic for a few weeks.
- The app never uses the GraphQL API. Signed-out visitors have no table access, so nothing shows in its public schema; you can also turn GraphQL off under **Integrations > GraphQL**.

Sign-up now works on your copy, and "Use without an account" is still there for anyone who wants it.

## 4. Add an AI key (weekly review)

The weekly review is a short coach's summary of the week with suggested changes. It needs an AI key from **one** of these services:

| Service | Get a key | Default model |
| --- | --- | --- |
| OpenRouter (many models, one key) | [openrouter.ai/keys](https://openrouter.ai/keys) | `anthropic/claude-haiku-5.5` |
| Anthropic (Claude) | [console.anthropic.com](https://console.anthropic.com/settings/keys) | `claude-haiku-5-5` |
| OpenAI | [platform.openai.com/api-keys](https://platform.openai.com/api-keys) | `gpt-5-mini` |
| Google Gemini | [aistudio.google.com/apikey](https://aistudio.google.com/apikey) | `gemini-2.5-flash` |

**Where the key goes:** [`supabase/functions/.env.example`](../supabase/functions/.env.example). Your key lives in your Supabase project as a secret, never in the app or in git.

1. Copy the template and fill it in (git ignores the `.env` file):

   ```bash
   cp supabase/functions/.env.example supabase/functions/.env
   ```

   Set `MYOQUANT_ALLOWED_ORIGINS` and `MYOQUANT_PUBLIC_MCP_URL` to your address, then remove the `#` in front of **one** key line and paste your key. Optional: `AI_MODEL` picks a different model, `AI_PROVIDER` picks one service when you set several keys.

2. Upload the secrets and deploy the functions:

   ```bash
   npx supabase secrets set --env-file supabase/functions/.env --project-ref <your-project-ref>
   npx supabase functions deploy myoquant-weekly-review --project-ref <your-project-ref>
   npx supabase functions deploy myoquant-note-check --project-ref <your-project-ref>
   ```

Change keys or models any time by editing `.env` and running the `secrets set` line again; no redeploy needed.

The pain check on workout notes (a note like "knee hurt on squats" makes that muscle's next session gentler) runs on OpenRouter only. With another service it simply stays off; nothing else changes.

## 5. Connect Claude or ChatGPT (MCP)

MCP lets Claude, ChatGPT or another AI app read your training and make changes you approve, through your own backend. It needs no AI key from step 4: the AI runs on your own Claude or ChatGPT account. You need step 3 done first.

1. **Turn on the sign-in server for apps.** In Supabase:
   - **Authentication > JWT Keys:** switch to asymmetric signing keys (ES256 or RS256).
   - **Authentication > Providers > Email:** turn on **Secure password change** and **Secure email change**.
   - **Authentication > OAuth Server:** enable it, set the **Authorization Path** to `/oauth/consent`, and turn on dynamic client registration.

   Use the dashboard for these; don't run `supabase config push`.

2. **Deploy the MCP function.** If you skipped step 4, still copy and fill in `supabase/functions/.env` for the two address lines.

   ```bash
   npx supabase secrets set --env-file supabase/functions/.env --project-ref <your-project-ref>
   npx supabase functions deploy myoquant-mcp --project-ref <your-project-ref>
   ```

3. **Point your site's `/mcp` at it.**
   - **Cloudflare:** add `NEXT_PUBLIC_SUPABASE_URL` once more under **Settings > Variables and Secrets** as a runtime variable (step 3 set it for the build). The Worker in [`cloudflare/worker.ts`](../cloudflare/worker.ts) (or `functions/` on a Pages project) then forwards `/mcp` to your project.
   - **Netlify:** put back the four `/mcp` and `/.well-known/oauth-protected-resource` blocks in `netlify.toml` (from this repo), replacing `psawxpjwkokscqgeqbgo` with your project ref in all four. Commit and push.

4. **Check it**, from any computer:

   ```bash
   curl -s https://<your-address>/.well-known/oauth-protected-resource
   ```

   You should see JSON naming `https://<your-project-ref>.supabase.co/auth/v1`.

5. **Connect.** In Claude (**Settings > Connectors > Add custom connector**) or ChatGPT (connectors / developer mode), add `https://<your-address>/mcp`. Sign in on the consent screen and choose what it may do. You'll see it under **Settings > Connected apps** in Myoquant, and **Revoke** cuts it off.

What the AI can do, and how previews and undo work: [`MCP.md`](MCP.md).

## Moving your data

- **Phone to account:** create an account from **Settings > Account** while using the app without one. Signing in to an account that already has training replaces what's on the phone, so export a backup first.
- **Between copies:** export a backup from **Settings > Data** on one copy and import it on the other.

## Custom domain on Cloudflare

To use your own domain (like `myoquant.com`), the domain's DNS must be on Cloudflare: add the site on Cloudflare's free plan, switch the nameservers at your registrar to the two Cloudflare gives you, delete any existing A or CNAME records for the domain (they block the next step), then in your project open **Settings > Domains & Routes** and add the domain. If you use accounts, update the Site URL and Redirect URLs in Supabase (step 3) and `MYOQUANT_ALLOWED_ORIGINS` / `MYOQUANT_PUBLIC_MCP_URL` (step 4) to the new address.

## Run it on your computer

```bash
npm install
npm run dev          # http://localhost:3000, local-only unless .env.local has Supabase settings
```

To try it on your phone, open `http://<your-computer's-IP>:3000` on the same Wi-Fi. Installing to the Home Screen needs HTTPS, so use your deployed copy for that.
