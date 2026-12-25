-- RECONSTRUCTED / UNVERIFIED: review and test on a Supabase branch before applying.
-- Password-login protection: account lockout after 5 failed password checks
-- per 15-minute window, plus a 30-attempt/hour client-IP request cap.
-- Addresses and email values are HMACed by the server before they reach this table.
create table if not exists public.auth_login_guard (
  kind text not null check (kind in ('email', 'ip')),
  key_hash text not null check (length(key_hash) = 64),
  attempts integer not null default 0 check (attempts >= 0),
  window_started_at timestamptz not null default now(),
  locked_until timestamptz,
  updated_at timestamptz not null default now(),
  primary key (kind, key_hash)
);

alter table public.auth_login_guard enable row level security;
revoke all on public.auth_login_guard from anon, authenticated;
grant all on public.auth_login_guard to service_role;

create or replace function public.radius_auth_login_gate(p_ip_hash text, p_email_hash text, p_ip_limit integer default 30)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_now timestamptz := now();
  v_account_lock timestamptz;
  v_ip_attempts integer;
begin
  if p_email_hash is null or length(p_email_hash) <> 64 or p_ip_limit < 1 or p_ip_limit > 100 then
    raise exception 'invalid login guard arguments';
  end if;

  -- Bound storage growth without retaining old pseudonymous identifiers forever.
  delete from public.auth_login_guard where updated_at < v_now - interval '30 days';

  -- Account lock check happens before password verification, preventing attempts
  -- during the lock period. IP checks still count blocked requests.
  select locked_until into v_account_lock
    from public.auth_login_guard where kind = 'email' and key_hash = p_email_hash;
  if v_account_lock is not null and v_account_lock > v_now then
    if p_ip_hash is not null then
      insert into public.auth_login_guard(kind, key_hash, attempts, window_started_at)
      values ('ip', p_ip_hash, 1, v_now)
      on conflict (kind, key_hash) do update set
        attempts = case when auth_login_guard.window_started_at <= v_now - interval '1 hour' then 1 else auth_login_guard.attempts + 1 end,
        window_started_at = case when auth_login_guard.window_started_at <= v_now - interval '1 hour' then v_now else auth_login_guard.window_started_at end,
        updated_at = v_now;
    end if;
    return jsonb_build_object('allowed', false, 'reason', 'account_locked');
  end if;

  if p_ip_hash is not null then
    insert into public.auth_login_guard(kind, key_hash, attempts, window_started_at)
    values ('ip', p_ip_hash, 1, v_now)
    on conflict (kind, key_hash) do update set
      attempts = case when auth_login_guard.window_started_at <= v_now - interval '1 hour' then 1 else auth_login_guard.attempts + 1 end,
      window_started_at = case when auth_login_guard.window_started_at <= v_now - interval '1 hour' then v_now else auth_login_guard.window_started_at end,
      updated_at = v_now
    returning attempts into v_ip_attempts;
    if v_ip_attempts > p_ip_limit then
      return jsonb_build_object('allowed', false, 'reason', 'ip_limited');
    end if;
  end if;

  return jsonb_build_object('allowed', true);
end;
$$;

create or replace function public.radius_auth_login_failure(p_email_hash text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_attempts integer;
  v_lock timestamptz;
  v_now timestamptz := now();
begin
  if p_email_hash is null or length(p_email_hash) <> 64 then raise exception 'invalid email hash'; end if;
  insert into public.auth_login_guard(kind, key_hash, attempts, window_started_at)
  values ('email', p_email_hash, 1, v_now)
  on conflict (kind, key_hash) do update set
    attempts = case when auth_login_guard.window_started_at <= v_now - interval '15 minutes' or (auth_login_guard.locked_until is not null and auth_login_guard.locked_until <= v_now) then 1 else auth_login_guard.attempts + 1 end,
    window_started_at = case when auth_login_guard.window_started_at <= v_now - interval '15 minutes' or (auth_login_guard.locked_until is not null and auth_login_guard.locked_until <= v_now) then v_now else auth_login_guard.window_started_at end,
    locked_until = case when auth_login_guard.window_started_at <= v_now - interval '15 minutes' or (auth_login_guard.locked_until is not null and auth_login_guard.locked_until <= v_now) then null else auth_login_guard.locked_until end,
    updated_at = v_now
  returning attempts, locked_until into v_attempts, v_lock;
  if v_attempts >= 5 then
    v_lock := v_now + interval '15 minutes';
    update public.auth_login_guard set locked_until = v_lock, updated_at = v_now
      where kind = 'email' and key_hash = p_email_hash;
  end if;
  return jsonb_build_object('locked', v_attempts >= 5, 'locked_until', v_lock);
end;
$$;

create or replace function public.radius_auth_login_success(p_email_hash text)
returns void
language sql
security definer
set search_path = public, pg_temp
as $$
  delete from public.auth_login_guard where kind = 'email' and key_hash = p_email_hash;
$$;

revoke all on function public.radius_auth_login_gate(text, text, integer) from public, anon, authenticated;
revoke all on function public.radius_auth_login_failure(text) from public, anon, authenticated;
revoke all on function public.radius_auth_login_success(text) from public, anon, authenticated;
grant execute on function public.radius_auth_login_gate(text, text, integer) to service_role;
grant execute on function public.radius_auth_login_failure(text) to service_role;
grant execute on function public.radius_auth_login_success(text) to service_role;
