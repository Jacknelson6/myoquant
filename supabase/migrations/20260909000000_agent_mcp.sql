-- Supabase is the only backend for MCP: keys, snapshots, previews and atomic commits.
alter table public.mesocycles add column if not exists week_workouts jsonb not null default '{}'::jsonb;

create table public.agent_state (
  user_id uuid primary key references auth.users(id) on delete cascade,
  revision bigint not null default 0,
  epoch bigint not null default 0
);
create table public.agent_credentials (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (length(name) between 1 and 100),
  token_hash text unique not null check (token_hash ~ '^[0-9a-f]{64}$'),
  scopes text[] not null check (scopes <@ array['data:read','plans:write','workouts:write','settings:write','library:write','data:export']::text[] and 'data:read' = any(scopes)),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  last_used_at timestamptz,
  rate_window timestamptz not null default now(),
  rate_count integer not null default 0
);
create index agent_credentials_owner on public.agent_credentials(user_id);
create table public.agent_previews (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  credential_id uuid not null references public.agent_credentials(id) on delete cascade,
  revision bigint not null,
  change jsonb not null,
  expires_at timestamptz not null default now() + interval '15 minutes',
  applied_at timestamptz
);
create index agent_previews_expiry on public.agent_previews(expires_at);
create table public.agent_audit (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  credential_id uuid not null references public.agent_credentials(id) on delete cascade,
  preview_id uuid not null references public.agent_previews(id),
  idempotency_key text not null check (length(idempotency_key) between 8 and 128),
  change jsonb not null,
  resulting_revision bigint not null,
  created_at timestamptz not null default now(),
  unique(credential_id, idempotency_key)
);
create index agent_audit_owner on public.agent_audit(user_id, created_at desc);
alter table public.agent_state enable row level security;
alter table public.agent_credentials enable row level security;
alter table public.agent_previews enable row level security;
alter table public.agent_audit enable row level security;
-- No direct browser access to credential hashes, previews, counters or inverse patches.
revoke all on public.agent_state, public.agent_credentials, public.agent_previews, public.agent_audit from anon, authenticated;

create function public.agent_epoch() returns bigint language sql security definer set search_path = '' as $$
  select coalesce((select epoch from public.agent_state where user_id = auth.uid()), 0);
$$;
create function public.agent_create_key(p_name text, p_token_hash text, p_scopes text[], p_expires_at timestamptz)
returns uuid language plpgsql security definer set search_path = '' as $$
declare key_id uuid;
begin
  if auth.uid() is null then raise exception 'authentication_required'; end if;
  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text, 0));
  if p_expires_at <= now() or p_expires_at > now() + interval '366 days' or p_expires_at is null then raise exception 'invalid_expiration'; end if;
  if (select count(*) from public.agent_credentials where user_id = auth.uid() and revoked_at is null and expires_at > now()) >= 20 then raise exception 'key_limit_reached'; end if;
  insert into public.agent_credentials(user_id, name, token_hash, scopes, expires_at)
  values(auth.uid(), trim(p_name), p_token_hash, p_scopes, p_expires_at) returning id into key_id;
  return key_id;
end;
$$;
create function public.agent_list_keys() returns jsonb language sql security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'scopes', scopes, 'createdAt', created_at, 'expiresAt', expires_at, 'revokedAt', revoked_at, 'lastUsedAt', last_used_at) order by created_at desc), '[]'::jsonb)
  from public.agent_credentials where user_id = auth.uid();
$$;
create function public.agent_revoke_key(p_id uuid) returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'authentication_required'; end if;
  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text, 0));
  update public.agent_credentials set revoked_at = coalesce(revoked_at, now()) where id = p_id and user_id = auth.uid();
  return found;
end;
$$;

