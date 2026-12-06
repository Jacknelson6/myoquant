-- Share links from the connector (#71, create_share_link / revoke_share_link / list_share_links). The connector writes
-- the same plan_shares rows the app's Share plan writes (outbox planShare.upsert), so get_plan_share and the public
-- /p page treat both alike.
--
-- agent_read_state is 20261209000000_agent_shared_rows.sql's definition plus the caller's own links (no snapshots).
-- agent_apply is 20261211200000_agent_workout_note.sql's definition plus one line calling agent_apply_shares.
-- plan_shares has no agent_track_write trigger (the app's share writes do not move the revision), so the helper moves
-- the revision itself when it writes: stale previews conflict and undo sees later share changes.

-- Upserts patch.shares (live again, like the app's upsert by slug) and revokes patch.revokeShares, for the caller's own
-- rows and plans only. Anything else stops the apply.
create or replace function public.agent_apply_shares(p_owner uuid, p_patch jsonb) returns void language plpgsql set search_path = '' as $$
declare item jsonb; share_slug text; wrote boolean := false;
begin
  for item in select value from jsonb_array_elements(coalesce(p_patch->'shares','[]')) loop
    if not exists(select 1 from public.mesocycles where id = item->>'mesocycleId' and user_id = p_owner) then raise exception 'ownership_conflict'; end if;
    insert into public.plan_shares(slug, user_id, mesocycle_id, snapshot) values(item->>'slug', p_owner, item->>'mesocycleId', item->'snapshot')
    on conflict (slug) do update set mesocycle_id = excluded.mesocycle_id, snapshot = excluded.snapshot, revoked_at = null
      where public.plan_shares.user_id = p_owner;
    if not found then raise exception 'ownership_conflict'; end if;
    wrote := true;
  end loop;
  for share_slug in select jsonb_array_elements_text(coalesce(p_patch->'revokeShares','[]')) loop
    update public.plan_shares s set revoked_at = now() where s.slug = share_slug and s.user_id = p_owner and s.revoked_at is null;
    if not found then raise exception 'ownership_conflict'; end if;
    wrote := true;
  end loop;
  if wrote then update public.agent_state set revision = revision + 1 where user_id = p_owner; end if;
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
    'shares', coalesce((select jsonb_agg(jsonb_build_object('slug', sh.slug, 'mesocycleId', sh.mesocycle_id, 'createdAt', floor(extract(epoch from sh.created_at)*1000), 'revokedAt', floor(extract(epoch from sh.revoked_at)*1000)) order by sh.created_at desc) from public.plan_shares sh where sh.user_id = uid), '[]'::jsonb)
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
  perform public.agent_apply_history_feedback(uid, patch->'historyFeedback');
  perform public.agent_apply_shares(uid, patch);
  update public.agent_state set epoch = epoch + 1 where user_id = uid returning revision into new_revision;
  update public.agent_previews set applied_at = now() where id = preview.id;
  insert into public.agent_audit(user_id, credential_id, preview_id, idempotency_key, change, resulting_revision)
  values(uid, cid, preview.id, p_idempotency_key, preview.change, new_revision) returning id into audit_id;
  return jsonb_build_object('auditId', audit_id, 'revision', new_revision, 'summary', preview.change->>'summary', 'replayed', false);
end;
$$;


-- The helper is internal to agent_apply (which runs as its owner). The connector functions stay service-only.
revoke all on function public.agent_apply_shares(uuid, jsonb) from public, anon, authenticated, service_role;
revoke all on function public.agent_read_state(text), public.agent_apply(text, uuid, text) from public, anon, authenticated;
grant execute on function public.agent_read_state(text), public.agent_apply(text, uuid, text) to service_role;

notify pgrst, 'reload schema';
