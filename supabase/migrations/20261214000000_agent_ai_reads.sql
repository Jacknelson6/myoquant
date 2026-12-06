-- New AI reads (#73): agent_read gains three read-only parts, with the same meaning as
-- src/lib/agents/reads.ts readFromSnapshot (tests/agent-reads.test.ts holds them together):
--   progressSeen: user_preferences.progress_seen as stored (finished lessons, tips shown), for get_learning and the
--                 lesson XP in get_progress;
--   reviews:      the lifter's weekly_reviews, newest first, optionally of one plan, paged, with reviewsTotal;
--   wearable:     the lifter's wearable link (provider and status) or null. Never a reading: recovery data never
--                 reaches an AI system (Oura API agreement, ADR 0004), so recovery_days is not read.
-- agent_read_state is unchanged; these parts are read only and never written by agent_apply.
-- No new function, so no new grants: agent_read keeps 20261213000000's service-only execute.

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
  if coalesce((p_read->>'progressSeen')::boolean, false) then
    result := result || jsonb_build_object('progressSeen', coalesce((select p.progress_seen from public.user_preferences p where p.user_id = uid), '{}'::jsonb));
  end if;
  if jsonb_typeof(p_read->'reviews') = 'object' then
    select count(*) into total from public.weekly_reviews r
      where r.user_id = uid and (p_read->'reviews'->>'mesocycleId' is null or r.mesocycle_id = p_read->'reviews'->>'mesocycleId');
    select coalesce(jsonb_agg(jsonb_build_object('mesocycleId', r.mesocycle_id, 'week', r.week, 'summary', r.summary, 'proposals', r.proposals,
        'decisions', r.decisions, 'createdAt', floor(extract(epoch from r.created_at)*1000)) order by r.created_at desc, r.id), '[]'::jsonb) into rows
      from (select * from public.weekly_reviews w
            where w.user_id = uid and (p_read->'reviews'->>'mesocycleId' is null or w.mesocycle_id = p_read->'reviews'->>'mesocycleId')
            order by w.created_at desc, w.id offset coalesce((p_read->'reviews'->>'offset')::int, 0) limit (p_read->'reviews'->>'limit')::int) r;
    result := result || jsonb_build_object('weeklyReviews', rows, 'reviewsTotal', total);
  end if;
  if coalesce((p_read->>'wearable')::boolean, false) then
    -- The link only (provider and status). recovery_days is never read here: recovery data never reaches an AI (ADR 0004).
    result := result || jsonb_build_object('wearable', (select jsonb_build_object('provider', c.provider, 'status', c.status)
      from public.wearable_connections c where c.user_id = uid order by c.connected_at desc limit 1));
  end if;
  return result;
end;
$$;
