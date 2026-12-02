-- Active-workout autosaves no longer bump agent_state.revision (they previously made every
-- pending MCP preview fail with revision_conflict). Epoch enforcement is unchanged.
create or replace function public.agent_track_write() returns trigger language plpgsql security definer set search_path = '' as $$
declare owner_id uuid; actual_epoch bigint; supplied_epoch text; headers jsonb; workout_only boolean := false;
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
  -- An UPDATE that only changes active_workout (and updated_at) is the debounced
  -- in-progress workout save. It must not invalidate pending MCP previews, so it
  -- keeps the lock and epoch check above but does not advance the revision.
  if tg_op = 'UPDATE' and tg_table_name = 'user_preferences' then
    workout_only := (to_jsonb(new) - 'active_workout' - 'updated_at') = (to_jsonb(old) - 'active_workout' - 'updated_at');
  end if;
  if not workout_only then
    update public.agent_state set revision = revision + 1 where user_id = owner_id;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;
