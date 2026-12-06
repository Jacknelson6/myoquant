-- Database tune-up (spec #66, ticket #67). No data changes; access rules, indexes and privileges only.
--
-- 1. Access rules read auth.uid() and auth.jwt() once per statement ("(select auth.uid())" is an initplan) instead
--    of once per row, and the per-table "no OAuth client" restrictive rules fold into the owner rule, so each table
--    has one policy per action. Third-party OAuth client tokens (a client_id claim) still see and change nothing.
-- 2. Every foreign key gets an index that leads with its columns (cascading deletes and delete my data stay fast).
-- 3. Functions are callable only by who needs them: anon may call only get_plan_share (the public share page);
--    signed-in users may call only what the app calls; the weekly review and note check claims are service-only and
--    take the user id from the edge function, which has already verified the session and refused OAuth clients.
-- 4. anon has no table privileges at all, so no table appears in the anon GraphQL schema.
-- The edge functions myoquant-weekly-review and myoquant-note-check must be deployed together with this migration.

-- ── 1. Access rules ──────────────────────────────────────────────────────────
drop policy if exists "profiles_owner" on public.profiles;
drop policy if exists "profiles_no_oauth_client" on public.profiles;
create policy "profiles_owner" on public.profiles for all to authenticated
  using (id = (select auth.uid()) and ((select auth.jwt()) ->> 'client_id') is null)
  with check (id = (select auth.uid()) and ((select auth.jwt()) ->> 'client_id') is null);

drop policy if exists "mesocycles_owner" on public.mesocycles;
drop policy if exists "mesocycles_no_oauth_client" on public.mesocycles;
create policy "mesocycles_owner" on public.mesocycles for all to authenticated
  using (user_id = (select auth.uid()) and ((select auth.jwt()) ->> 'client_id') is null)
  with check (user_id = (select auth.uid()) and ((select auth.jwt()) ->> 'client_id') is null);

drop policy if exists "user_preferences_owner" on public.user_preferences;
drop policy if exists "user_preferences_no_oauth_client" on public.user_preferences;
create policy "user_preferences_owner" on public.user_preferences for all to authenticated
  using (user_id = (select auth.uid()) and ((select auth.jwt()) ->> 'client_id') is null)
  with check (user_id = (select auth.uid()) and ((select auth.jwt()) ->> 'client_id') is null);

drop policy if exists "workout_history_owner" on public.workout_history;
drop policy if exists "workout_history_no_oauth_client" on public.workout_history;
create policy "workout_history_owner" on public.workout_history for all to authenticated
  using (user_id = (select auth.uid()) and ((select auth.jwt()) ->> 'client_id') is null)
  with check (user_id = (select auth.uid()) and ((select auth.jwt()) ->> 'client_id') is null);

drop policy if exists weekly_reviews_owner_select on public.weekly_reviews;
drop policy if exists weekly_reviews_owner_insert on public.weekly_reviews;
drop policy if exists weekly_reviews_owner_update on public.weekly_reviews;
drop policy if exists weekly_reviews_no_oauth_client on public.weekly_reviews;
create policy weekly_reviews_owner_select on public.weekly_reviews for select to authenticated
  using (user_id = (select auth.uid()) and ((select auth.jwt()) ->> 'client_id') is null);
create policy weekly_reviews_owner_insert on public.weekly_reviews for insert to authenticated
  with check (user_id = (select auth.uid()) and ((select auth.jwt()) ->> 'client_id') is null);
create policy weekly_reviews_owner_update on public.weekly_reviews for update to authenticated
  using (user_id = (select auth.uid()) and ((select auth.jwt()) ->> 'client_id') is null)
  with check (user_id = (select auth.uid()) and ((select auth.jwt()) ->> 'client_id') is null);

-- Share rows had no OAuth client rule at all; it folds in here like every other owned table.
drop policy if exists plan_shares_owner_select on public.plan_shares;
drop policy if exists plan_shares_owner_insert on public.plan_shares;
drop policy if exists plan_shares_owner_update on public.plan_shares;
drop policy if exists plan_shares_owner_delete on public.plan_shares;
create policy plan_shares_owner_select on public.plan_shares for select to authenticated
  using (user_id = (select auth.uid()) and ((select auth.jwt()) ->> 'client_id') is null);
create policy plan_shares_owner_insert on public.plan_shares for insert to authenticated
  with check (user_id = (select auth.uid()) and ((select auth.jwt()) ->> 'client_id') is null);
create policy plan_shares_owner_update on public.plan_shares for update to authenticated
  using (user_id = (select auth.uid()) and ((select auth.jwt()) ->> 'client_id') is null)
  with check (user_id = (select auth.uid()) and ((select auth.jwt()) ->> 'client_id') is null);
create policy plan_shares_owner_delete on public.plan_shares for delete to authenticated
  using (user_id = (select auth.uid()) and ((select auth.jwt()) ->> 'client_id') is null);

drop policy if exists wearable_connections_owner_read on public.wearable_connections;
create policy wearable_connections_owner_read on public.wearable_connections for select to authenticated
  using (user_id = (select auth.uid()) and ((select auth.jwt()) ->> 'client_id') is null);
drop policy if exists recovery_days_owner_read on public.recovery_days;
create policy recovery_days_owner_read on public.recovery_days for select to authenticated
  using (user_id = (select auth.uid()) and ((select auth.jwt()) ->> 'client_id') is null);

-- Service-only tables: RLS on with no policies is intended (only the service role and security definer functions
-- reach them). Recorded here so the "RLS enabled, no policy" advisor notice has an answer.
comment on table public.agent_state is 'Service only: RLS on, no policies by design.';
comment on table public.agent_credentials is 'Service only: RLS on, no policies by design.';
comment on table public.agent_previews is 'Service only: RLS on, no policies by design.';
comment on table public.agent_audit is 'Service only: RLS on, no policies by design.';
comment on table public.weekly_review_attempts is 'Service only: RLS on, no policies by design.';
comment on table public.wearable_tokens is 'Service only: RLS on, no policies by design.';
comment on table public.wearable_oauth_states is 'Service only: RLS on, no policies by design.';

-- ── 2. Foreign key indexes ───────────────────────────────────────────────────
create index if not exists agent_previews_user_id_idx on public.agent_previews (user_id);
create index if not exists agent_previews_credential_id_idx on public.agent_previews (credential_id);
create index if not exists agent_audit_credential_id_idx on public.agent_audit (credential_id);
create index if not exists agent_audit_preview_id_idx on public.agent_audit (preview_id);
create index if not exists wearable_tokens_user_id_idx on public.wearable_tokens (user_id);
create index if not exists wearable_oauth_states_user_id_idx on public.wearable_oauth_states (user_id);
create index if not exists workout_history_mesocycle_id_idx on public.workout_history (mesocycle_id);
-- Hot reads (history by user and completion time, plans by user) already have
-- workout_history_completed_at_idx (user_id, completed_at desc) and mesocycles_user_id_idx (user_id).

-- ── 3. Functions ─────────────────────────────────────────────────────────────
-- Leftover from the retired API key system (already dropped where 20261116200000 ran; kept idempotent).
drop function if exists public.agent_create_key(text, text, text[], timestamptz);

-- The claims move to the service role. The edge function passes the user id it verified.
drop function if exists public.claim_weekly_review(text, int);
drop function if exists public.finish_weekly_review(uuid, boolean);
drop function if exists public.claim_note_check();

create function public.claim_weekly_review(p_user_id uuid, p_mesocycle_id text, p_week int) returns uuid
language plpgsql security definer set search_path = '' as $$
declare attempt_id uuid;
begin
  if p_user_id is null then raise exception 'authentication_required'; end if;
  perform pg_advisory_xact_lock(hashtextextended('weekly_review:' || p_user_id::text, 0));
  if exists (select 1 from public.weekly_review_attempts where user_id = p_user_id and kind = 'weekly_review'
             and mesocycle_id = p_mesocycle_id and week = p_week and status = 'pending' and created_at > now() - interval '3 minutes') then
    raise exception 'review_in_progress'; end if;
  -- The 5 must match MAX_REVIEWS_PER_DAY in supabase/functions/myoquant-weekly-review/handler.ts.
  if (select count(*) from public.weekly_review_attempts where user_id = p_user_id and kind = 'weekly_review' and created_at > now() - interval '24 hours') >= 5 then
    raise exception 'review_limit_reached'; end if;
  insert into public.weekly_review_attempts(user_id, mesocycle_id, week, status)
  values (p_user_id, p_mesocycle_id, p_week, 'pending') returning id into attempt_id;
  return attempt_id;
end;
$$;

create function public.finish_weekly_review(p_user_id uuid, p_attempt_id uuid, p_succeeded boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_user_id is null then raise exception 'authentication_required'; end if;
  update public.weekly_review_attempts set status = case when p_succeeded then 'succeeded' else 'failed' end
  where id = p_attempt_id and user_id = p_user_id and status = 'pending';
end;
$$;

-- Records one note check. It is recorded as succeeded up front, so there is no finish step: a failed model call still counts.
create function public.claim_note_check(p_user_id uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare attempt_id uuid;
begin
  if p_user_id is null then raise exception 'authentication_required'; end if;
  perform pg_advisory_xact_lock(hashtextextended('weekly_review:' || p_user_id::text, 0));
  -- The 30 must match MAX_NOTE_CHECKS_PER_DAY in supabase/functions/myoquant-note-check/handler.ts.
  if (select count(*) from public.weekly_review_attempts where user_id = p_user_id and kind = 'note_check' and created_at > now() - interval '24 hours') >= 30 then
    raise exception 'note_check_limit_reached'; end if;
  insert into public.weekly_review_attempts(user_id, kind, status) values (p_user_id, 'note_check', 'succeeded') returning id into attempt_id;
  return attempt_id;
end;
$$;

revoke all on function public.claim_weekly_review(uuid, text, int), public.finish_weekly_review(uuid, uuid, boolean), public.claim_note_check(uuid)
  from public, anon, authenticated;
grant execute on function public.claim_weekly_review(uuid, text, int), public.finish_weekly_review(uuid, uuid, boolean), public.claim_note_check(uuid)
  to service_role;

-- App-called functions: signed-in users only (Supabase also grants new functions to anon by default).
revoke all on function public.agent_epoch(), public.agent_grant_oauth(text, text, text[]), public.agent_list_keys(),
  public.agent_revoke_key(uuid), public.app_read_state(), public.delete_my_data() from public, anon;
grant execute on function public.agent_epoch(), public.agent_grant_oauth(text, text, text[]), public.agent_list_keys(),
  public.agent_revoke_key(uuid), public.app_read_state(), public.delete_my_data() to authenticated;
-- Delete my data needs a signed-in user; the service role has no reason to call it.
revoke execute on function public.delete_my_data() from service_role;
-- The goals check constraint helper is not part of the API.
revoke all on function public.profile_goals_valid(text[]) from public, anon;
grant execute on function public.profile_goals_valid(text[]) to authenticated, service_role;

-- ── 4. Nothing for anon outside the share page read ──────────────────────────
revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;
alter default privileges in schema public revoke all on tables from anon;
alter default privileges in schema public revoke all on sequences from anon;

notify pgrst, 'reload schema';
