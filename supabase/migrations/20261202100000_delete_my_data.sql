-- "Delete my data" in Settings. Erases the signed-in user's training data in one transaction and returns counts.
--
-- What it does NOT do, on purpose:
--   * It does not delete the auth user. The account, email and sign-in stay.
--   * It does not revoke connected AI apps (agent_credentials stay, so a connector keeps working on the now empty
--     account). Revoking is a separate action in Settings.
--   * It does not wipe the last 24 hours of weekly_review_attempts. That table is the model-call ledger behind the daily
--     cap, so wiping it would let anyone reset their cap by deleting their data.
--
-- Runs as definer for auth.uid() only. Third-party OAuth client tokens are refused, like the other app-only RPCs.
-- agent_track_write enforces the x-myoquant-epoch header for authenticated callers. This is a deliberate owner action
-- that must beat any stale device, so the function takes the owner's lock, reads the real epoch and presents it to the
-- trigger for this transaction only. It then bumps the epoch, so any other device still holding the old epoch gets a
-- sync conflict and refreshes instead of writing its old data back.
create function public.delete_my_data() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  actual_epoch bigint;
  saved_headers text;
  n_history int; n_mesocycles int; n_reviews int; n_attempts int; n_preferences int; n_profile int;
  n_audit int; n_previews int;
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

  -- Keep the state row (credentials stay) but advance it, which invalidates stale devices and open AI previews.
  insert into public.agent_state(user_id, revision, epoch) values (uid, 1, 1)
  on conflict (user_id) do update set revision = public.agent_state.revision + 1, epoch = public.agent_state.epoch + 1;

  perform set_config('request.headers', coalesce(saved_headers, ''), true);
  return jsonb_build_object(
    'workoutHistory', n_history, 'mesocycles', n_mesocycles, 'weeklyReviews', n_reviews,
    'reviewAttempts', n_attempts, 'preferences', n_preferences, 'profile', n_profile,
    'agentAudit', n_audit, 'agentPreviews', n_previews);
end;
$$;

revoke all on function public.delete_my_data() from public, anon;
grant execute on function public.delete_my_data() to authenticated;
notify pgrst, 'reload schema';
