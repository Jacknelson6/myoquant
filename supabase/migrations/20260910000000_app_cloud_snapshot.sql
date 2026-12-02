-- Read the app's state and its agent epoch from one database snapshot.
-- This function does not write training data or change the caller's RLS scope.
alter function public.agent_epoch() stable;

create function public.app_read_state() returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
declare owner_id uuid := auth.uid();
begin
  if owner_id is null then
    raise exception 'authentication_required' using errcode = '28000';
  end if;
  return (
    select jsonb_build_object(
      'version', 1,
      'user_id', owner_id,
      'epoch', public.agent_epoch(),
      'profile', (select to_jsonb(p) from public.profiles p where p.id = owner_id),
      'mesocycles', coalesce((
        select jsonb_agg(to_jsonb(m) order by m.created_at desc)
        from public.mesocycles m where m.user_id = owner_id
      ), '[]'::jsonb),
      'preferences', (select to_jsonb(p) from public.user_preferences p where p.user_id = owner_id)
    )
  );
end;
$$;

revoke all on function public.app_read_state() from public, anon, service_role;
grant execute on function public.app_read_state() to authenticated;
notify pgrst, 'reload schema';
