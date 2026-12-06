-- Fast connector reads (#69).
--
-- agent_read returns only the parts of the lifter's data a tool asks for (profile, preferences, all or some plans,
-- one page of history by plan and date range, share links) with the same shapes as agent_read_state, which stays as
-- is for writes and full exports. src/lib/agents/reads.ts readFromSnapshot is the reference meaning of a request.
--
-- agent_authorize replaces the edge function's agent_grant_hash + agent_authenticate pair with one round trip: the
-- grant lookup, revocation, expiry and rate checks, plus a state key that changes whenever the lifter's data does
-- (revision and epoch, and a hash of the in-progress workout, whose saves do not move the revision). The connector
-- keys its cached analytics and progress on it.

-- History rows for one owner matching a read request, before offset and limit. Unless raw, rows already present as a
-- plan's completed slot (same plan and completedAt) are left out, as analytics.trainingHistory does.
create or replace function public.agent_history_rows(p_owner uuid, p_filter jsonb) returns setof public.workout_history
language sql stable set search_path = '' as $$
  select h.* from public.workout_history h
  where h.user_id = p_owner
    and (p_filter->>'mesocycleId' is null or h.mesocycle_id = p_filter->>'mesocycleId')
    and (p_filter->>'from' is null or h.completed_at >= to_timestamp((p_filter->>'from')::double precision / 1000))
    and (p_filter->>'to' is null or h.completed_at < to_timestamp(((p_filter->>'to')::double precision + 1) / 1000))
    and (not coalesce((p_filter->>'withNotes')::boolean, false) or coalesce(h.feedback->>'notes', '') ~ '\S')
    and (coalesce((p_filter->>'raw')::boolean, false) or h.mesocycle_id is null or not exists(
      select 1 from public.mesocycles m cross join lateral jsonb_array_elements(coalesce(m.completed_workouts, '[]'::jsonb)) c
      where m.id = h.mesocycle_id and m.user_id = p_owner
        and (c->>'completedAt')::numeric = floor(extract(epoch from h.completed_at) * 1000)));
$$;

-- One history row as the connector sees it (agent_read_state's history element).
create or replace function public.agent_history_json(h public.workout_history) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object('id', h.id, 'mesocycleId', h.mesocycle_id, 'name', h.name, 'dayOfWeek', h.day_of_week,
    'exercises', h.exercises, 'startedAt', floor(extract(epoch from h.started_at)*1000), 'completedAt', floor(extract(epoch from h.completed_at)*1000),
    'completed', true, 'feedback', h.feedback));
$$;

create or replace function public.agent_read(p_token_hash text, p_read jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare identity jsonb; uid uuid; result jsonb; filter jsonb := p_read->'history'; plan_ids text[]; total bigint; rows jsonb;
begin
  identity := public.agent_authenticate(p_token_hash);
  uid := (identity->>'userId')::uuid;
  insert into public.agent_state(user_id) values(uid) on conflict do nothing;
  select jsonb_build_object('revision', s.revision, 'epoch', s.epoch) into result from public.agent_state s where s.user_id = uid;
  if coalesce((p_read->>'profile')::boolean, false) then
    result := result || jsonb_build_object('profile', (select public.agent_profile_json(p) from public.profiles p where p.id = uid));
  end if;
  if coalesce((p_read->>'preferences')::boolean, false) then
    result := result || jsonb_build_object('preferences', coalesce((select public.agent_preferences_json(p) from public.user_preferences p where p.user_id = uid),
      '{"favoriteExercises":[],"customExercises":[],"customSplits":[],"onboardingComplete":false,"activeWorkout":null}'::jsonb));
  end if;
  if jsonb_typeof(p_read->'plans') = 'object' then
    plan_ids := array(select jsonb_array_elements_text(coalesce(p_read->'plans'->'ids', '[]'::jsonb)));
  end if;
  if p_read->'plans' = 'true'::jsonb or plan_ids is not null then
    result := result || jsonb_build_object('mesocycles', coalesce((select jsonb_agg(public.agent_plan_json(m) order by m.created_at desc)
      from public.mesocycles m where m.user_id = uid and (plan_ids is null or m.id = any(plan_ids))), '[]'::jsonb));
  end if;
  if jsonb_typeof(filter) = 'object' then
    select count(*) into total from public.agent_history_rows(uid, filter);
    select coalesce(jsonb_agg(public.agent_history_json(h) order by h.completed_at desc, h.id), '[]'::jsonb) into rows
      from (select * from public.agent_history_rows(uid, filter) r order by r.completed_at desc, r.id
            offset coalesce((filter->>'offset')::int, 0) limit (filter->>'limit')::int) h;
    result := result || jsonb_build_object('history', rows, 'historyTotal', total);
  end if;
  if coalesce((p_read->>'shares')::boolean, false) then
    result := result || jsonb_build_object('shares', coalesce((select jsonb_agg(jsonb_build_object('slug', sh.slug, 'mesocycleId', sh.mesocycle_id,
      'createdAt', floor(extract(epoch from sh.created_at)*1000), 'revokedAt', floor(extract(epoch from sh.revoked_at)*1000)) order by sh.created_at desc)
      from public.plan_shares sh where sh.user_id = uid), '[]'::jsonb));
  end if;
  return result;
end;
$$;

-- One round trip per connector request: grant, revocation, expiry and rate checks (agent_authenticate counting the
-- request), and the state key. Null when the (user, client) pair has no grant.
create or replace function public.agent_authorize(p_user_id uuid, p_client_id text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare hash text; identity jsonb; state_key text;
begin
  select token_hash into hash from public.agent_credentials where user_id = p_user_id and oauth_client_id = p_client_id;
  if hash is null then return null; end if;
  identity := public.agent_authenticate(hash, true);
  insert into public.agent_state(user_id) values(p_user_id) on conflict do nothing;
  select s.revision || ':' || s.epoch || ':' || md5(coalesce((select p.active_workout::text from public.user_preferences p where p.user_id = p_user_id), ''))
    into state_key from public.agent_state s where s.user_id = p_user_id;
  return identity || jsonb_build_object('tokenHash', hash, 'stateKey', state_key);
end;
$$;

revoke all on function public.agent_history_rows(uuid, jsonb), public.agent_history_json(public.workout_history) from public, anon, authenticated, service_role;
revoke all on function public.agent_read(text, jsonb), public.agent_authorize(uuid, text) from public, anon, authenticated;
grant execute on function public.agent_read(text, jsonb), public.agent_authorize(uuid, text) to service_role;
