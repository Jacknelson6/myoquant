-- Rest day check-ins for the AI connector (spec #81, ticket #88). Not applied to production without the owner's OK.
-- The lifter's own answers (soreness, sleep, energy), not wearable data: recovery_days (Oura) is still never read
-- here (ADR 0004).
--
-- 1. agent_rest_checkin_json(rest_checkins): one check-in as the connector reads it ({day, soreness, sleep?, energy?,
--    updatedAt}; src/lib/agents/reads.ts RestCheckin).
-- 2. agent_read_state and agent_read (latest: 20261217000000_agent_review_decisions.sql) also carry restCheckins,
--    newest day first; agent_read only when the request asks for them (restCheckins: true).
-- 3. agent_apply_rest_checkins(owner, patch): upserts each patch.restCheckins entry on (user_id, day) and deletes each
--    patch.deleteRestCheckinDays day of the caller's own (log_rest_checkin and its undo). agent_apply is NOT replaced:
--    both of its versions (20261217000000, and the 4-argument one in 20261218100000_recovering_well.sql) call
--    agent_apply_review_decisions(uid, patch) with the whole patch, so that helper now also applies check-ins.
--    The rest_checkins agent_track_write trigger (20261218000000) moves the revision as for every app table.

create or replace function public.agent_rest_checkin_json(r public.rest_checkins) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object('day', r.day::text, 'soreness', r.soreness, 'sleep', r.sleep, 'energy', r.energy, 'updatedAt', r.updated_at));
$$;

create or replace function public.agent_apply_rest_checkins(p_owner uuid, p_patch jsonb) returns void language plpgsql set search_path = '' as $$
declare item jsonb; day_text text;
begin
  for item in select value from jsonb_array_elements(coalesce(p_patch->'restCheckins','[]')) loop
    insert into public.rest_checkins(user_id, day, soreness, sleep, energy, updated_at)
    values (p_owner, (item->>'day')::date, coalesce(item->'soreness', '{}'::jsonb), item->>'sleep', item->>'energy', coalesce((item->>'updatedAt')::bigint, 0))
    on conflict (user_id, day) do update set soreness = excluded.soreness, sleep = excluded.sleep, energy = excluded.energy, updated_at = excluded.updated_at;
  end loop;
  for day_text in select jsonb_array_elements_text(coalesce(p_patch->'deleteRestCheckinDays','[]')) loop
    delete from public.rest_checkins where user_id = p_owner and day = day_text::date;
  end loop;
end;
$$;

-- Same body as 20261217000000_agent_review_decisions plus the check-ins (see 3 above).
create or replace function public.agent_apply_review_decisions(p_owner uuid, p_patch jsonb) returns void language plpgsql set search_path = '' as $$
declare item jsonb;
begin
  for item in select value from jsonb_array_elements(coalesce(p_patch->'reviewDecisions','[]')) loop
    if jsonb_typeof(item->'decisions') <> 'object' then raise exception 'ownership_conflict'; end if;
    update public.weekly_reviews r set decisions = item->'decisions' where r.id::text = item->>'id' and r.user_id = p_owner;
    if not found then raise exception 'ownership_conflict'; end if;
  end loop;
  perform public.agent_apply_rest_checkins(p_owner, p_patch);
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
    'history', coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', h.id, 'mesocycleId', h.mesocycle_id, 'name', h.name, 'dayOfWeek', h.day_of_week, 'exercises', h.exercises, 'startedAt', floor(extract(epoch from h.started_at)*1000), 'completedAt', floor(extract(epoch from h.completed_at)*1000), 'completed', true, 'feedback', h.feedback)) order by h.completed_at desc) from public.workout_history h where h.user_id = uid), '[]'::jsonb),
    'shares', coalesce((select jsonb_agg(jsonb_build_object('slug', sh.slug, 'mesocycleId', sh.mesocycle_id, 'createdAt', floor(extract(epoch from sh.created_at)*1000), 'revokedAt', floor(extract(epoch from sh.revoked_at)*1000)) order by sh.created_at desc) from public.plan_shares sh where sh.user_id = uid), '[]'::jsonb),
    'weeklyReviews', coalesce((select jsonb_agg(public.agent_review_json(r) order by r.created_at desc, r.id) from public.weekly_reviews r where r.user_id = uid), '[]'::jsonb),
    'restCheckins', coalesce((select jsonb_agg(public.agent_rest_checkin_json(c) order by c.day desc) from public.rest_checkins c where c.user_id = uid), '[]'::jsonb)
  ) into result from public.agent_state s where s.user_id = uid;
  return result;
end;
$$;

create or replace function public.agent_read(p_token_hash text, p_read jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare identity jsonb; uid uuid; result jsonb; filter jsonb := p_read->'history'; plan_ids text[]; total bigint; rows jsonb; reviews jsonb := p_read->'reviews';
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
  if coalesce((p_read->>'progressSeen')::boolean, false) then
    result := result || jsonb_build_object('progressSeen', coalesce((select p.progress_seen from public.user_preferences p where p.user_id = uid), '{}'::jsonb));
  end if;
  if jsonb_typeof(reviews) = 'object' then
    select count(*) into total from public.weekly_reviews r
      where r.user_id = uid and (reviews->>'mesocycleId' is null or r.mesocycle_id = reviews->>'mesocycleId')
        and (reviews->>'id' is null or r.id::text = reviews->>'id');
    select coalesce(jsonb_agg(public.agent_review_json(r) order by r.created_at desc, r.id), '[]'::jsonb) into rows
      from (select * from public.weekly_reviews w
            where w.user_id = uid and (reviews->>'mesocycleId' is null or w.mesocycle_id = reviews->>'mesocycleId')
              and (reviews->>'id' is null or w.id::text = reviews->>'id')
            order by w.created_at desc, w.id offset coalesce((reviews->>'offset')::int, 0) limit (reviews->>'limit')::int) r;
    result := result || jsonb_build_object('weeklyReviews', rows, 'reviewsTotal', total);
  end if;
  if coalesce((p_read->>'wearable')::boolean, false) then
    -- The link only (provider and status). recovery_days is never read here: recovery data never reaches an AI (ADR 0004).
    result := result || jsonb_build_object('wearable', (select jsonb_build_object('provider', c.provider, 'status', c.status)
      from public.wearable_connections c where c.user_id = uid order by c.connected_at desc limit 1));
  end if;
  if coalesce((p_read->>'restCheckins')::boolean, false) then
    -- The lifter's own Rest day check-ins, never recovery_days (ADR 0004).
    result := result || jsonb_build_object('restCheckins', coalesce((select jsonb_agg(public.agent_rest_checkin_json(c) order by c.day desc)
      from public.rest_checkins c where c.user_id = uid), '[]'::jsonb));
  end if;
  return result;
end;
$$;

-- The helpers are internal to the definer functions. The connector functions stay service-only.
revoke all on function public.agent_rest_checkin_json(public.rest_checkins), public.agent_apply_rest_checkins(uuid, jsonb),
  public.agent_apply_review_decisions(uuid, jsonb) from public, anon, authenticated, service_role;
revoke all on function public.agent_read(text, jsonb), public.agent_read_state(text) from public, anon, authenticated;
grant execute on function public.agent_read(text, jsonb), public.agent_read_state(text) to service_role;

notify pgrst, 'reload schema';
