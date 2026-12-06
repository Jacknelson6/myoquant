-- Recovery connectors, slice 1 (spec #52): Oura direct OAuth.
--
-- Only the myoquant-wearables edge function (service role) writes these tables; the lifter's app reads its own
-- connection and recovery days and never writes them (ADR 0004). Tokens and OAuth states are server only: RLS on,
-- no policies, no grants, so nobody but the service role can read them. Tokens are also AES-GCM encrypted by the
-- function before they reach this table, so a database dump alone does not expose them.

create table public.wearable_connections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  provider text not null check (provider in ('oura')),
  provider_user_id text,
  scopes text[] not null default '{}',
  status text not null default 'connected' check (status in ('connected', 'needs_reconnect', 'not_sharing')),
  consented_at timestamptz not null default now(),
  connected_at timestamptz not null default now(),
  last_synced_at timestamptz,
  last_error text,
  -- Oura refresh tokens are single use: a sync takes this lease before refreshing, so two never refresh at once.
  refresh_lease_until timestamptz,
  unique (user_id, provider)
);

create table public.wearable_tokens (
  connection_id uuid primary key references public.wearable_connections(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  access_token_enc text not null,
  refresh_token_enc text not null,
  expires_at timestamptz not null,
  updated_at timestamptz not null default now()
);

create table public.wearable_oauth_states (
  state text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  provider text not null check (provider in ('oura')),
  code_verifier text not null,
  expires_at timestamptz not null
);

-- One normalized daily summary per user, provider and local day. Raw payloads and intraday streams are never
-- stored. The sync prunes rows older than 60 days.
create table public.recovery_days (
  user_id uuid not null references auth.users(id) on delete cascade,
  provider text not null check (provider in ('oura')),
  day date not null,
  readiness_score int check (readiness_score between 0 and 100),
  sleep_minutes int check (sleep_minutes >= 0),
  hrv_avg_ms numeric,
  resting_hr_bpm numeric,
  temp_deviation_c numeric,
  contributors jsonb,
  fetched_at timestamptz not null default now(),
  primary key (user_id, provider, day)
);

alter table public.wearable_connections enable row level security;
alter table public.wearable_tokens enable row level security;
alter table public.wearable_oauth_states enable row level security;
alter table public.recovery_days enable row level security;

create policy wearable_connections_owner_read on public.wearable_connections for select to authenticated
  using (user_id = auth.uid() and (auth.jwt() ->> 'client_id') is null);
create policy recovery_days_owner_read on public.recovery_days for select to authenticated
  using (user_id = auth.uid() and (auth.jwt() ->> 'client_id') is null);

revoke all on public.wearable_connections, public.wearable_tokens, public.wearable_oauth_states, public.recovery_days from public, anon, authenticated;
grant select on public.wearable_connections, public.recovery_days to authenticated;
grant all on public.wearable_connections, public.wearable_tokens, public.wearable_oauth_states, public.recovery_days to service_role;

-- "Let recovery data adjust my training". Written through the outbox like every other profile field (ADR 0001).
alter table public.profiles add column if not exists recovery_adjusts boolean not null default true;

-- Delete my data (ADR 0003) also removes the wearable connection, its tokens, OAuth states and every recovery day.
-- A database function cannot call Oura, so the app first asks the edge function to revoke (best effort), then calls this.
create or replace function public.delete_my_data() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  actual_epoch bigint;
  saved_headers text;
  n_history int; n_mesocycles int; n_reviews int; n_attempts int; n_preferences int; n_profile int;
  n_audit int; n_previews int; n_connections int; n_recovery_days int;
begin
  if (auth.jwt() ->> 'client_id') is not null then raise exception 'forbidden'; end if;
  if uid is null then raise exception 'authentication_required'; end if;

  perform pg_advisory_xact_lock(hashtextextended(uid::text, 0));
  select epoch into actual_epoch from public.agent_state where user_id = uid;
  actual_epoch := coalesce(actual_epoch, 0);
  saved_headers := current_setting('request.headers', true);
  perform set_config('request.headers', jsonb_build_object('x-myoquant-epoch', actual_epoch::text)::text, true);

  delete from public.workout_history where user_id = uid;
  get diagnostics n_history = row_count;
  delete from public.mesocycles where user_id = uid;
  get diagnostics n_mesocycles = row_count;
  delete from public.weekly_reviews where user_id = uid;
  get diagnostics n_reviews = row_count;
  delete from public.weekly_review_attempts where user_id = uid and created_at < now() - interval '24 hours';
  get diagnostics n_attempts = row_count;
  delete from public.user_preferences where user_id = uid;
  get diagnostics n_preferences = row_count;
  delete from public.profiles where id = uid;
  get diagnostics n_profile = row_count;
  delete from public.agent_audit where user_id = uid;
  get diagnostics n_audit = row_count;
  delete from public.agent_previews where user_id = uid;
  get diagnostics n_previews = row_count;
  -- Wearables. Tokens go with their connection (on delete cascade) but are deleted explicitly too.
  delete from public.wearable_tokens where user_id = uid;
  delete from public.wearable_oauth_states where user_id = uid;
  delete from public.wearable_connections where user_id = uid;
  get diagnostics n_connections = row_count;
  delete from public.recovery_days where user_id = uid;
  get diagnostics n_recovery_days = row_count;

  insert into public.agent_state(user_id, revision, epoch) values (uid, 1, 1)
  on conflict (user_id) do update set revision = public.agent_state.revision + 1, epoch = public.agent_state.epoch + 1;

  perform set_config('request.headers', coalesce(saved_headers, ''), true);
  return jsonb_build_object(
    'workoutHistory', n_history, 'mesocycles', n_mesocycles, 'weeklyReviews', n_reviews,
    'reviewAttempts', n_attempts, 'preferences', n_preferences, 'profile', n_profile,
    'agentAudit', n_audit, 'agentPreviews', n_previews,
    'wearableConnections', n_connections, 'recoveryDays', n_recovery_days);
end;
$$;

revoke all on function public.delete_my_data() from public, anon;
grant execute on function public.delete_my_data() to authenticated;
notify pgrst, 'reload schema';
