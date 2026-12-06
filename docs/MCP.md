# Myoquant MCP

Myoquant exposes a private, user-scoped MCP endpoint from a **Supabase Edge Function**. Supabase Auth identifies the person approving an OAuth connection; Supabase Postgres stores credentials, training data, previews, revisions, and audit history. No separate application server or database is required.

The app remains a static Next.js PWA. The shared training contract and MCP domain code live in `src/lib/training/` and `src/lib/agents/`. The Edge Function imports these files directly.

## Connect an agent

Myoquant's MCP server uses OAuth 2.1 with PKCE and dynamic client registration, provided by Supabase Auth. There are no API keys, and any MCP client that supports remote servers with OAuth can connect: it registers itself, sends you to the consent screen, and gets its own revocable grant.

| Client | How to add it |
| --- | --- |
| Claude (web, desktop, mobile) | Settings > Connectors > Add custom connector, URL `https://myoquant.com/mcp` |
| Claude Code | `claude mcp add --transport http myoquant https://myoquant.com/mcp`, then run `/mcp` and choose Authenticate |
| Codex CLI | `codex mcp add myoquant --url https://myoquant.com/mcp`, then `codex mcp login myoquant` |
| ChatGPT | Settings > Connectors (developer mode) > Create, URL `https://myoquant.com/mcp`, authentication OAuth |
| Cursor, VS Code, other MCP clients | Add a remote (Streamable HTTP) server with URL `https://myoquant.com/mcp`; the client handles OAuth |

1. The client sends you to Myoquant's consent screen at `/oauth/consent`. Sign in if asked.
2. Choose what the app can do. `data:read` is always included; write and export permissions are off by default: `plans:write`, `workouts:write`, `settings:write`, `library:write`, `data:export`.
3. Approve. The approval is stored as a grant for that app.

These permissions are chosen on the consent screen, not requested as OAuth scopes. Supabase Auth only accepts its own scopes, so the protected resource metadata advertises `openid` and `offline_access` only; advertising Myoquant's permission names there made every client fail with "unsupported scope".

To revoke access, open **Settings > Connected apps** and press **Revoke** next to the app. The next request from that app is rejected.

The public URL is proxied to the Supabase Edge Function by Cloudflare Pages Functions (`functions/`, using `cloudflare/mcp-proxy.ts`; `netlify.toml` has the same rules for Netlify). Both `/mcp` and `/mcp/` forward requests without a browser redirect. Discovery metadata is served at `https://myoquant.com/.well-known/oauth-protected-resource`; an unauthenticated request receives HTTP 401 with a `WWW-Authenticate` challenge pointing to it. Myoquant deliberately does not serve `/.well-known/oauth-authorization-server` on its own domain: the authorization server is Supabase Auth, whose issuer is `https://<ref>.supabase.co/auth/v1`, and a copy proxied onto myoquant.com would advertise an issuer that does not match the URL it came from, which strict clients reject. Clients find the authorization server through the protected resource metadata instead.

Supported transport: **Streamable HTTP**, stateless JSON responses. Every request verifies the access token against the Supabase JWKS, requires a `client_id` claim (a normal app session token is rejected), and revalidates the grant, expiry, revocation and rate allowance. API keys and the local bridge script no longer exist; old key rows are revoked.

## Tool coverage

| Tools | Purpose | Permission |
| --- | --- | --- |
| `get_profile` | Profile, goals, units, landmarks, granted scopes | `data:read` |
| `list_mesocycles`, `get_mesocycle` | Blocks, completion, effective targets for a week, the engine's per-set targets and reasons, the week's sets per muscle against the plan, recovery weeks and proposals | `data:read` |
| `list_routines`, `get_routine` | Deprecated aliases of `list_mesocycles` and `get_mesocycle` (same input and output) | `data:read` |
| `get_workout_history`, `get_analytics` | Logged sets, performance, estimated 1RM, weighted muscle volume, feedback, and the RP engine's state for the active block (`engine`) | `data:read` |
| `get_progress` | Streak (current, longest, week dots, passes) and XP (total, level, progress to next, XP by source), computed by the same progress engine as the app. Read-only: progress is derived from history and cannot be written | `data:read` |
| `search_exercises`, `list_splits`, `get_preferences` | Built-in/personal exercise catalogs, split templates and favorites | `data:read` |
| `get_active_workout` | Current session, sets with their engine targets, reasons, reps left, week, feedback, and the owning block's week sets and proposals | `data:read` |
| `preview_change` | Validate a typed operation and return an exact diff | Operation's write scope |
| `apply_change` | Atomically apply an authorized preview | Preview's write scope |
| `list_changes`, `preview_undo` | Audit receipts and safe undo previews | Read / original write scope |
| `export_data` | Revision-consistent, paginated export of all synced sections | `data:export` |

