-- Wake Me Up: photo-verified mornings with an honor-system owed ledger.
--
-- Three owner-readable tables. Only the myoquant-wake edge function writes them, with the service role, so a lifter
-- cannot erase a missed morning from the browser. Not part of app_read_state or the agent connector. delete_my_data
-- removes them (tests/delete-my-data.test.ts checks every table with a user column).

create table if not exists public.wake_settings (
  user_id         uuid primary key references auth.users (id) on delete cascade,
  enabled         boolean not null default true,
  timezone        text not null check (length(timezone) between 1 and 64),
  schedule        jsonb not null check (jsonb_typeof(schedule) = 'array' and jsonb_array_length(schedule) = 7),
  grace_minutes   int not null default 15 check (grace_minutes between 5 and 60),
  stake_cents     int not null default 500 check (stake_cents between 100 and 10000),
  recipient_name  text not null check (length(recipient_name) between 1 and 60),
  pay_url         text not null check (pay_url like 'https://%' and length(pay_url) <= 300),
  targets         text[] not null check (cardinality(targets) between 1 and 12),
  off_dates       date[] not null default '{}',
  active_from     date,
  -- First local date on which the current schedule, enabled, timezone and grace settle misses. Earlier mornings keep the
  -- rules they had (spec: the past is judged by the rules in force at the time).
  rules_from      date,
  updated_at      timestamptz not null default now()
);

create table if not exists public.wake_days (
  user_id      uuid not null references auth.users (id) on delete cascade,
  local_date   date not null,
  target       text not null,
  status       text not null check (status in ('pending', 'approved', 'missed', 'off')),
  approved_at  timestamptz,
  stake_cents  int not null default 0 check (stake_cents >= 0),
  match_score  real check (match_score between 0 and 1),
  attempts     int not null default 0 check (attempts >= 0),
  -- Fixed when the row is first written (the window had opened). A later settings edit never moves it.
  deadline_at  timestamptz,
  -- Set when the photo check's model call failed upstream (timeout, 5xx, no key) during the open window. A pending row
  -- with a fault settles off with no stake instead of missed: a model outage never costs the lifter his stake.
  faulted_at   timestamptz,
  primary key (user_id, local_date)
);

create table if not exists public.wake_payments (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references auth.users (id) on delete cascade,
  amount_cents  int not null check (amount_cents > 0),
  note          text check (length(note) <= 120),
  paid_at       timestamptz not null default now()
);
create index if not exists wake_payments_user_idx on public.wake_payments (user_id);

alter table public.wake_settings enable row level security;
alter table public.wake_days enable row level security;
alter table public.wake_payments enable row level security;

drop policy if exists wake_settings_owner_select on public.wake_settings;
drop policy if exists wake_days_owner_select on public.wake_days;
drop policy if exists wake_payments_owner_select on public.wake_payments;
create policy wake_settings_owner_select on public.wake_settings for select to authenticated
  using (user_id = (select auth.uid()) and ((select auth.jwt()) ->> 'client_id') is null);
create policy wake_days_owner_select on public.wake_days for select to authenticated
  using (user_id = (select auth.uid()) and ((select auth.jwt()) ->> 'client_id') is null);
create policy wake_payments_owner_select on public.wake_payments for select to authenticated
  using (user_id = (select auth.uid()) and ((select auth.jwt()) ->> 'client_id') is null);

revoke all on public.wake_settings, public.wake_days, public.wake_payments from public, anon, authenticated;
grant select on public.wake_settings, public.wake_days, public.wake_payments to authenticated;

-- Writes from the myoquant-wake edge function (service role). Each guard sits in one statement or under one lock, so
-- concurrent requests cannot break it. Recorded missed and approved rows are final: nothing here overwrites them.

-- One photo check. p_max must match MAX_CHECKS_PER_DAY in supabase/functions/myoquant-wake/handler.ts. A new row is written
-- with the deadline and the stake in force; neither changes later. Returns the row, or no row when the day is not pending
-- (approved, missed, off) or the cap is reached.
create or replace function public.wake_claim_check(p_user_id uuid, p_date date, p_target text, p_deadline_at timestamptz, p_stake_cents int, p_max int)
returns setof public.wake_days
language plpgsql security definer set search_path = '' as $$
begin
  if p_user_id is null then raise exception 'authentication_required'; end if;
  return query
    with claimed as (
      insert into public.wake_days as d (user_id, local_date, target, status, attempts, deadline_at, stake_cents)
      values (p_user_id, p_date, p_target, 'pending', 1, p_deadline_at, p_stake_cents)
      on conflict (user_id, local_date) do update set attempts = d.attempts + 1
        where d.status = 'pending' and d.attempts < p_max
      returning d.*)
    select * from claimed;
end;
$$;

-- The model's answer. Only a pending row changes, so a late rejection never downgrades an approval or a miss.
-- Returns whether a pending row was updated (false: the day was already settled, so an approval did not count).
create or replace function public.wake_record_verdict(p_user_id uuid, p_date date, p_approved boolean, p_score real, p_at timestamptz)
returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if p_user_id is null then raise exception 'authentication_required'; end if;
  update public.wake_days
     set match_score = p_score,
         status = case when p_approved then 'approved' else status end,
         approved_at = case when p_approved then p_at else approved_at end
   where user_id = p_user_id and local_date = p_date and status = 'pending';
  return found;
