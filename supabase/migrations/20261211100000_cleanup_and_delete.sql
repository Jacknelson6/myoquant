-- Cleanup and a Delete my data that really deletes (spec #66, ticket #75). Not applied to production without the
-- owner's OK.
--
-- 1. delete_my_data also deletes the user's plan share links, so the public share page stops serving them. It still
--    runs online only (ADR 0003). What it keeps on purpose is unchanged: the agent_state row (advanced, so stale devices
--    refresh), agent_credentials (connected AI apps stay until revoked) and the last 24 hours of weekly_review_attempts
--    (the model-call ledger behind the daily cap). Soreness check-ins and stimulus checks live inside workout history,
--    plans and the active workout, so they go with those rows. tests/delete-my-data.test.ts checks every public table
--    with a user column, so a new table fails that test until this function covers it.
-- 2. agent_prune_history also deletes expired wearable OAuth states (an abandoned Oura connect leaves one behind).
--    Expired, unreferenced previews and audit rows past the retention window were already pruned. It stays service-only.
-- 3. When pg_cron is installed, the prune runs daily at 03:17 UTC. Without pg_cron this step does nothing.

create or replace function public.delete_my_data() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  actual_epoch bigint;
  saved_headers text;
  n_history int; n_mesocycles int; n_reviews int; n_attempts int; n_preferences int; n_profile int;
  n_audit int; n_previews int; n_connections int; n_recovery_days int; n_shares int;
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

  -- Keep the state row (credentials stay) but advance it, which invalidates stale devices and open AI previews.
  insert into public.agent_state(user_id, revision, epoch) values (uid, 1, 1)
  on conflict (user_id) do update set revision = public.agent_state.revision + 1, epoch = public.agent_state.epoch + 1;

  perform set_config('request.headers', coalesce(saved_headers, ''), true);
  return jsonb_build_object(
    'workoutHistory', n_history, 'mesocycles', n_mesocycles, 'weeklyReviews', n_reviews,
    'reviewAttempts', n_attempts, 'preferences', n_preferences, 'profile', n_profile,
    'agentAudit', n_audit, 'agentPreviews', n_previews,
    'wearableConnections', n_connections, 'recoveryDays', n_recovery_days, 'planShares', n_shares);
end;
$$;

-- Same privileges as 20261210000000_database_tuneup: signed-in users only, never anon or the service role.
revoke all on function public.delete_my_data() from public, anon, service_role;
grant execute on function public.delete_my_data() to authenticated;

create or replace function public.agent_prune_history(retain_days int default 90) returns jsonb language plpgsql security definer set search_path = '' as $$
declare undo_days constant int := 30; inverses int; audits int; previews int; oauth_states int;
begin
  if retain_days is null or retain_days < undo_days then raise exception 'invalid_retention'; end if;
  with stripped as (
    update public.agent_audit set change = (change - 'inverse') || '{"undoable": false}'::jsonb
    where created_at < now() - make_interval(days => undo_days) and change ? 'inverse'
    returning preview_id
  ), p as (
    update public.agent_previews set change = (change - 'inverse') || '{"undoable": false}'::jsonb
    where id in (select preview_id from stripped) and change ? 'inverse'
  )
  select count(*) into inverses from stripped;
  delete from public.agent_audit where created_at < now() - make_interval(days => retain_days);
  get diagnostics audits = row_count;
  delete from public.agent_previews p where p.expires_at < now() and not exists (select 1 from public.agent_audit a where a.preview_id = p.id);
  get diagnostics previews = row_count;
  delete from public.wearable_oauth_states where expires_at < now();
  get diagnostics oauth_states = row_count;
  return jsonb_build_object('inversesCleared', inverses, 'auditDeleted', audits, 'previewsDeleted', previews,
    'oauthStatesDeleted', oauth_states);
end;
$$;
revoke all on function public.agent_prune_history(int) from public, anon, authenticated;
grant execute on function public.agent_prune_history(int) to service_role;

-- cron.schedule replaces a job with the same name, so re-running this is safe.
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('agent-prune-history', '17 3 * * *', 'select public.agent_prune_history()');
  end if;
end;
$$;

notify pgrst, 'reload schema';