Every grant receives `data:read`. Additional permissions are chosen on the consent screen. Write and export tools are hidden from read-only grants. Scope checks are repeated inside Supabase transactions.

`preview_change.change` accepts these actions:

| Scope | Actions |
| --- | --- |
| `plans:write` | `create_mesocycle`, `set_mesocycle_active`, `edit_week`, `rename_routine`, `delete_unused_routine` (deprecated aliases: `create_routine`, `set_routine_active`) |
| `workouts:write` | `start_workout`, `log_set`, `edit_active_workout`, `set_workout_feedback`, `set_exercise_feedback`, `finish_workout`, `cancel_workout` |
| `settings:write` | `update_settings` |
| `library:write` | `set_favorite`, `save_custom_exercise`, `remove_custom_exercise`, `save_custom_split`, `remove_custom_split` |

A mesocycle is a training block. The routine names are kept so existing agents keep working; they run the same handlers and validation.

## One session lifecycle (app and MCP)

The app and the MCP share one pure lifecycle (`src/lib/training/lifecycle.ts`), so an agent-run session follows the same RP engine as the app (`src/lib/training/engine/`):

- **Start** (`start_workout`): the first start of week 2 or later decides that week's sets per muscle once (`adaptiveSets`, `decidedWeeks`), from the soreness check-in (a skipped check-in counts as healed a while ago) and last week's performance or week 1 stimulus check. Then it builds the session: each set gets a weight and reps `target`, each exercise a `targetRIR` (reps left in the tank) and a plain-English `targetReason`.
- **Log** (`log_set`, `set_exercise_feedback`): `log_set` takes an optional `repsInReserve` (0-4), the reps left after the exercise's last set. `set_exercise_feedback` takes any of joint `feedback`, `repsInReserve`, and, in week 1, `stimulus` (`challenge` and `pump`, each 0-3). The engine reads these to decide next week.
- **Finish** (`finish_workout`): the record goes to the workout's own block (`mesocycleId`) and its `targetWeek`, never a count of past sessions, even when another block is active.
- Plan exercises (`create_mesocycle`, `edit_week`, `edit_active_workout`) accept optional `repRange` ({min, max}), `loadStep` (weight increment in the user's unit) and `targetRIR`.

The server also exposes `myoquant://guide` and the `weekly-review` and `build-routine` prompts. MCP discovery returns the complete JSON input schemas, constraints and descriptions.

## Safe weekly adjustments

Read the profile, mesocycle, performance and feedback first. `get_mesocycle` returns stable workout IDs and the effective targets for the requested week. Pass those IDs and targets into `edit_week`, changing only the unfinished work.

For example, an agent can reduce next week's pressing sets or swap an exercise while keeping the same scheduled workout slots. It cannot rewrite past weeks, completed slots, block duration, the split's day count, or the deload's place in the block. Completed history never supplies editable plan targets.

- Week overrides live in `mesocycles.week_workouts`, separate from the base routine and completed history. They apply only to their named week.
- The current week is the first week with an unfinished scheduled slot. Out-of-order records do not advance the block incorrectly.
- The final week retains the shared 8 RIR deload policy. Starting a deload halves sets, rounds up to at least one set, and reduces reps. Agent edits can reduce existing deload targets but cannot add exercises, sets, reps or load.
- Week edits enforce the user's MRV using direct sets plus 0.5 credit for secondary muscles, and flag work above MAV. The volume progression chart stays the original block reference ramp.
- Week overrides are the baseline for their week: the app's adaptive engine treats each overridden exercise's sets as that week's target and adjusts from there using the day's soreness check-in, recent performance and joint feel (for example, backing off a set when the muscle is still sore). Completing a session records its actual sets separately.
- An in-progress workout blocks routine switching and week edits. A second routine is created inactive; switching blocks requires explicitly ending the current routine first.
- Trained routines can be ended, but only unused inactive routines can be deleted. Referenced custom exercises cannot be removed or have muscle assignments changed.

### Preview, apply, retry and undo

`preview_change` saves a 15-minute preview in Supabase and returns its ID, base revision, summary, exact diff and warnings. It does not modify training data. `apply_change` requires `confirmed: true`, meaning the agent has checked the exact change against the user's authorization. The client should use its normal tool approval controls; this is not a separate human approval screen in Myoquant.

Every app mutation increments the user's data revision. Apply locks that user's transaction, revalidates the credential and required scope, checks the preview revision, applies all changed rows, advances the agent epoch, and records an audit receipt in one transaction.

Use a unique 8 to 128 character idempotency key for each apply. After a network timeout, retry the **same preview and same key**. Supabase returns the original receipt. A reused key with another preview fails. If data changed after a preview, make a new preview from a fresh read.

Undo creates another preview of the inverse patch. It works only if no newer user or agent data has been written. Completing a workout cannot be undone through MCP because completed history is immutable.

## Offline and multi-device behavior

Agents see synced Supabase data only. The endpoint never implies that offline device work has already uploaded.

The PWA stores the last hydrated agent epoch with its IndexedDB data. Each mutation captures that epoch before any deferred authentication or upload. Supabase rejects stale epochs, including requests from older installed PWA versions that do not send the header. Pending workout timers are cancelled before hydration.

App refresh uses the authenticated `app_read_state()` RPC to read the profile, routines, preferences and epoch from one database snapshot. The RPC accepts no owner parameter and retains row-level security. The client checks its returned owner against the current account before applying data, and retries an interrupted response once. Deploy the app snapshot migration before deploying a frontend that uses it.

If new agent data conflicts with local workout data, the app preserves the local state and offers **Save local backup and refresh**. That action downloads the local data, including any active session, before loading cloud state. The user can review the backup and restore it using the existing import flow, which replaces data and requires confirmation. Focus and reconnect events check for agent changes; there is no polling interval.

## Boundaries

- Account sign-in/sign-out, password changes and connection approval or revocation remain user actions in the app. Agent tools cannot approve more access or change their own scopes.
- Bulk backup replacement and editing or erasing completed history are not exposed through MCP. Exports are paginated sections with a common revision, not a single app-import file.
- Existing records do not reliably record their original weight unit. Agents can choose units before loads are stored, but cannot relabel historical loads between kg and lbs. The app's pre-existing weight-unit behavior is unchanged.
- Logged sets match the app: a completed set with zero load is treated as a skip. Estimated 1RM matches the app's capped Epley/Brzycki calculation. Per-exercise analytics returns the most recent 50 session points and explicitly reports truncation; complete history is paginated separately.
- Routine creation accepts 3 to 12 weeks, 1 to 7 days and up to 20 exercises per workout. Requests are capped at 1 MB, changes/results at approximately 2 MB, active grants at 20 per user, pending previews at 100 per user, and HTTP requests at 120 per grant per minute.

## Deploy to Supabase

Deploy only after the release is approved. **Only steps 3 to 5 (URL configuration, the migrations, and the secrets plus all three functions) must be live before merging to `main`**, because merging triggers the Cloudflare Pages app deploy (step 6), and the new app expects the migrations and the functions to exist. Enabling the OAuth server (step 2) waits until the staging probe passes. The app can ship while the OAuth server is off: **Settings > Connected apps** simply stays empty until it is enabled. The following changes have been prepared locally; a successful local test is not evidence that a hosted project has been migrated or deployed. These steps change the live project: do them in this order and confirm each with the project owner.

1. **Dashboard: asymmetric JWT signing keys (owner only).** Authentication > JWT Keys: switch to asymmetric signing keys (ES256 or RS256). Do this **before** enabling the OAuth server.
2. **Dashboard: enable the OAuth Server (owner only).** First, under Authentication > Providers > Email (or Authentication > Settings), turn on **Secure password change** (requires recent reauthentication) and **Secure email change** (confirms both addresses). OAuth access tokens are ordinary Supabase Auth JWTs, so without these settings a connected app could call the Auth API with its token to change the account password or email. Then, only after the staging probe below has passed, under Authentication > OAuth Server: enable it, set the Authorization Path to `/oauth/consent`, and turn dynamic client registration on. Do **not** run `supabase config push`: `supabase/config.toml` has no full `[auth]` section, so pushing would reset settings such as `site_url`. Use the dashboard instead.

   **Mandatory staging probe before production.** On a staging project configured the same way, connect a real client through the consent screen and capture its OAuth access token (not an app session token). Then run both probes, one bounded call each:

   ```bash
   APIKEY_HEADER="apikey: $STAGING_ANON_KEY"
   AUTH_HEADER="Authorization: Bearer $OAUTH_ACCESS_TOKEN"   # the token from step above
   curl -s -X PUT "https://STAGING_REF.supabase.co/auth/v1/user" \
     -H "$APIKEY_HEADER" -H "$AUTH_HEADER" \
     -H "content-type: application/json" -d '{"data":{"probe":1}}'
   curl -s -X PUT "https://STAGING_REF.supabase.co/auth/v1/user" \
     -H "$APIKEY_HEADER" -H "$AUTH_HEADER" \
     -H "content-type: application/json" -d '{"password":"a-new-probe-password"}'
   ```

   Both must fail. **If either succeeds, stop the rollout**: do not enable the OAuth server in production. This cannot be verified offline; local tests do not cover Supabase Auth's own endpoints. The mitigation path is either a Custom Access Token Hook that issues OAuth tokens with a distinct role or audience (so Supabase Auth and PostgREST reject them as user sessions, while the MCP function checks for that audience), or disabling dynamic client registration and allowing only vetted clients. Neither is implemented in this release.
3. **Dashboard: URLs (owner only).** Authentication > URL Configuration: set Site URL to `https://myoquant.com` and add `https://myoquant.com/auth**` to Redirect URLs.
4. **Apply the migrations.** Verify the intended project and back up the database through the normal Supabase process, then inspect and apply only the additive MCP migrations with the helper (not bare `db push`):

   ```bash
   bash scripts/deploy-mcp-database.sh PROJECT_REF
   bash scripts/deploy-mcp-database.sh PROJECT_REF --apply
   ```

   The helper requires Supabase CLI authentication (or `SUPABASE_ACCESS_TOKEN`). It fetches the project's recorded migrations into a temporary directory and appends all seven release migrations: `20260909000000_agent_mcp.sql`, `20260910000000_app_cloud_snapshot.sql`, `20261116200000_agent_oauth.sql`, `20261116210000_oauth_token_guards.sql`, `20261116300000_weekly_reviews.sql`, `20261116310000_weekly_review_attempts.sql` and `20261116320000_note_check_attempts.sql` (migration 7, which tags the attempt ledger by kind and adds `claim_note_check()`, capped at 30 note checks per user per rolling 24 hours). This preserves the hosted baseline history, which differs from the repository's original baseline files. Do not mark hosted migrations reverted or rerun a schema reset to resolve that difference. For a brand-new project, initialize the baseline schema and active-workout migration first. The OAuth migration revokes all legacy API keys.
5. **Set the function secrets and deploy all three functions.** `MYOQUANT_ALLOWED_ORIGINS` is shared by all three functions: the weekly review and note check functions are called from the app in the browser, and browser-based MCP clients need their exact origins listed too (native clients do not send an Origin header). From the repository root:

   ```bash
   supabase secrets set MYOQUANT_ALLOWED_ORIGINS=https://myoquant.com --project-ref PROJECT_REF
   supabase secrets set MYOQUANT_PUBLIC_MCP_URL=https://myoquant.com/mcp --project-ref PROJECT_REF
   supabase secrets set OPENROUTER_API_KEY=... --project-ref PROJECT_REF
   supabase functions deploy myoquant-mcp --project-ref PROJECT_REF
   supabase functions deploy myoquant-weekly-review --project-ref PROJECT_REF
   supabase functions deploy myoquant-note-check --project-ref PROJECT_REF
   ```

   Instead of `OPENROUTER_API_KEY`, the weekly review also accepts `ANTHROPIC_API_KEY`, `OPENAI_API_KEY` or `GEMINI_API_KEY` (the first present wins; `AI_PROVIDER` and `AI_MODEL` override). `supabase/functions/.env.example` lists them all for `supabase secrets set --env-file`; see [`SELF-HOSTING.md`](SELF-HOSTING.md). The note check runs on OpenRouter only and stays off without that key.

   The weekly review calls Claude through OpenRouter with a server-side key only. The default model is `anthropic/claude-haiku-5.5` (about $0.10 per million input tokens and $0.50 per million output tokens) with no fallback. Optional secrets `OPENROUTER_MODEL` and `OPENROUTER_FALLBACK_MODEL` swap the model or add a fallback without a code deploy. When a fallback is set, the request lists `models: [primary, fallback]`, and a failed primary can add at most one extra billed call inside one attempt (the attempt ledger still counts it once). Staging check: make one live review call and confirm OpenRouter routes to a Claude endpoint that supports structured outputs. A 404 "no endpoints found that support the parameters" means it does not; then drop `strict` from the schema or remove `provider.require_parameters` in `src/lib/review/generate.ts`.

   The workout-note pain check (`myoquant-note-check`) reuses `OPENROUTER_API_KEY` and calls the TypeSafe `jev-latest` model through OpenRouter's `systemone` endpoint. The optional secret `JEV_MODEL` swaps the model without a code deploy. A note that describes pain in a trained muscle makes that muscle's next session more conservative, exactly like a reported joint issue, and it can never raise load, sets or reps. Every failure (network, timeout, unexpected response, low confidence, unclear location) returns no flag, and finishing a workout never waits on the check. Staging check: make one live call with a note like "left knee hurt on squats" and muscles `["Quads"]`; the response should be `{"flags":[{"muscle":"Quads","kind":"pain",...}]}`. If OpenRouter's response shape differs from `answers.pain.noul` and `answers.where.choice`, the parser returns no flags and nothing breaks, but update `parseNoteCheckResponse` in `src/lib/notes/flags.ts`.

   **Privacy.** Note text (trimmed, at most 2000 characters) and the list of muscles trained in that session are sent to OpenRouter and TypeSafe for classification. Nothing else is sent (no name, id or other data), and Myoquant neither stores nor logs the text server-side; only the attempt-ledger row is kept. MCP `finish_workout` does not run note checks (out of scope), so notes logged by an agent never produce flags.

   Supabase secrets are project-wide, so the single `MYOQUANT_ALLOWED_ORIGINS` line applies to `myoquant-mcp`, `myoquant-weekly-review` and `myoquant-note-check`. Add any browser MCP client origins to the same comma-separated value.

   `supabase/config.toml` disables the gateway's Supabase JWT check for this function because it verifies OAuth access tokens itself. Missing, invalid, expired or revoked tokens still receive HTTP 401. Supabase provides `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` to the function. The service role must never appear in a `NEXT_PUBLIC_*` variable, browser bundle or client MCP configuration.
6. **Deploy the app.** Cloudflare Pages builds the PWA from `main` (build command `npm run build`, output `out`, Node 22 from `.nvmrc`) with the project's real `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` set as Pages environment variables. The Pages Functions in `functions/` forward `/mcp` and the OAuth discovery paths to `${NEXT_PUBLIC_SUPABASE_URL}/functions/v1/myoquant-mcp`, preserving the method, body, authorization and protocol headers, status, and Supabase's `Cache-Control: no-store`. On Netlify, the `/mcp` rules in `netlify.toml` do the same and must point to the project's Edge Function and precede the catch-all route. Publish the updated PWA before advertising agent access, so users receive the sync conflict controls.
7. **Verify**, one bounded check each:

   ```bash
   curl -s https://myoquant.com/.well-known/oauth-protected-resource
   curl -si -X POST https://myoquant.com/mcp -H 'content-type: application/json' -d '{}' | grep -i www-authenticate
   ```

   The first returns JSON with `authorization_servers: ["https://psawxpjwkokscqgeqbgo.supabase.co/auth/v1"]`. The second returns `Bearer resource_metadata="https://myoquant.com/.well-known/oauth-protected-resource"`. Then add `https://myoquant.com/mcp` as a custom connector in Claude, approve on the consent screen, and ask it to list your routines. Confirm the app appears under **Settings > Connected apps**, and that **Revoke** cuts access on the next call.

Never run `scripts/qa/build-mcp.sh` for deployment. It intentionally builds with a loopback mock backend for local browser verification.

## Verification

```bash
npm ci
npm run typecheck
npm run test:mcp
npm run lint
deno check --config supabase/functions/myoquant-mcp/deno.json supabase/functions/myoquant-mcp/index.ts
deno check --config supabase/functions/myoquant-weekly-review/deno.json supabase/functions/myoquant-weekly-review/index.ts
deno check --config supabase/functions/myoquant-note-check/deno.json supabase/functions/myoquant-note-check/index.ts
npm run build
```

Tests exercise the actual SQL migrations in PGlite with real PostgreSQL roles and policies, domain guardrails, and the official MCP SDK client against the HTTP handler. PGlite is a single-connection test database, so it does not prove contention behavior across multiple hosted database connections. The hosted Supabase gateway and production user's session must be verified after deployment.

There is no scripted hosted smoke test: OAuth consent needs a signed-in person, so verify a deployment by hand using the deploy procedure above.

For isolated browser QA, `scripts/qa/build-mcp.sh` builds against the mock backend, `scripts/qa/mock-supabase.ts` serves local fixture responses on port 3130, and `scripts/qa/serve-export.mjs` serves the built site on port 3129. These fixtures never connect to production.

Protocol and runtime references: [official MCP TypeScript SDK](https://ts.sdk.modelcontextprotocol.io/server), [Supabase function deployment](https://supabase.com/docs/guides/functions/deploy), [Supabase function dependencies](https://supabase.com/docs/guides/functions/dependencies).
