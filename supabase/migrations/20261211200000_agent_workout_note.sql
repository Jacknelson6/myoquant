-- A note on a finished workout from the connector (#72, set_workout_note). The plan's record already travels in the
-- plan row; the history row's feedback is the one part of a finished workout the connector may now replace. Its sets,
-- times and plan stay immutable: patch.historyFeedback names existing rows of the caller and sets only `feedback`.
--
-- agent_apply is 20261209000000_agent_shared_rows.sql's definition plus the historyFeedback loop, nothing else.

-- Replaces the feedback of the caller's own history rows. A row that is missing or belongs to someone else stops the apply.
create or replace function public.agent_apply_history_feedback(p_owner uuid, p_items jsonb) returns void language plpgsql set search_path = '' as $$
declare item jsonb;
begin
  for item in select value from jsonb_array_elements(coalesce(p_items,'[]')) loop
    update public.workout_history set feedback = nullif(item->'feedback','null'::jsonb) where id = item->>'id' and user_id = p_owner;
    if not found then raise exception 'ownership_conflict'; end if;
  end loop;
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
  update public.agent_state set epoch = epoch + 1 where user_id = uid returning revision into new_revision;
  update public.agent_previews set applied_at = now() where id = preview.id;
  insert into public.agent_audit(user_id, credential_id, preview_id, idempotency_key, change, resulting_revision)
  values(uid, cid, preview.id, p_idempotency_key, preview.change, new_revision) returning id into audit_id;
  return jsonb_build_object('auditId', audit_id, 'revision', new_revision, 'summary', preview.change->>'summary', 'replayed', false);
end;
$$;

-- The helper is internal to agent_apply (which runs as its owner); agent_apply keeps its service-only grant.
revoke all on function public.agent_apply_history_feedback(uuid, jsonb) from public, anon, authenticated, service_role;
revoke all on function public.agent_apply(text, uuid, text) from public, anon, authenticated;
grant execute on function public.agent_apply(text, uuid, text) to service_role;
