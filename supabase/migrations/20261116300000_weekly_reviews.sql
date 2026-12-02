-- AI weekly review storage: one review per user, mesocycle and week. Written by the myoquant-weekly-review edge function
-- with the caller's own session, so ordinary owner RLS applies.
create table public.weekly_reviews (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  mesocycle_id text not null,
  week int not null check (week between 1 and 12),
  summary text not null,
  proposals jsonb not null default '[]'::jsonb,
  -- Per-proposal outcomes, e.g. {"0": "applied", "1": "dismissed"}.
  decisions jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique (user_id, mesocycle_id, week)
);
alter table public.weekly_reviews enable row level security;
create policy weekly_reviews_owner_select on public.weekly_reviews for select to authenticated using (user_id = auth.uid());
create policy weekly_reviews_owner_insert on public.weekly_reviews for insert to authenticated with check (user_id = auth.uid());
create policy weekly_reviews_owner_update on public.weekly_reviews for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
-- Third-party OAuth client tokens are authenticated JWTs with a client_id claim and must not touch user data directly.
create policy weekly_reviews_no_oauth_client on public.weekly_reviews as restrictive for all to authenticated
  using ((auth.jwt() ->> 'client_id') is null) with check ((auth.jwt() ->> 'client_id') is null);
revoke all on public.weekly_reviews from anon;
grant select, insert, update on public.weekly_reviews to authenticated;
