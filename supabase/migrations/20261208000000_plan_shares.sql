-- Plan share links: a lifter publishes a read-only snapshot of a plan, readable by anyone at /p?s=<slug>.
-- The snapshot is a frozen copy (src/lib/plan-export.ts, PlanSnapshot v1); later plan edits never change it.
-- The app writes rows through the outbox (kind planShare.upsert). Owners can list, revoke (revoked_at) and delete
-- their own rows; nobody else can read the table. Public reads go only through get_plan_share(slug), which returns
-- the snapshot of a live (not revoked) share and nothing about its owner.

create table if not exists public.plan_shares (
  slug          text primary key check (slug ~ '^[A-Za-z0-9]{10,32}$'),
  user_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  mesocycle_id  text,
  snapshot      jsonb not null check (jsonb_typeof(snapshot) = 'object' and pg_column_size(snapshot) < 200000),
  created_at    timestamptz not null default now(),
  revoked_at    timestamptz
);

create index if not exists plan_shares_user_id_idx on public.plan_shares (user_id);

alter table public.plan_shares enable row level security;

drop policy if exists plan_shares_owner_select on public.plan_shares;
create policy plan_shares_owner_select on public.plan_shares
  for select to authenticated using (user_id = (select auth.uid()));

drop policy if exists plan_shares_owner_insert on public.plan_shares;
create policy plan_shares_owner_insert on public.plan_shares
  for insert to authenticated with check (user_id = (select auth.uid()));

drop policy if exists plan_shares_owner_update on public.plan_shares;
create policy plan_shares_owner_update on public.plan_shares
  for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

drop policy if exists plan_shares_owner_delete on public.plan_shares;
create policy plan_shares_owner_delete on public.plan_shares
  for delete to authenticated using (user_id = (select auth.uid()));

revoke all on public.plan_shares from public, anon;
grant select, insert, update, delete on public.plan_shares to authenticated;

-- Public read by slug: only the snapshot and when it was shared, never the owner.
create or replace function public.get_plan_share(p_slug text) returns jsonb
  language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('snapshot', s.snapshot, 'created_at', s.created_at)
  from public.plan_shares s
  where s.slug = p_slug and s.revoked_at is null
$$;

revoke all on function public.get_plan_share(text) from public;
grant execute on function public.get_plan_share(text) to anon, authenticated;

notify pgrst, 'reload schema';
