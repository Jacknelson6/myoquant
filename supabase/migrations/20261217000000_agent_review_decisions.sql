-- Weekly review decisions from the connector (#66, owner decision 2026-12-06): decide_review_suggestion applies or
-- dismisses one of Ember's suggestions with the review card's rules (src/lib/review/decide.ts). An Apply writes the
-- plan and weekly_reviews.decisions in one agent_apply; a Dismiss writes only the decisions. Not applied to production
-- without the owner's OK.
--
-- 1. agent_review_json(weekly_reviews): one review as the connector reads it, now with its id. agent_read (latest:
--    20261214000000_agent_ai_reads.sql) and agent_read_state (latest: 20261212000000_agent_share_links.sql) both call it;
--    agent_read_state now carries the reviews too (a write validates against them), and agent_read's reviews part
--    takes an id filter (src/lib/agents/reads.ts readFromSnapshot is the reference meaning).
-- 2. weekly_reviews gets the agent_track_write trigger for updates of decisions only. The app's decision writes
--    (outbox weeklyReview.decisions, which sends the epoch header) are held to the device's epoch and move the
--    revision, so a connector preview or undo made before them conflicts. The weekly review function's insert of a new
--    review is untouched.
-- 3. agent_apply_review_decisions(owner, patch): replaces each patch.reviewDecisions entry's decisions on the caller's
--    own review; anything else is ownership_conflict and stops the apply. agent_apply (latest: 20261212000000) calls it.

create or replace function public.agent_review_json(r public.weekly_reviews) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('id', r.id, 'mesocycleId', r.mesocycle_id, 'week', r.week, 'summary', r.summary, 'proposals', r.proposals,
    'decisions', r.decisions, 'createdAt', floor(extract(epoch from r.created_at)*1000));
$$;

drop trigger if exists agent_weekly_reviews_write on public.weekly_reviews;
create trigger agent_weekly_reviews_write before update of decisions on public.weekly_reviews
  for each row execute function public.agent_track_write();

create or replace function public.agent_apply_review_decisions(p_owner uuid, p_patch jsonb) returns void language plpgsql set search_path = '' as $$
declare item jsonb;
begin
  for item in select value from jsonb_array_elements(coalesce(p_patch->'reviewDecisions','[]')) loop
    if jsonb_typeof(item->'decisions') <> 'object' then raise exception 'ownership_conflict'; end if;
    update public.weekly_reviews r set decisions = item->'decisions' where r.id::text = item->>'id' and r.user_id = p_owner;
    if not found then raise exception 'ownership_conflict'; end if;
  end loop;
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
    'weeklyReviews', coalesce((select jsonb_agg(public.agent_review_json(r) order by r.created_at desc, r.id) from public.weekly_reviews r where r.user_id = uid), '[]'::jsonb)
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
  perform public.agent_apply_history_feedback(uid, patch->'historyFeedback');
  perform public.agent_apply_shares(uid, patch);
  perform public.agent_apply_review_decisions(uid, patch);
  update public.agent_state set epoch = epoch + 1 where user_id = uid returning revision into new_revision;
  update public.agent_previews set applied_at = now() where id = preview.id;
  insert into public.agent_audit(user_id, credential_id, preview_id, idempotency_key, change, resulting_revision)
  values(uid, cid, preview.id, p_idempotency_key, preview.change, new_revision) returning id into audit_id;
  return jsonb_build_object('auditId', audit_id, 'revision', new_revision, 'summary', preview.change->>'summary', 'replayed', false);
end;
$$;

-- The helpers are internal to the definer functions (which run as their owner). The connector functions stay service-only.
revoke all on function public.agent_review_json(public.weekly_reviews), public.agent_apply_review_decisions(uuid, jsonb) from public, anon, authenticated, service_role;
revoke all on function public.agent_read(text, jsonb), public.agent_read_state(text), public.agent_apply(text, uuid, text) from public, anon, authenticated;
grant execute on function public.agent_read(text, jsonb), public.agent_read_state(text), public.agent_apply(text, uuid, text) to service_role;

notify pgrst, 'reload schema';
