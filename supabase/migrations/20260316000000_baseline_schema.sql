-- Myoquant baseline schema
-- Source of truth for the tables the app reads/writes (src/lib/store.ts, src/lib/sync.ts).
-- Idempotent + safe to re-run. RLS is ON for every table: the anon key ships in the
-- client bundle, so client-side user_id filters are NOT a security boundary — these
-- policies are. Every row is scoped to its owning auth user.

-- ── profiles ────────────────────────────────────────────────────────────────
create table if not exists public.profiles (
  id               uuid primary key references auth.users (id) on delete cascade,
  name             text,
  training_age     text,
  goal             text,
  available_days   integer,
  volume_landmarks jsonb default '{}'::jsonb,
  diet_phase       text,
  weight_unit      text default 'kg',
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

-- ── mesocycles ──────────────────────────────────────────────────────────────
-- id is a client-generated string, so text (not uuid).
create table if not exists public.mesocycles (
  id                  text primary key,
  user_id             uuid not null references auth.users (id) on delete cascade,
  name                text,
  split               text,
  duration_weeks      integer,
  start_week          integer,
  workouts            jsonb default '[]'::jsonb,
  volume_progression  jsonb default '{}'::jsonb,
  muscle_priorities   jsonb,
  report              jsonb,
  completed_workouts  jsonb default '[]'::jsonb,
  active              boolean default false,
  created_at          timestamptz not null default now()
);
create index if not exists mesocycles_user_id_idx on public.mesocycles (user_id);

-- ── user_preferences ─────────────────────────────────────────────────────────
-- user_id is the PRIMARY KEY (one row per user) so upserts conflict-resolve on it.
create table if not exists public.user_preferences (
  user_id            uuid primary key references auth.users (id) on delete cascade,
  favorite_exercises jsonb default '[]'::jsonb,
  custom_splits      jsonb default '[]'::jsonb,
  custom_exercises   jsonb default '[]'::jsonb,
  onboarding_complete boolean default false,
  active_workout     jsonb,
  updated_at         timestamptz not null default now()
);

-- ── workout_history ──────────────────────────────────────────────────────────
-- id is `${workoutId}-${completedAt}` (client-generated string).
create table if not exists public.workout_history (
  id            text primary key,
  user_id       uuid not null references auth.users (id) on delete cascade,
  mesocycle_id  text references public.mesocycles (id) on delete set null,
  name          text,
  day_of_week   integer,
  exercises     jsonb default '[]'::jsonb,
  started_at    timestamptz,
  completed_at  timestamptz,
  feedback      jsonb
);
create index if not exists workout_history_user_id_idx on public.workout_history (user_id);
create index if not exists workout_history_completed_at_idx on public.workout_history (user_id, completed_at desc);

-- ── Row Level Security ───────────────────────────────────────────────────────
alter table public.profiles         enable row level security;
alter table public.mesocycles       enable row level security;
alter table public.user_preferences enable row level security;
alter table public.workout_history  enable row level security;

drop policy if exists "profiles_owner" on public.profiles;
create policy "profiles_owner" on public.profiles
  for all to authenticated
  using (auth.uid() = id)
  with check (auth.uid() = id);

drop policy if exists "mesocycles_owner" on public.mesocycles;
create policy "mesocycles_owner" on public.mesocycles
  for all to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "user_preferences_owner" on public.user_preferences;
create policy "user_preferences_owner" on public.user_preferences
  for all to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "workout_history_owner" on public.workout_history;
create policy "workout_history_owner" on public.workout_history
  for all to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
