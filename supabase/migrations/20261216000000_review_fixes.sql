-- Code review fixes for the perf + MCP pass (#66). Not applied to production without the owner's OK.
--
-- 1. plan_shares gets the agent_track_write trigger every other app table has (20261201000000 is its latest
--    definition). The app's own share writes (outbox planShare.upsert, revoking a link) now move the revision and are
--    held to the device's epoch, so a connector preview or undo made before them is a revision_conflict (or
--    undo_conflict), never a misleading ownership_conflict. agent_apply_shares no longer moves the revision itself:
--    the trigger does it per row, as for plans.
-- 2. agent_apply_shares: revoking a link that is already revoked raises share_revoked; patch.restoreShares (the
--    inverse of revoke_share_link) makes the caller's revoked links live again, so revoke_share_link is undoable.
-- 3. The daily agent_prune_history schedule: pg_cron is enabled when the server offers it (pg_available_extensions),
--    and the migration raises a WARNING when it does not, instead of silently scheduling nothing.

drop trigger if exists agent_plan_shares_write on public.plan_shares;
create trigger agent_plan_shares_write before insert or update or delete on public.plan_shares
  for each row execute function public.agent_track_write();

create or replace function public.agent_apply_shares(p_owner uuid, p_patch jsonb) returns void language plpgsql set search_path = '' as $$
declare item jsonb; share_slug text;
begin
  for item in select value from jsonb_array_elements(coalesce(p_patch->'shares','[]')) loop
    if not exists(select 1 from public.mesocycles where id = item->>'mesocycleId' and user_id = p_owner) then raise exception 'ownership_conflict'; end if;
    insert into public.plan_shares(slug, user_id, mesocycle_id, snapshot) values(item->>'slug', p_owner, item->>'mesocycleId', item->'snapshot')
    on conflict (slug) do update set mesocycle_id = excluded.mesocycle_id, snapshot = excluded.snapshot, revoked_at = null
      where public.plan_shares.user_id = p_owner;
    if not found then raise exception 'ownership_conflict'; end if;
  end loop;
  for share_slug in select jsonb_array_elements_text(coalesce(p_patch->'revokeShares','[]')) loop
    update public.plan_shares s set revoked_at = now() where s.slug = share_slug and s.user_id = p_owner and s.revoked_at is null;
    if not found then
      if exists(select 1 from public.plan_shares s where s.slug = share_slug and s.user_id = p_owner) then raise exception 'share_revoked'; end if;
      raise exception 'ownership_conflict';
    end if;
  end loop;
  for share_slug in select jsonb_array_elements_text(coalesce(p_patch->'restoreShares','[]')) loop
    update public.plan_shares s set revoked_at = null where s.slug = share_slug and s.user_id = p_owner;
    if not found then raise exception 'ownership_conflict'; end if;
  end loop;
end;
$$;

revoke all on function public.agent_apply_shares(uuid, jsonb) from public, anon, authenticated, service_role;

do $$
begin
  if not exists (select 1 from pg_extension where extname = 'pg_cron')
     and exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
  end if;
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    -- cron.schedule replaces a job with the same name, so re-running this is safe.
    perform cron.schedule('agent-prune-history', '17 3 * * *', 'select public.agent_prune_history()');
  else
    raise warning 'pg_cron is not available on this server, so agent_prune_history is not scheduled. Run select public.agent_prune_history() daily from another scheduler.';
  end if;
end;
$$;

notify pgrst, 'reload schema';