end;
$$;

-- Records misses. p_rows is a JSON array of { localDate, target, stakeCents, deadlineAt } where deadlineAt is an ISO
-- timestamp, epoch milliseconds, or null. A pending row becomes missed: one with a fixed deadline keeps the stake written
-- when it was created, an older one without takes stakeCents. A pending row with a model fault (faulted_at) becomes off
-- with no stake instead. Approved, missed and off rows are left alone.
create or replace function public.wake_settle_missed(p_user_id uuid, p_rows jsonb)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_user_id is null then raise exception 'authentication_required'; end if;
  insert into public.wake_days as d (user_id, local_date, target, status, stake_cents, deadline_at)
  select p_user_id, (r ->> 'localDate')::date, r ->> 'target', 'missed', (r ->> 'stakeCents')::int,
         case jsonb_typeof(r -> 'deadlineAt')
           when 'number' then to_timestamp((r ->> 'deadlineAt')::double precision / 1000)
           when 'string' then (r ->> 'deadlineAt')::timestamptz
         end
    from jsonb_array_elements(p_rows) as r
  on conflict (user_id, local_date) do update
    set status = case when d.faulted_at is not null then 'off' else 'missed' end,
        stake_cents = case when d.faulted_at is not null then 0 when d.deadline_at is null then excluded.stake_cents else d.stake_cents end
    where d.status = 'pending';
end;
$$;

-- The model call for a check failed upstream (timeout, 5xx, no key) while the day was pending. Marks the fault on the
-- server clock so the day settles off rather than missed. Only a pending row changes. Returns whether it did.
create or replace function public.wake_mark_fault(p_user_id uuid, p_date date)
returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if p_user_id is null then raise exception 'authentication_required'; end if;
  update public.wake_days set faulted_at = now()
   where user_id = p_user_id and local_date = p_date and status = 'pending';
  return found;
end;
$$;

-- An honor-system payment, never more than is owed (all missed stakes minus all payments). Returns whether it was recorded.
create or replace function public.wake_add_payment(p_user_id uuid, p_cents int)
returns boolean
language plpgsql security definer set search_path = '' as $$
declare owed bigint;
begin
  if p_user_id is null then raise exception 'authentication_required'; end if;
  if p_cents is null or p_cents <= 0 then return false; end if;
  perform pg_advisory_xact_lock(hashtext('wake_pay:' || p_user_id::text));
  owed := coalesce((select sum(stake_cents) from public.wake_days where user_id = p_user_id and status = 'missed'), 0)
        - coalesce((select sum(amount_cents) from public.wake_payments where user_id = p_user_id), 0);
  if p_cents > owed then return false; end if;
  insert into public.wake_payments (user_id, amount_cents) values (p_user_id, p_cents);
  return true;
end;
$$;

revoke all on function public.wake_claim_check(uuid, date, text, timestamptz, int, int), public.wake_record_verdict(uuid, date, boolean, real, timestamptz),
  public.wake_settle_missed(uuid, jsonb), public.wake_mark_fault(uuid, date), public.wake_add_payment(uuid, int) from public, anon, authenticated;
grant execute on function public.wake_claim_check(uuid, date, text, timestamptz, int, int), public.wake_record_verdict(uuid, date, boolean, real, timestamptz),
  public.wake_settle_missed(uuid, jsonb), public.wake_mark_fault(uuid, date), public.wake_add_payment(uuid, int) to service_role;

-- Same body as 20261218000000_rest_checkins plus the three wake tables (and their counts). Grants are kept.
create or replace function public.delete_my_data() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  actual_epoch bigint;
  saved_headers text;
  n_history int; n_mesocycles int; n_reviews int; n_attempts int; n_preferences int; n_profile int;
  n_audit int; n_previews int; n_connections int; n_recovery_days int; n_shares int; n_checkins int;
  n_wake_settings int; n_wake_days int; n_wake_payments int;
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
  delete from public.wake_payments where user_id = uid;
  get diagnostics n_wake_payments = row_count;
  delete from public.wake_days where user_id = uid;
  get diagnostics n_wake_days = row_count;
  delete from public.wake_settings where user_id = uid;
  get diagnostics n_wake_settings = row_count;

  -- Keep the state row (credentials stay) but advance it, which invalidates stale devices and open AI previews.
  insert into public.agent_state(user_id, revision, epoch) values (uid, 1, 1)
  on conflict (user_id) do update set revision = public.agent_state.revision + 1, epoch = public.agent_state.epoch + 1;

  perform set_config('request.headers', coalesce(saved_headers, ''), true);
  return jsonb_build_object(
    'workoutHistory', n_history, 'mesocycles', n_mesocycles, 'weeklyReviews', n_reviews,
    'reviewAttempts', n_attempts, 'preferences', n_preferences, 'profile', n_profile,
    'agentAudit', n_audit, 'agentPreviews', n_previews,
    'wearableConnections', n_connections, 'recoveryDays', n_recovery_days, 'planShares', n_shares,
    'restCheckins', n_checkins, 'wakeSettings', n_wake_settings, 'wakeDays', n_wake_days, 'wakePayments', n_wake_payments);
end;
$$;

notify pgrst, 'reload schema';