-- All app writes and MCP commits serialize on the same per-user transaction lock.
-- An old app (including an offline or pre-MCP build) cannot silently overwrite an
-- agent change: its last hydrated epoch must be sent on every REST write.
create function public.agent_track_write() returns trigger language plpgsql security definer set search_path = '' as $$
declare owner_id uuid; actual_epoch bigint; supplied_epoch text; headers jsonb;
begin
  if tg_table_name = 'profiles' then owner_id := coalesce(new.id, old.id);
  else owner_id := coalesce(new.user_id, old.user_id); end if;
  -- Account deletion removes auth.users before cascading its public rows. A
  -- mesocycle cascade may also SET NULL on history before that history is deleted.
  -- Do not recreate agent_state for a removed owner; ordinary FKs still reject
  -- any direct write that tries to reference a nonexistent user.
  if tg_op in ('DELETE', 'UPDATE') and not exists(select 1 from auth.users where id = owner_id) then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;
  perform pg_advisory_xact_lock(hashtextextended(owner_id::text, 0));
  insert into public.agent_state(user_id) values(owner_id) on conflict do nothing;
  select epoch into actual_epoch from public.agent_state where user_id = owner_id;
  if auth.role() = 'authenticated' then
    headers := coalesce(nullif(current_setting('request.headers', true), '')::jsonb, '{}'::jsonb);
    supplied_epoch := coalesce(headers->>'x-myoquant-epoch', '0');
    if supplied_epoch !~ '^[0-9]{1,15}$' or supplied_epoch::bigint <> actual_epoch then
      raise exception using errcode = 'P0001', message = 'agent_sync_conflict', hint = 'Refresh cloud data before saving. Your local workout has not been discarded.';
    end if;
  end if;
  update public.agent_state set revision = revision + 1 where user_id = owner_id;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;
create trigger agent_profiles_write before insert or update or delete on public.profiles for each row execute function public.agent_track_write();
create trigger agent_mesocycles_write before insert or update or delete on public.mesocycles for each row execute function public.agent_track_write();
create trigger agent_preferences_write before insert or update or delete on public.user_preferences for each row execute function public.agent_track_write();
create trigger agent_history_write before insert or update or delete on public.workout_history for each row execute function public.agent_track_write();

