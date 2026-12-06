-- Per-grant rate limits (#74): a token bucket per grant. A grant may make 60 calls at once (the burst) and then one
-- call per second (the sustained rate); src/lib/agents/errors.ts holds the same numbers (RATE_BURST, RATE_PER_SECOND).
-- A refused call raises rate_limit_exceeded with the whole seconds until the next call is allowed in its detail; the
-- connector returns HTTP 429 with that Retry-After. Only counted calls (one per connector request) spend the allowance.
--
-- rate_window now records when the allowance was last refilled and rate_tokens what was left then; rate_count (the old
-- fixed one-minute window) is dropped. agent_authenticate is otherwise 20260909000000_agent_mcp.sql's definition.
alter table public.agent_credentials add column rate_tokens double precision not null default 60;
alter table public.agent_credentials drop column rate_count;

create or replace function public.agent_authenticate(p_token_hash text, p_count_request boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare k public.agent_credentials; tokens double precision;
begin
  select * into k from public.agent_credentials where token_hash = p_token_hash;
  if not found or k.revoked_at is not null or k.expires_at <= now() then raise exception 'invalid_token'; end if;
  perform pg_advisory_xact_lock(hashtextextended(k.user_id::text, 0));
  select * into k from public.agent_credentials where id = k.id;
  if k.revoked_at is not null or k.expires_at <= now() then raise exception 'invalid_token'; end if;
  if p_count_request then
    -- Burst 60, refilled at 1 per second.
    tokens := least(60, k.rate_tokens + greatest(0, extract(epoch from now() - k.rate_window)) * 1);
    if tokens < 1 then
      raise exception 'rate_limit_exceeded' using detail = greatest(1, ceil((1 - tokens) / 1))::int::text;
    end if;
    update public.agent_credentials set rate_window = now(), rate_tokens = tokens - 1, last_used_at = now() where id = k.id;
  end if;
  return jsonb_build_object('userId', k.user_id, 'credentialId', k.id, 'scopes', k.scopes);
end;
$$;

revoke all on function public.agent_authenticate(text, boolean) from public, anon, authenticated;
grant execute on function public.agent_authenticate(text, boolean) to service_role;
