-- Model-call accounting for weekly reviews: the daily cap limits attempts (model calls), not stored rows, so failed
-- generations still count. Clients reach this table only through the two RPCs below.
create table public.weekly_review_attempts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  mesocycle_id text not null,
  week int not null,
  status text not null check (status in ('pending', 'succeeded', 'failed')),
  created_at timestamptz not null default now()
);
create index weekly_review_attempts_user_created_idx on public.weekly_review_attempts (user_id, created_at);
alter table public.weekly_review_attempts enable row level security;
revoke all on public.weekly_review_attempts from anon, authenticated;

create function public.claim_weekly_review(p_mesocycle_id text, p_week int) returns uuid
language plpgsql security definer set search_path = '' as $$
declare attempt_id uuid;
begin
  if (auth.jwt() ->> 'client_id') is not null then raise exception 'forbidden'; end if;
  if auth.uid() is null then raise exception 'authentication_required'; end if;
  perform pg_advisory_xact_lock(hashtextextended('weekly_review:' || auth.uid()::text, 0));
  if exists (select 1 from public.weekly_review_attempts where user_id = auth.uid() and mesocycle_id = p_mesocycle_id
             and week = p_week and status = 'pending' and created_at > now() - interval '3 minutes') then
    raise exception 'review_in_progress'; end if;
  -- The 5 must match MAX_REVIEWS_PER_DAY in supabase/functions/myoquant-weekly-review/handler.ts.
  if (select count(*) from public.weekly_review_attempts where user_id = auth.uid() and created_at > now() - interval '24 hours') >= 5 then
    raise exception 'review_limit_reached'; end if;
  insert into public.weekly_review_attempts(user_id, mesocycle_id, week, status)
  values (auth.uid(), p_mesocycle_id, p_week, 'pending') returning id into attempt_id;
  return attempt_id;
end;
$$;

create function public.finish_weekly_review(p_attempt_id uuid, p_succeeded boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if (auth.jwt() ->> 'client_id') is not null then raise exception 'forbidden'; end if;
  if auth.uid() is null then raise exception 'authentication_required'; end if;
  update public.weekly_review_attempts set status = case when p_succeeded then 'succeeded' else 'failed' end
  where id = p_attempt_id and user_id = auth.uid() and status = 'pending';
end;
$$;

revoke execute on function public.claim_weekly_review(text, int) from public, anon;
revoke execute on function public.finish_weekly_review(uuid, boolean) from public, anon;
grant execute on function public.claim_weekly_review(text, int) to authenticated;
grant execute on function public.finish_weekly_review(uuid, boolean) to authenticated;

-- Clients may only record decisions on a stored review.
revoke update on public.weekly_reviews from authenticated;
grant update (decisions) on public.weekly_reviews to authenticated;
