-- Supabase OAuth access tokens are ordinary `authenticated` JWTs that carry a client_id claim and PostgREST accepts them.
-- Third-party client tokens must never manage grants or touch app data directly; they reach data only through the MCP (service_role) with scopes.
-- First-party app sessions have no client_id claim.

-- 0. No derived hashes survive: re-randomize every existing OAuth grant hash.
update public.agent_credentials
  set token_hash = encode(sha256(convert_to(gen_random_uuid()::text || gen_random_uuid()::text, 'UTF8')), 'hex')
  where oauth_client_id is not null;

-- 1. Grant management is first-party only.
create or replace function public.agent_grant_oauth(p_client_id text, p_client_name text, p_scopes text[])
returns uuid language plpgsql security definer set search_path = '' as $$
declare grant_id uuid; random_hash text; display_name text;
begin
  if auth.uid() is null then raise exception 'authentication_required'; end if;
  if (auth.jwt() ->> 'client_id') is not null then raise exception 'forbidden'; end if;
  if p_client_id is null or length(p_client_id) not between 1 and 200 then raise exception 'invalid_client'; end if;
  if p_scopes is null or cardinality(p_scopes) = 0 or not ('data:read' = any(p_scopes))
     or not (p_scopes <@ array['data:read','plans:write','workouts:write','settings:write','library:write','data:export']::text[]) then
    raise exception 'invalid_scope'; end if;
  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text, 0));
  -- A new client may not push the user past 20 active grants; re-granting an existing client is always allowed.
  if not exists (select 1 from public.agent_credentials where user_id = auth.uid() and oauth_client_id = p_client_id)
     and (select count(*) from public.agent_credentials where user_id = auth.uid() and oauth_client_id is not null and revoked_at is null and expires_at > now()) >= 20 then
    raise exception 'grant_limit_reached'; end if;
  display_name := left(trim(p_client_name), 100);
  -- Random, never derived from identifiers. gen_random_uuid() is built in (pgcrypto's gen_random_bytes is not available in the test engine).
  random_hash := encode(sha256(convert_to(gen_random_uuid()::text || gen_random_uuid()::text, 'UTF8')), 'hex');
  insert into public.agent_credentials(user_id, name, token_hash, scopes, expires_at, oauth_client_id, oauth_client_name)
  values (auth.uid(), coalesce(nullif(display_name, ''), 'Connected app'), random_hash, p_scopes, now() + interval '366 days', p_client_id, display_name)
  on conflict (user_id, oauth_client_id) where oauth_client_id is not null
  do update set scopes = excluded.scopes, name = excluded.name, oauth_client_name = excluded.oauth_client_name,
    expires_at = excluded.expires_at, revoked_at = null
  -- token_hash is deliberately absent from the update list: a re-grant never rotates it.
  returning id into grant_id;
  return grant_id;
end;
$$;

create or replace function public.agent_revoke_key(p_id uuid) returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'authentication_required'; end if;
  if (auth.jwt() ->> 'client_id') is not null then raise exception 'forbidden'; end if;
  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text, 0));
  update public.agent_credentials set revoked_at = coalesce(revoked_at, now()) where id = p_id and user_id = auth.uid();
  return found;
end;
$$;

create or replace function public.agent_list_keys() returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if (auth.jwt() ->> 'client_id') is not null then raise exception 'forbidden'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'scopes', scopes, 'createdAt', created_at, 'expiresAt', expires_at,
    'revokedAt', revoked_at, 'lastUsedAt', last_used_at, 'oauthClientId', oauth_client_id, 'oauthClientName', oauth_client_name) order by created_at desc), '[]'::jsonb)
  from public.agent_credentials where user_id = auth.uid());
end;
$$;

-- agent_epoch is security definer and callable by authenticated; keep it stable (app_read_state relies on that).
create or replace function public.agent_epoch() returns bigint language plpgsql stable security definer set search_path = '' as $$
begin
  if (auth.jwt() ->> 'client_id') is not null then raise exception 'forbidden'; end if;
  return coalesce((select epoch from public.agent_state where user_id = auth.uid()), 0);
end;
$$;

create or replace function public.app_read_state() returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
declare owner_id uuid := auth.uid();
begin
  if owner_id is null then
    raise exception 'authentication_required' using errcode = '28000';
  end if;
  if (auth.jwt() ->> 'client_id') is not null then raise exception 'forbidden'; end if;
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

-- 2. Restrictive policies AND with the existing owner policies: OAuth client tokens see and change nothing directly.
create policy "profiles_no_oauth_client" on public.profiles as restrictive for all to authenticated
  using ((auth.jwt() ->> 'client_id') is null) with check ((auth.jwt() ->> 'client_id') is null);
create policy "mesocycles_no_oauth_client" on public.mesocycles as restrictive for all to authenticated
  using ((auth.jwt() ->> 'client_id') is null) with check ((auth.jwt() ->> 'client_id') is null);
create policy "user_preferences_no_oauth_client" on public.user_preferences as restrictive for all to authenticated
  using ((auth.jwt() ->> 'client_id') is null) with check ((auth.jwt() ->> 'client_id') is null);
create policy "workout_history_no_oauth_client" on public.workout_history as restrictive for all to authenticated
  using ((auth.jwt() ->> 'client_id') is null) with check ((auth.jwt() ->> 'client_id') is null);

-- 3. The MCP edge function resolves a verified (user, client) pair to its credential hash with the service role,
-- then passes that hash to the existing agent_* RPCs unchanged.
create function public.agent_grant_hash(p_user_id uuid, p_client_id text) returns text
language sql stable security definer set search_path = '' as $$
  select token_hash from public.agent_credentials where user_id = p_user_id and oauth_client_id = p_client_id;
$$;
revoke all on function public.agent_grant_hash(uuid, text) from public, anon, authenticated;
grant execute on function public.agent_grant_hash(uuid, text) to service_role;
