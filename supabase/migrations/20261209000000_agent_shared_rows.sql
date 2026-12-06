-- One shared definition of the connector's rows (#68). agent_read_state and agent_apply stop carrying their own copy
-- of the profile, preferences and plan shapes: each row has one pair of functions, read out (row to connector JSON)
-- and write in (connector JSON to the row's columns), and both connector functions call them.
--
-- Adding a synced column from now on: add one line to the matching _json function and one line to the matching
-- _columns function in a new migration. agent_read_state and agent_apply are not copied again.
-- tests/agent-rows.test.ts fails when a column the app syncs (src/lib/cloud-rows.ts) is missing from either side.
--
-- What this adds over 20261207200000_profile_goals.sql (the latest applied read and apply):
--   - plan training state (training_state: adaptiveSets, decidedWeeks, recoveryWeeks, dismissedProposals,
--     skippedWorkouts) is read into each plan and written back, so connector changes land in the column the app writes
--     (before, the connector never saw it and its writes left it untouched);
--   - profiles.recovery_adjusts is read (as recoveryAdjusts, only when off, like the app's `!== false`) and written.
-- Existing tools see the same JSON otherwise. The day schedule column (20261207100000_day_schedule.sql on
-- feat/day-schedule) is not on this branch; when it lands it is one line in agent_preferences_json.
-- Previews prepared before this migration carry an inverse without training state; undoing one clears that plan's
-- training state. Previews expire within minutes, so apply this when no connector change is pending.

-- The engine state keys that live in mesocycles.training_state (src/lib/cloud-rows.ts trainingStateOf).
create or replace function public.agent_plan_state_keys() returns text[] language sql immutable set search_path = '' as $$
  select array['adaptiveSets', 'decidedWeeks', 'recoveryWeeks', 'dismissedProposals', 'skippedWorkouts']::text[];
$$;

-- Profile row, read out.
create or replace function public.agent_profile_json(p public.profiles) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('name', coalesce(p.name,''), 'trainingAge', coalesce(p.training_age,'intermediate'), 'goal', coalesce(p.goal,'hypertrophy'),
      'availableDays', coalesce(p.available_days,4), 'volumeLandmarks', coalesce(p.volume_landmarks,'{}'), 'dietPhase', coalesce(p.diet_phase,'maintenance'),
      'weightUnit', coalesce(p.weight_unit,'kg'), 'autoProgression', coalesce(p.auto_progression,true))
    || case when coalesce(p.notes,'') <> '' then jsonb_build_object('notes', p.notes) else '{}'::jsonb end
    || case when p.goals is not null then jsonb_build_object('goals', to_jsonb(p.goals)) else '{}'::jsonb end
    || case when p.recovery_adjusts = false then jsonb_build_object('recoveryAdjusts', false) else '{}'::jsonb end;
$$;

-- Profile row, written in: the columns an apply sets (keys are column names).
create or replace function public.agent_profile_columns(item jsonb) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('name', item->>'name', 'training_age', item->>'trainingAge', 'goal', item->>'goal',
    'available_days', (item->>'availableDays')::int, 'volume_landmarks', item->'volumeLandmarks', 'diet_phase', item->>'dietPhase',
    'weight_unit', item->>'weightUnit', 'auto_progression', coalesce((item->>'autoProgression')::boolean, true),
    'recovery_adjusts', coalesce((item->>'recoveryAdjusts')::boolean, true), 'notes', nullif(item->>'notes',''),
    'goals', case when jsonb_typeof(item->'goals') = 'array' then item->'goals' end, 'updated_at', now());
$$;

-- Preferences row, read out (the connector's view; progress_seen stays app-only).
create or replace function public.agent_preferences_json(p public.user_preferences) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('favoriteExercises', coalesce(p.favorite_exercises,'[]'), 'customExercises', coalesce(p.custom_exercises,'[]'),
    'customSplits', coalesce(p.custom_splits,'[]'), 'onboardingComplete', coalesce(p.onboarding_complete,false), 'activeWorkout', p.active_workout);
$$;

-- Preferences row, written in.
create or replace function public.agent_preferences_columns(item jsonb) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('favorite_exercises', item->'favoriteExercises', 'custom_exercises', item->'customExercises',
    'custom_splits', item->'customSplits', 'onboarding_complete', (item->>'onboardingComplete')::boolean,
    'active_workout', nullif(item->'activeWorkout','null'::jsonb), 'updated_at', now());
$$;

-- Plan row, read out: the plan columns plus the engine state keys spread onto the plan, as the app's Mesocycle holds them.
create or replace function public.agent_plan_json(m public.mesocycles) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object('id', m.id, 'name', m.name, 'split', m.split, 'durationWeeks', m.duration_weeks, 'startWeek', m.start_week,
      'workouts', coalesce(m.workouts,'[]'), 'volumeProgression', coalesce(m.volume_progression,'{}'), 'createdAt', floor(extract(epoch from m.created_at)*1000),
      'active', coalesce(m.active,false), 'musclePriorities', m.muscle_priorities, 'report', m.report, 'completedWorkouts', coalesce(m.completed_workouts,'[]'),
      'weekWorkouts', m.week_workouts))
    || coalesce((select jsonb_object_agg(e.key, e.value) from jsonb_each(coalesce(m.training_state,'{}'::jsonb)) e
      where e.key = any(public.agent_plan_state_keys()) and e.value <> 'null'::jsonb), '{}'::jsonb);
$$;

-- Plan row, written in. Keys absent from the plan are left out of training_state, as the app's trainingStateOf does.
create or replace function public.agent_plan_columns(item jsonb) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('id', item->>'id', 'name', item->>'name', 'split', item->>'split', 'duration_weeks', (item->>'durationWeeks')::int,
    'start_week', (item->>'startWeek')::int, 'workouts', item->'workouts', 'volume_progression', item->'volumeProgression',
    'muscle_priorities', item->'musclePriorities', 'report', item->'report', 'completed_workouts', coalesce(item->'completedWorkouts','[]'),
    'week_workouts', coalesce(item->'weekWorkouts','{}'), 'active', (item->>'active')::boolean,
    'created_at', to_timestamp((item->>'createdAt')::double precision/1000),
    'training_state', coalesce((select jsonb_object_agg(k, item->k) from unnest(public.agent_plan_state_keys()) k
      where item->k is not null and item->k <> 'null'::jsonb), '{}'::jsonb));
$$;

-- Upserts one owned row from a _columns result plus its owner column. Only the named columns are written, so app-only
-- columns (progress_seen, and anything a later migration adds without a _columns line) are left untouched. On conflict
-- the row must belong to the same owner; `insert_only` columns (created_at) keep their first value.
-- Column names are the fixed keys of the _columns functions above (quoted with %I), never keys from the caller's JSON.
create or replace function public.agent_upsert_row(p_table text, p_owner_column text, p_owner uuid, p_columns jsonb, p_insert_only text[] default '{}')
returns void language plpgsql set search_path = '' as $$
declare cols text; sets text; key_column text := case when p_table = 'user_preferences' then 'user_id' else 'id' end; payload jsonb;
begin
  if p_table not in ('profiles', 'user_preferences', 'mesocycles') then raise exception 'unexpected_table'; end if;
  payload := p_columns || jsonb_build_object(p_owner_column, p_owner);
  select string_agg(format('%I', k), ', '),
         string_agg(format('%1$I = excluded.%1$I', k), ', ') filter (where k <> all(array[key_column, p_owner_column] || p_insert_only))
    into cols, sets from jsonb_object_keys(payload) k;
  execute format('insert into public.%1$I(%2$s) select %2$s from jsonb_populate_record(null::public.%1$I, $1) on conflict(%3$I) do update set %4$s where public.%1$I.%5$I = $2',
    p_table, cols, key_column, sets, p_owner_column) using payload, p_owner;
end;
$$;

create or replace function public.agent_read_state(p_token_hash text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare identity jsonb; uid uuid; result jsonb;
begin
  identity := public.agent_authenticate(p_token_hash);
  uid := (identity->>'userId')::uuid;
  insert into public.agent_state(user_id) values(uid) on conflict do nothing;
  select jsonb_build_object(
    'revision', s.revision, 'epoch', s.epoch,
    'profile', (select public.agent_profile_json(p) from public.profiles p where p.id = uid),
    'preferences', coalesce((select public.agent_preferences_json(p) from public.user_preferences p where p.user_id = uid), '{"favoriteExercises":[],"customExercises":[],"customSplits":[],"onboardingComplete":false,"activeWorkout":null}'::jsonb),
    'mesocycles', coalesce((select jsonb_agg(public.agent_plan_json(m) order by m.created_at desc) from public.mesocycles m where m.user_id = uid), '[]'::jsonb),
    'history', coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', h.id, 'mesocycleId', h.mesocycle_id, 'name', h.name, 'dayOfWeek', h.day_of_week, 'exercises', h.exercises, 'startedAt', floor(extract(epoch from h.started_at)*1000), 'completedAt', floor(extract(epoch from h.completed_at)*1000), 'completed', true, 'feedback', h.feedback)) order by h.completed_at desc) from public.workout_history h where h.user_id = uid), '[]'::jsonb)
  ) into result from public.agent_state s where s.user_id = uid;
  return result;
end;
$$;

create or replace function public.agent_apply(p_token_hash text, p_preview_id uuid, p_idempotency_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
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
    else perform public.agent_upsert_row('profiles', 'id', uid, public.agent_profile_columns(item));
    end if;
  end if;
  if patch ? 'preferences' then
    perform public.agent_upsert_row('user_preferences', 'user_id', uid, public.agent_preferences_columns(patch->'preferences'));
  end if;
  for item in select value from jsonb_array_elements(coalesce(patch->'mesocycles','[]')) loop
    row_id := item->>'id';
    if exists(select 1 from public.mesocycles where id = row_id and user_id <> uid) then raise exception 'ownership_conflict'; end if;
    perform public.agent_upsert_row('mesocycles', 'user_id', uid, public.agent_plan_columns(item), array['created_at']);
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

-- The row helpers are internal to the connector functions (which run as their owner): nobody calls them directly.
revoke all on function public.agent_plan_state_keys(), public.agent_profile_json(public.profiles), public.agent_profile_columns(jsonb),
  public.agent_preferences_json(public.user_preferences), public.agent_preferences_columns(jsonb), public.agent_plan_json(public.mesocycles),
  public.agent_plan_columns(jsonb), public.agent_upsert_row(text,text,uuid,jsonb,text[]) from public, anon, authenticated, service_role;
