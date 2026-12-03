# Use Myoquant free

Three ways in, from easiest to most control. None of them costs anything.

| | Account | Where your data lives | Syncs between devices | Setup |
| --- | --- | --- | --- | --- |
| [1. Use myoquant.com without an account](#1-use-myoquantcom-without-an-account) | No | Your phone | No | None |
| [2. Host your own copy, local-only](#2-host-your-own-copy-local-only) | No | Your phone | No | About 10 minutes |
| [3. Host your own copy with your own Supabase](#3-host-your-own-copy-with-your-own-supabase) | Yours | Your free Supabase project | Yes | About 30 minutes |

Whichever you pick, add it to your Home Screen. It then opens full screen, works offline in the gym, and the browser keeps its data for good.

- **iPhone (Safari):** tap Share (inside the ⋯ menu on newer iPhones), then **Add to Home Screen**, then **Add**.
- **Android (Chrome):** tap the ⋮ menu, then **Install app** (or **Add to Home screen**).

## 1. Use myoquant.com without an account

1. Open [myoquant.com](https://myoquant.com) on your phone and tap **Start training free**.
2. Tap **Use without an account**.
3. Add it to your Home Screen (above).

Your training is saved in the browser on that phone and is never sent anywhere. You can create an account later in **Settings > Account**; what's on the phone moves into the new account.

> [!WARNING]
> Data that lives only on your phone is gone if you clear the browser's data or lose the phone. Export a backup now and then in **Settings > Data**, and keep the file somewhere safe. Installing to the Home Screen also stops iOS from clearing it when you haven't opened the app for a while.

## 2. Host your own copy, local-only

A build without Supabase settings is a local-only app: no accounts, no backend, nothing to pay for. You need a free GitHub account and a free static host.

**With Netlify (config included):**

1. [Fork this repo](https://github.com/Jacknelson6/myoquant/fork).
2. In your fork, delete the `/mcp` and `/.well-known/oauth-protected-resource` redirect blocks from [`netlify.toml`](../netlify.toml). They point at the official backend, which your copy doesn't use. Keep the rest.
3. On [Netlify](https://app.netlify.com), choose **Add new site > Import an existing project**, pick your fork and deploy. Leave the environment variables empty.
4. Open your new `*.netlify.app` address on your phone and add it to your Home Screen.

**Any other static host** (Cloudflare Pages, Vercel, GitHub Pages and so on) works too: the build command is `npm run build` and the output folder is `out`. The host must serve `/dashboard` from `dashboard.html`; Cloudflare Pages and Vercel do that automatically.

Want to change something first? Run it on your computer:

```bash
git clone https://github.com/<you>/myoquant.git
cd myoquant
npm install
npm run dev          # http://localhost:3000, local-only with no .env.local
```

Open the same address from your phone on the same Wi-Fi (`http://<your-computer's-IP>:3000`) to try it there. Installing to the Home Screen needs HTTPS, so use your deployed copy for that.

## 3. Host your own copy with your own Supabase

Add a free [Supabase](https://supabase.com) project to get accounts, backup and sync between your devices. The free plan is plenty for personal use; note that Supabase pauses free projects after about a week with no activity, and you unpause them from the dashboard.

1. Create a Supabase project. Copy its **Project URL** and **anon public key** from **Settings > API**.
2. Apply the schema from your fork (it includes Row Level Security, keep it on):

   ```bash
   npx supabase link --project-ref <your-project-ref>
   npx supabase db push
   ```

3. In **Authentication > URL Configuration**, set the **Site URL** to your copy's address and add `https://<your-address>/auth**` to **Redirect URLs**, so sign-up emails link back to your copy.
4. On your host, set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY`, then redeploy. They are baked in at build time, so a redeploy is required after any change.

The AI connection (MCP) is optional and needs a few more steps; see [`MCP.md`](MCP.md).

## Moving your data

- **Phone to account:** create an account from **Settings > Account** while using the app without one. Signing in to an account that already has training replaces what's on the phone, so export a backup first.
- **Between copies:** export a backup from **Settings > Data** on one copy and import it on the other.
