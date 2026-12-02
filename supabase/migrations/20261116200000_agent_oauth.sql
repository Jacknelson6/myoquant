-- OAuth replaces API keys: one agent_credentials row per (user, OAuth client) grant.
-- token_hash = sha256_hex('oauth:' || user_id || ':' || client_id), so every existing agent_* RPC keeps working.
alter table public.agent_credentials add column oauth_client_id text, add column oauth_client_name text;
create unique index agent_credentials_oauth_grant on public.agent_credentials(user_id, oauth_client_id) where oauth_client_id is not null;

-- API keys are retired: revoke every non-OAuth credential.
update public.agent_credentials set revoked_at = now() where oauth_client_id is null and revoked_at is null;
drop function if exists public.agent_create_key(text, text, text[], timestamptz);

create function public.agent_grant_oauth(p_client_id text, p_client_name text, p_scopes text[])
returns uuid language plpgsql security definer set search_path = '' as $$
declare grant_id uuid; derived text;
begin
  if auth.uid() is null then raise exception 'authentication_required'; end if;
  if p_client_id is null or length(p_client_id) not between 1 and 200 then raise exception 'invalid_client'; end if;
  -- data:read is mandatory (table check constraint), so reject its absence as an invalid scope rather than a constraint error.
  if p_scopes is null or cardinality(p_scopes) = 0 or not ('data:read' = any(p_scopes))
     or not (p_scopes <@ array['data:read','plans:write','workouts:write','settings:write','library:write','data:export']::text[]) then
    raise exception 'invalid_scope'; end if;
  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text, 0));
  derived := encode(sha256(convert_to('oauth:' || auth.uid()::text || ':' || p_client_id, 'UTF8')), 'hex');
  insert into public.agent_credentials(user_id, name, token_hash, scopes, expires_at, oauth_client_id, oauth_client_name)
  values (auth.uid(), left(coalesce(nullif(trim(p_client_name), ''), 'Connected app'), 100), derived, p_scopes, now() + interval '366 days', p_client_id, p_client_name)
  on conflict (user_id, oauth_client_id) where oauth_client_id is not null
  do update set scopes = excluded.scopes, name = excluded.name, oauth_client_name = excluded.oauth_client_name,
    expires_at = excluded.expires_at, revoked_at = null
  returning id into grant_id;
  return grant_id;
end;
$$;

create or replace function public.agent_list_keys() returns jsonb language sql security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'scopes', scopes, 'createdAt', created_at, 'expiresAt', expires_at,
    'revokedAt', revoked_at, 'lastUsedAt', last_used_at, 'oauthClientId', oauth_client_id, 'oauthClientName', oauth_client_name) order by created_at desc), '[]'::jsonb)
  from public.agent_credentials where user_id = auth.uid();
$$;

revoke all on function public.agent_grant_oauth(text, text, text[]) from public, anon;
grant execute on function public.agent_grant_oauth(text, text, text[]) to authenticated;
