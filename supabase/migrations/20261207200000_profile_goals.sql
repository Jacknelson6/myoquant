-- The lifter's ranked goals (Settings > Profile > Goal), most important first: 1 to 4 of hypertrophy, strength,
-- fat-loss, maintenance, no repeats. profiles.goal stays the single engine goal older readers use (the first ranked
-- goal the engine knows; src/lib/training/goals.ts). Null means a profile from before the list: it reads as [goal].
-- The app writes the column through the outbox like every other profile field (ADR 0001) and reads it back through
-- app_cloud_snapshot (to_jsonb of the row, so no change there). Existing owner RLS, grants and the agent_track_write
-- trigger already cover a new column. agent_read_state and agent_apply are replaced (copied from
-- 20261207000000_profile_notes.sql, the latest applied definitions) so the MCP connector reads the ranked goals in
-- get_profile and can change them through update_settings.
-- Apply this before shipping the app change: the Goal sheet always writes the goals column.
-- NOTE: 20261207100000_day_schedule.sql (feat/day-schedule) also replaces agent_read_state from the notes copy. Whichever
-- lands second must carry both changes (the goals clause above and that migration's preferences change).
alter table public.profiles add column if not exists goals text[];
-- A check constraint cannot hold a subquery, so the no-repeats rule lives in an immutable helper.
create or replace function public.profile_goals_valid(g text[]) returns boolean language sql immutable set search_path = '' as $$
  select g is null or (
    cardinality(g) between 1 and 4
    and g <@ array['hypertrophy', 'strength', 'fat-loss', 'maintenance']::text[]
    and cardinality(g) = (select count(distinct x) from unnest(g) as x)
  );
$$;
alter table public.profiles drop constraint if exists profiles_goals_allowed;
alter table public.profiles add constraint profiles_goals_allowed check (public.profile_goals_valid(goals));

create or replace function public.agent_read_state(p_token_hash text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare identity jsonb; uid uuid; result jsonb;
begin
  identity := public.agent_authenticate(p_token_hash);
  uid := (identity->>'userId')::uuid;
  insert into public.agent_state(user_id) values(uid) on conflict do nothing;
  select jsonb_build_object(
    'revision', s.revision, 'epoch', s.epoch,
    'profile', (select jsonb_build_object('name', coalesce(p.name,''), 'trainingAge', coalesce(p.training_age,'intermediate'), 'goal', coalesce(p.goal,'hypertrophy'), 'availableDays', coalesce(p.available_days,4), 'volumeLandmarks', coalesce(p.volume_landmarks,'{}'), 'dietPhase', coalesce(p.diet_phase,'maintenance'), 'weightUnit', coalesce(p.weight_unit,'kg'), 'autoProgression', coalesce(p.auto_progression,true)) || case when coalesce(p.notes,'') <> '' then jsonb_build_object('notes', p.notes) else '{}'::jsonb end || case when p.goals is not null then jsonb_build_object('goals', to_jsonb(p.goals)) else '{}'::jsonb end from public.profiles p where p.id = uid),
    'preferences', coalesce((select jsonb_build_object('favoriteExercises', coalesce(p.favorite_exercises,'[]'), 'customExercises', coalesce(p.custom_exercises,'[]'), 'customSplits', coalesce(p.custom_splits,'[]'), 'onboardingComplete', coalesce(p.onboarding_complete,false), 'activeWorkout', p.active_workout) from public.user_preferences p where p.user_id = uid), '{"favoriteExercises":[],"customExercises":[],"customSplits":[],"onboardingComplete":false,"activeWorkout":null}'::jsonb),
    'mesocycles', coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', m.id, 'name', m.name, 'split', m.split, 'durationWeeks', m.duration_weeks, 'startWeek', m.start_week, 'workouts', coalesce(m.workouts,'[]'), 'volumeProgression', coalesce(m.volume_progression,'{}'), 'createdAt', floor(extract(epoch from m.created_at)*1000), 'active', coalesce(m.active,false), 'musclePriorities', m.muscle_priorities, 'report', m.report, 'completedWorkouts', coalesce(m.completed_workouts,'[]'), 'weekWorkouts', m.week_workouts)) order by m.created_at desc) from public.mesocycles m where m.user_id = uid), '[]'::jsonb),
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
    else
      insert into public.profiles(id, name, training_age, goal, available_days, volume_landmarks, diet_phase, weight_unit, auto_progression, notes, goals)
      values(uid, item->>'name', item->>'trainingAge', item->>'goal', (item->>'availableDays')::int, item->'volumeLandmarks', item->>'dietPhase', item->>'weightUnit', coalesce((item->>'autoProgression')::boolean, true), nullif(item->>'notes',''), case when jsonb_typeof(item->'goals') = 'array' then array(select jsonb_array_elements_text(item->'goals')) end)
      on conflict(id) do update set name=excluded.name, training_age=excluded.training_age, goal=excluded.goal, available_days=excluded.available_days, volume_landmarks=excluded.volume_landmarks, diet_phase=excluded.diet_phase, weight_unit=excluded.weight_unit, auto_progression=excluded.auto_progression, notes=excluded.notes, goals=excluded.goals, updated_at=now();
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