create function public.agent_authenticate(p_token_hash text, p_count_request boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare k public.agent_credentials;
begin
  select * into k from public.agent_credentials where token_hash = p_token_hash;
  if not found or k.revoked_at is not null or k.expires_at <= now() then raise exception 'invalid_token'; end if;
  perform pg_advisory_xact_lock(hashtextextended(k.user_id::text, 0));
  select * into k from public.agent_credentials where id = k.id;
  if k.revoked_at is not null or k.expires_at <= now() then raise exception 'invalid_token'; end if;
  if p_count_request then
    if k.rate_window <= now() - interval '1 minute' then k.rate_window := now(); k.rate_count := 0; end if;
    if k.rate_count >= 120 then raise exception 'rate_limit_exceeded'; end if;
    update public.agent_credentials set rate_window = k.rate_window, rate_count = k.rate_count + 1, last_used_at = now() where id = k.id;
  end if;
  return jsonb_build_object('userId', k.user_id, 'credentialId', k.id, 'scopes', k.scopes);
end;
$$;

create function public.agent_read_state(p_token_hash text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare identity jsonb; uid uuid; result jsonb;
begin
  identity := public.agent_authenticate(p_token_hash);
  uid := (identity->>'userId')::uuid;
  insert into public.agent_state(user_id) values(uid) on conflict do nothing;
  select jsonb_build_object(
    'revision', s.revision, 'epoch', s.epoch,
    'profile', (select jsonb_build_object('name', coalesce(p.name,''), 'trainingAge', coalesce(p.training_age,'intermediate'), 'goal', coalesce(p.goal,'hypertrophy'), 'availableDays', coalesce(p.available_days,4), 'volumeLandmarks', coalesce(p.volume_landmarks,'{}'), 'dietPhase', coalesce(p.diet_phase,'maintenance'), 'weightUnit', coalesce(p.weight_unit,'kg')) from public.profiles p where p.id = uid),
    'preferences', coalesce((select jsonb_build_object('favoriteExercises', coalesce(p.favorite_exercises,'[]'), 'customExercises', coalesce(p.custom_exercises,'[]'), 'customSplits', coalesce(p.custom_splits,'[]'), 'onboardingComplete', coalesce(p.onboarding_complete,false), 'activeWorkout', p.active_workout) from public.user_preferences p where p.user_id = uid), '{"favoriteExercises":[],"customExercises":[],"customSplits":[],"onboardingComplete":false,"activeWorkout":null}'::jsonb),
    'mesocycles', coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', m.id, 'name', m.name, 'split', m.split, 'durationWeeks', m.duration_weeks, 'startWeek', m.start_week, 'workouts', coalesce(m.workouts,'[]'), 'volumeProgression', coalesce(m.volume_progression,'{}'), 'createdAt', floor(extract(epoch from m.created_at)*1000), 'active', coalesce(m.active,false), 'musclePriorities', m.muscle_priorities, 'report', m.report, 'completedWorkouts', coalesce(m.completed_workouts,'[]'), 'weekWorkouts', m.week_workouts)) order by m.created_at desc) from public.mesocycles m where m.user_id = uid), '[]'::jsonb),
    'history', coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', h.id, 'mesocycleId', h.mesocycle_id, 'name', h.name, 'dayOfWeek', h.day_of_week, 'exercises', h.exercises, 'startedAt', floor(extract(epoch from h.started_at)*1000), 'completedAt', floor(extract(epoch from h.completed_at)*1000), 'completed', true, 'feedback', h.feedback)) order by h.completed_at desc) from public.workout_history h where h.user_id = uid), '[]'::jsonb)
  ) into result from public.agent_state s where s.user_id = uid;
  return result;
end;
$$;

create function public.agent_prepare(p_token_hash text, p_revision bigint, p_change jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare identity jsonb; uid uuid; preview public.agent_previews;
begin
  identity := public.agent_authenticate(p_token_hash); uid := (identity->>'userId')::uuid;
  if not (identity->'scopes' ? (p_change->>'scope')) then raise exception 'insufficient_scope'; end if;
  if p_revision <> coalesce((select revision from public.agent_state where user_id = uid),0) then raise exception 'revision_conflict'; end if;
  if pg_column_size(p_change) > 2000000 then raise exception 'change_too_large'; end if;
  delete from public.agent_previews p where p.user_id = uid and p.expires_at < now() and p.applied_at is null;
  if (select count(*) from public.agent_previews where user_id = uid and applied_at is null) >= 100 then raise exception 'preview_limit_reached'; end if;
  insert into public.agent_previews(user_id, credential_id, revision, change) values(uid, (identity->>'credentialId')::uuid, p_revision, p_change) returning * into preview;
  return p_change || jsonb_build_object('id', preview.id, 'revision', preview.revision, 'expiresAt', preview.expires_at);
end;
$$;

-- Only the edge function's service role can reach this boundary. Untrusted clients
-- cannot submit raw patches. The edge validates the narrow operation schemas first.
create function public.agent_apply(p_token_hash text, p_preview_id uuid, p_idempotency_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare identity jsonb; uid uuid; cid uuid; preview public.agent_previews; prior public.agent_audit; patch jsonb; item jsonb; row_id text; new_revision bigint; audit_id uuid;
begin
  identity := public.agent_authenticate(p_token_hash); uid := (identity->>'userId')::uuid; cid := (identity->>'credentialId')::uuid;
  select * into prior from public.agent_audit where credential_id = cid and idempotency_key = p_idempotency_key;
  if found then
    if prior.preview_id <> p_preview_id then raise exception 'idempotency_conflict'; end if;
    return jsonb_build_object('auditId', prior.id, 'revision', prior.resulting_revision, 'summary', prior.change->>'summary', 'replayed', true);
  end if;
  if length(p_idempotency_key) not between 8 and 128 or p_idempotency_key is null then raise exception 'invalid_idempotency_key'; end if;
  select * into preview from public.agent_previews where id = p_preview_id and user_id = uid and credential_id = cid;
  if not found then raise exception 'preview_not_found'; end if;
  if preview.applied_at is not null then raise exception 'preview_already_applied'; end if;
  if preview.expires_at <= now() then raise exception 'preview_expired'; end if;
  if not (identity->'scopes' ? (preview.change->>'scope')) then raise exception 'insufficient_scope'; end if;
  if preview.revision <> coalesce((select revision from public.agent_state where user_id = uid),0) then raise exception 'revision_conflict'; end if;
  patch := preview.change->'patch';
  if patch ? 'profile' then
    item := patch->'profile';
    if item = 'null'::jsonb then delete from public.profiles where id = uid;
    else
      insert into public.profiles(id, name, training_age, goal, available_days, volume_landmarks, diet_phase, weight_unit)
      values(uid, item->>'name', item->>'trainingAge', item->>'goal', (item->>'availableDays')::int, item->'volumeLandmarks', item->>'dietPhase', item->>'weightUnit')
      on conflict(id) do update set name=excluded.name, training_age=excluded.training_age, goal=excluded.goal, available_days=excluded.available_days, volume_landmarks=excluded.volume_landmarks, diet_phase=excluded.diet_phase, weight_unit=excluded.weight_unit, updated_at=now();
    end if;
  end if;
  if patch ? 'preferences' then
    item := patch->'preferences';
    insert into public.user_preferences(user_id, favorite_exercises, custom_exercises, custom_splits, onboarding_complete, active_workout)
    values(uid, item->'favoriteExercises', item->'customExercises', item->'customSplits', (item->>'onboardingComplete')::boolean, nullif(item->'activeWorkout','null'::jsonb))
    on conflict(user_id) do update set favorite_exercises=excluded.favorite_exercises, custom_exercises=excluded.custom_exercises, custom_splits=excluded.custom_splits, onboarding_complete=excluded.onboarding_complete, active_workout=excluded.active_workout, updated_at=now();
  end if;
  for item in select value from jsonb_array_elements(coalesce(patch->'mesocycles','[]')) loop
    row_id := item->>'id';
    if exists(select 1 from public.mesocycles where id = row_id and user_id <> uid) then raise exception 'ownership_conflict'; end if;
    insert into public.mesocycles(id, user_id, name, split, duration_weeks, start_week, workouts, volume_progression, muscle_priorities, report, completed_workouts, week_workouts, active, created_at)
    values(row_id, uid, item->>'name', item->>'split', (item->>'durationWeeks')::int, (item->>'startWeek')::int, item->'workouts', item->'volumeProgression', item->'musclePriorities', item->'report', coalesce(item->'completedWorkouts','[]'), coalesce(item->'weekWorkouts','{}'), (item->>'active')::boolean, to_timestamp((item->>'createdAt')::double precision/1000))
    on conflict(id) do update set name=excluded.name, split=excluded.split, duration_weeks=excluded.duration_weeks, start_week=excluded.start_week, workouts=excluded.workouts, volume_progression=excluded.volume_progression, muscle_priorities=excluded.muscle_priorities, report=excluded.report, completed_workouts=excluded.completed_workouts, week_workouts=excluded.week_workouts, active=excluded.active
    where public.mesocycles.user_id = uid;
  end loop;
  for row_id in select jsonb_array_elements_text(coalesce(patch->'deleteMesocycleIds','[]')) loop
    if exists(select 1 from public.workout_history where mesocycle_id = row_id and user_id = uid) or exists(select 1 from public.mesocycles where id = row_id and user_id = uid and jsonb_array_length(coalesce(completed_workouts,'[]')) > 0) then raise exception 'history_is_immutable'; end if;
    delete from public.mesocycles where id = row_id and user_id = uid;
  end loop;
  for item in select value from jsonb_array_elements(coalesce(patch->'history','[]')) loop
    if not exists(select 1 from public.mesocycles where id = item->>'mesocycleId' and user_id = uid) then raise exception 'ownership_conflict'; end if;
    insert into public.workout_history(id, user_id, mesocycle_id, name, day_of_week, exercises, started_at, completed_at, feedback)
    values(item->>'id', uid, item->>'mesocycleId', item->>'name', (item->>'dayOfWeek')::int, item->'exercises', to_timestamp((item->>'startedAt')::double precision/1000), to_timestamp((item->>'completedAt')::double precision/1000), item->'feedback');
  end loop;
  update public.agent_state set epoch = epoch + 1 where user_id = uid returning revision into new_revision;
  update public.agent_previews set applied_at = now() where id = preview.id;
  insert into public.agent_audit(user_id, credential_id, preview_id, idempotency_key, change, resulting_revision)
  values(uid, cid, preview.id, p_idempotency_key, preview.change, new_revision) returning id into audit_id;
  return jsonb_build_object('auditId', audit_id, 'revision', new_revision, 'summary', preview.change->>'summary', 'replayed', false);
end;
$$;

create function public.agent_read_audit(p_token_hash text, p_limit int default 20) returns jsonb language plpgsql security definer set search_path = '' as $$
declare identity jsonb;
begin
  identity := public.agent_authenticate(p_token_hash);
  return coalesce((select jsonb_agg(row) from (select id, change->>'action' as action, change->>'summary' as summary, change->'diff' as diff, change->'undoable' as undoable, resulting_revision as revision, created_at from public.agent_audit where user_id = (identity->>'userId')::uuid order by created_at desc limit least(greatest(p_limit,1),100)) row), '[]'::jsonb);
end;
$$;
create function public.agent_undo_preview(p_token_hash text, p_audit_id uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare identity jsonb; entry public.agent_audit; change jsonb;
begin
  identity := public.agent_authenticate(p_token_hash);
  select * into entry from public.agent_audit where id = p_audit_id and user_id = (identity->>'userId')::uuid;
  if not found then raise exception 'audit_not_found'; end if;
  if not coalesce((entry.change->>'undoable')::boolean,false) then raise exception 'history_is_immutable'; end if;
  if entry.resulting_revision <> (select revision from public.agent_state where user_id = entry.user_id) then raise exception 'undo_conflict'; end if;
  change := entry.change || jsonb_build_object('action','undo', 'patch',entry.change->'inverse', 'inverse',entry.change->'patch', 'summary','Undo: ' || (entry.change->>'summary'), 'diff', jsonb_build_array(jsonb_build_object('path','undo','before',entry.change->'patch','after',entry.change->'inverse')));
  return public.agent_prepare(p_token_hash, entry.resulting_revision, change);
end;
$$;

-- PostgreSQL grants EXECUTE to PUBLIC by default. Revoke every function explicitly.
revoke all on function public.agent_track_write(), public.agent_authenticate(text,boolean), public.agent_read_state(text), public.agent_prepare(text,bigint,jsonb), public.agent_apply(text,uuid,text), public.agent_read_audit(text,int), public.agent_undo_preview(text,uuid) from public, anon, authenticated;
grant execute on function public.agent_authenticate(text,boolean), public.agent_read_state(text), public.agent_prepare(text,bigint,jsonb), public.agent_apply(text,uuid,text), public.agent_read_audit(text,int), public.agent_undo_preview(text,uuid) to service_role;
revoke all on function public.agent_epoch(), public.agent_create_key(text,text,text[],timestamptz), public.agent_list_keys(), public.agent_revoke_key(uuid) from public, anon;
grant execute on function public.agent_epoch(), public.agent_create_key(text,text,text[],timestamptz), public.agent_list_keys(), public.agent_revoke_key(uuid) to authenticated;
