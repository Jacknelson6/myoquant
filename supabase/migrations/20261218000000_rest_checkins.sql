-- Rest day check-ins (spec #81, ticket #83). Not applied to production without the owner's OK.
--
-- 1. public.rest_checkins: one row per lifter per local calendar day (soreness for recently trained muscles, sleep,
--    energy). The lifter's own answers, not wearable data, so ADR 0004 does not apply. The app writes it only through
--    the outbox (kind restCheckin.upsert, an upsert on (user_id, day), ADR 0001). Owner-only row-level security, no
--    access for OAuth client tokens or anon, and the agent_track_write trigger every app table has (revision and epoch).
-- 2. app_read_state also returns the caller's check-ins, so a second device sees them on its next refresh.
-- 3. delete_my_data also deletes them (tests/delete-my-data.test.ts checks every table with a user column).

create table if not exists public.rest_checkins (
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  day         date not null,
  soreness    jsonb not null default '{}'::jsonb check (jsonb_typeof(soreness) = 'object' and pg_column_size(soreness) < 4000),
  sleep       text check (sleep in ('good', 'ok', 'poor')),
  energy      text check (energy in ('fresh', 'okay', 'run_down')),
  -- Epoch ms of the lifter's last save on their device; the newer copy of a day wins a two-device merge.
  updated_at  bigint not null default 0,
  primary key (user_id, day)
);

alter table public.rest_checkins enable row level security;

-- One policy per action with the OAuth client rule folded in, as 20261210000000_database_tuneup does for every owned table.
drop policy if exists rest_checkins_owner_select on public.rest_checkins;
drop policy if exists rest_checkins_owner_insert on public.rest_checkins;
drop policy if exists rest_checkins_owner_update on public.rest_checkins;
drop policy if exists rest_checkins_owner_delete on public.rest_checkins;
create policy rest_checkins_owner_select on public.rest_checkins for select to authenticated
  using (user_id = (select auth.uid()) and ((select auth.jwt()) ->> 'client_id') is null);
create policy rest_checkins_owner_insert on public.rest_checkins for insert to authenticated
  with check (user_id = (select auth.uid()) and ((select auth.jwt()) ->> 'client_id') is null);
create policy rest_checkins_owner_update on public.rest_checkins for update to authenticated
  using (user_id = (select auth.uid()) and ((select auth.jwt()) ->> 'client_id') is null)
  with check (user_id = (select auth.uid()) and ((select auth.jwt()) ->> 'client_id') is null);
create policy rest_checkins_owner_delete on public.rest_checkins for delete to authenticated
  using (user_id = (select auth.uid()) and ((select auth.jwt()) ->> 'client_id') is null);

revoke all on public.rest_checkins from public, anon;
grant select, insert, update, delete on public.rest_checkins to authenticated;

drop trigger if exists agent_rest_checkins_write on public.rest_checkins;
create trigger agent_rest_checkins_write before insert or update or delete on public.rest_checkins
  for each row execute function public.agent_track_write();

-- Same body as 20261116210000_oauth_token_guards plus rest_checkins. Grants are kept by create or replace.
create or replace function public.app_read_state() returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
declare owner_id uuid := auth.uid();
begin
  if owner_id is null then
    raise exception 'authentication_required' using errcode = '28000';
  end if;
  if (auth.jwt() ->> 'client_id') is not null then raise exception 'forbidden'; end if;
  return (
    select jsonb_build_object(
      'version', 1,
      'user_id', owner_id,
      'epoch', public.agent_epoch(),
      'profile', (select to_jsonb(p) from public.profiles p where p.id = owner_id),
      'mesocycles', coalesce((
        select jsonb_agg(to_jsonb(m) order by m.created_at desc)
        from public.mesocycles m where m.user_id = owner_id
      ), '[]'::jsonb),
      'preferences', (select to_jsonb(p) from public.user_preferences p where p.user_id = owner_id),
      'rest_checkins', coalesce((
        select jsonb_agg(jsonb_build_object('day', r.day::text, 'soreness', r.soreness, 'sleep', r.sleep,
          'energy', r.energy, 'updated_at', r.updated_at) order by r.day)
        from public.rest_checkins r where r.user_id = owner_id
      ), '[]'::jsonb)
    )
  );
end;
$$;

-- Same body as 20261211100000_cleanup_and_delete plus rest_checkins (and its count). Grants are kept.
create or replace function public.delete_my_data() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  actual_epoch bigint;
  saved_headers text;
  n_history int; n_mesocycles int; n_reviews int; n_attempts int; n_preferences int; n_profile int;
  n_audit int; n_previews int; n_connections int; n_recovery_days int; n_shares int; n_checkins int;
begin
  if (auth.jwt() ->> 'client_id') is not null then raise exception 'forbidden'; end if;
  if uid is null then raise exception 'authentication_required'; end if;

  perform pg_advisory_xact_lock(hashtextextended(uid::text, 0));
  select epoch into actual_epoch from public.agent_state where user_id = uid;
  actual_epoch := coalesce(actual_epoch, 0);
  saved_headers := current_setting('request.headers', true);
  perform set_config('request.headers', jsonb_build_object('x-myoquant-epoch', actual_epoch::text)::text, true);

  -- Children before parents. History first: mesocycle deletes would otherwise SET NULL on it row by row.
  delete from public.workout_history where user_id = uid;
  get diagnostics n_history = row_count;
  delete from public.plan_shares where user_id = uid;
  get diagnostics n_shares = row_count;
  delete from public.mesocycles where user_id = uid;
  get diagnostics n_mesocycles = row_count;
  delete from public.weekly_reviews where user_id = uid;
  get diagnostics n_reviews = row_count;
  delete from public.weekly_review_attempts where user_id = uid and created_at < now() - interval '24 hours';
  get diagnostics n_attempts = row_count;
  delete from public.user_preferences where user_id = uid;
  get diagnostics n_preferences = row_count;
  -- The app recreates the profile from onboarding, and a missing row hydrates as "no profile yet".
  delete from public.profiles where id = uid;
  get diagnostics n_profile = row_count;
  -- AI app change history. agent_audit references agent_previews, so audit goes first.
  delete from public.agent_audit where user_id = uid;
  get diagnostics n_audit = row_count;
  delete from public.agent_previews where user_id = uid;
  get diagnostics n_previews = row_count;
  -- Wearables. Tokens go with their connection (on delete cascade) but are deleted explicitly too. The app asks the
  -- edge function to revoke at Oura first (best effort), since a database function cannot call Oura.
  delete from public.wearable_tokens where user_id = uid;
  delete from public.wearable_oauth_states where user_id = uid;
  delete from public.wearable_connections where user_id = uid;
  get diagnostics n_connections = row_count;
  delete from public.recovery_days where user_id = uid;
  get diagnostics n_recovery_days = row_count;
  delete from public.rest_checkins where user_id = uid;
  get diagnostics n_checkins = row_count;

  -- Keep the state row (credentials stay) but advance it, which invalidates stale devices and open AI previews.
  insert into public.agent_state(user_id, revision, epoch) values (uid, 1, 1)
  on conflict (user_id) do update set revision = public.agent_state.revision + 1, epoch = public.agent_state.epoch + 1;

  perform set_config('request.headers', coalesce(saved_headers, ''), true);
  return jsonb_build_object(
    'workoutHistory', n_history, 'mesocycles', n_mesocycles, 'weeklyReviews', n_reviews,
    'reviewAttempts', n_attempts, 'preferences', n_preferences, 'profile', n_profile,
    'agentAudit', n_audit, 'agentPreviews', n_previews,
    'wearableConnections', n_connections, 'recoveryDays', n_recovery_days, 'planShares', n_shares,
    'restCheckins', n_checkins);
end;
$$;

-- Same privileges as 20261210000000_database_tuneup: signed-in users only, never anon or the service role.

notify pgrst, 'reload schema';
