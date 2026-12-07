-- "Recovering well?" over-limit question (#82, spec #81). Not applied to production without the owner's OK.
--
-- 1. agent_plan_state_keys(): plans keep goodRecoveryWeeks in mesocycles.training_state, the good-recovery marks a Yes
--    records for a muscle and week (src/lib/training/over-limit.ts, src/lib/cloud-rows.ts trainingStateOf).
-- 2. agent_apply (latest: 20261217000000_agent_review_decisions.sql) takes the lifter's answer, p_recovering_well. A
--    preview whose change carries recoveringWell (a muscle would go over its Limit) needs it: null is
--    recovering_well_required, true applies the change as previewed, false applies recoveringWell.trimmed. The 3-argument
--    form is replaced; a call without the answer still resolves to it (default null).

create or replace function public.agent_plan_state_keys() returns text[] language sql immutable set search_path = '' as $$
  select array['adaptiveSets', 'decidedWeeks', 'recoveryWeeks', 'dismissedProposals', 'skippedWorkouts', 'goodRecoveryWeeks']::text[];
$$;

drop function if exists public.agent_apply(text, uuid, text);
create function public.agent_apply(p_token_hash text, p_preview_id uuid, p_idempotency_key text, p_recovering_well boolean default null) returns jsonb language plpgsql security definer set search_path = '' as $$
declare identity jsonb; uid uuid; cid uuid; preview public.agent_previews; prior public.agent_audit; change jsonb; patch jsonb; item jsonb; row_id text; new_revision bigint; audit_id uuid;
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
  -- An over-limit preview carries the "Recovering well?" question: Yes applies it as previewed (with its good-recovery
  -- marks), No applies the trimmed change. The audit keeps the change that was applied, so undo reverses that one.
  change := preview.change;
  if change ? 'recoveringWell' then
    if p_recovering_well is null then raise exception 'recovering_well_required'; end if;
    if not p_recovering_well then
      change := change || jsonb_build_object('patch', change->'recoveringWell'->'trimmed'->'patch', 'inverse', change->'recoveringWell'->'trimmed'->'inverse',
        'summary', change->'recoveringWell'->'trimmed'->'summary', 'warnings', change->'recoveringWell'->'trimmed'->'warnings', 'diff', change->'recoveringWell'->'trimmed'->'diff');
    end if;
    change := change - 'recoveringWell';
  end if;
  patch := change->'patch';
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
  values(uid, cid, preview.id, p_idempotency_key, change, new_revision) returning id into audit_id;
  return jsonb_build_object('auditId', audit_id, 'revision', new_revision, 'summary', change->>'summary', 'replayed', false);
end;
$$;

revoke all on function public.agent_plan_state_keys() from public, anon, authenticated, service_role;
revoke all on function public.agent_apply(text, uuid, text, boolean) from public, anon, authenticated;
grant execute on function public.agent_apply(text, uuid, text, boolean) to service_role;

notify pgrst, 'reload schema';
