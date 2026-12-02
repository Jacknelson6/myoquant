-- Workout-note pain checks share the model-call attempt ledger with weekly reviews, tagged by kind. Each kind has its own
-- rolling 24h cap and neither consumes the other's slots.
alter table public.weekly_review_attempts add column kind text not null default 'weekly_review' check (kind in ('weekly_review', 'note_check'));
alter table public.weekly_review_attempts alter column mesocycle_id drop not null;
alter table public.weekly_review_attempts alter column week drop not null;
alter table public.weekly_review_attempts add constraint weekly_review_attempts_kind_shape
  check ((kind = 'weekly_review') = (mesocycle_id is not null and week is not null));

create or replace function public.claim_weekly_review(p_mesocycle_id text, p_week int) returns uuid
language plpgsql security definer set search_path = '' as $$
declare attempt_id uuid;
begin
  if (auth.jwt() ->> 'client_id') is not null then raise exception 'forbidden'; end if;
  if auth.uid() is null then raise exception 'authentication_required'; end if;
  perform pg_advisory_xact_lock(hashtextextended('weekly_review:' || auth.uid()::text, 0));
  if exists (select 1 from public.weekly_review_attempts where user_id = auth.uid() and kind = 'weekly_review' and mesocycle_id = p_mesocycle_id
             and week = p_week and status = 'pending' and created_at > now() - interval '3 minutes') then
    raise exception 'review_in_progress'; end if;
  -- The 5 must match MAX_REVIEWS_PER_DAY in supabase/functions/myoquant-weekly-review/handler.ts.
  if (select count(*) from public.weekly_review_attempts where user_id = auth.uid() and kind = 'weekly_review' and created_at > now() - interval '24 hours') >= 5 then
    raise exception 'review_limit_reached'; end if;
  insert into public.weekly_review_attempts(user_id, mesocycle_id, week, status)
  values (auth.uid(), p_mesocycle_id, p_week, 'pending') returning id into attempt_id;
  return attempt_id;
end;
$$;

-- Records one note check. It is recorded as succeeded up front, so there is no finish step: a failed model call still counts.
create function public.claim_note_check() returns uuid
language plpgsql security definer set search_path = '' as $$
declare attempt_id uuid;
begin
  if (auth.jwt() ->> 'client_id') is not null then raise exception 'forbidden'; end if;
  if auth.uid() is null then raise exception 'authentication_required'; end if;
  perform pg_advisory_xact_lock(hashtextextended('weekly_review:' || auth.uid()::text, 0));
  -- The 30 must match MAX_NOTE_CHECKS_PER_DAY in supabase/functions/myoquant-note-check/handler.ts.
  if (select count(*) from public.weekly_review_attempts where user_id = auth.uid() and kind = 'note_check' and created_at > now() - interval '24 hours') >= 30 then
    raise exception 'note_check_limit_reached'; end if;
  insert into public.weekly_review_attempts(user_id, kind, status) values (auth.uid(), 'note_check', 'succeeded') returning id into attempt_id;
  return attempt_id;
end;
$$;

revoke execute on function public.claim_note_check() from public, anon;
grant execute on function public.claim_note_check() to authenticated;
