-- Bounded agent history. Inverse patches live inside agent_audit.change->'inverse'
-- (and the applied preview's change). Undo is only offered for 30 days, so older
-- inverses are dropped and the entry becomes non-undoable.
-- Suggested schedule (NOT applied here; run in production deliberately):
--   select cron.schedule('agent-prune-history', '17 3 * * *', $$select public.agent_prune_history()$$);
create or replace function public.agent_prune_history(retain_days int default 90) returns jsonb language plpgsql security definer set search_path = '' as $$
declare undo_days constant int := 30; inverses int; audits int; previews int;
begin
  if retain_days is null or retain_days < undo_days then raise exception 'invalid_retention'; end if;
  with stripped as (
    update public.agent_audit set change = (change - 'inverse') || '{"undoable": false}'::jsonb
    where created_at < now() - make_interval(days => undo_days) and change ? 'inverse'
    returning preview_id
  ), p as (
    update public.agent_previews set change = (change - 'inverse') || '{"undoable": false}'::jsonb
    where id in (select preview_id from stripped) and change ? 'inverse'
  )
  select count(*) into inverses from stripped;
  delete from public.agent_audit where created_at < now() - make_interval(days => retain_days);
  get diagnostics audits = row_count;
  delete from public.agent_previews p where p.expires_at < now() and not exists (select 1 from public.agent_audit a where a.preview_id = p.id);
  get diagnostics previews = row_count;
  return jsonb_build_object('inversesCleared', inverses, 'auditDeleted', audits, 'previewsDeleted', previews);
end;
$$;
revoke all on function public.agent_prune_history(int) from public, anon, authenticated;
grant execute on function public.agent_prune_history(int) to service_role;
