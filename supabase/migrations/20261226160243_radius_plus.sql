-- RECONSTRUCTED / UNVERIFIED: RADIUS Plus subscription entitlements, once-only Paystack grants and atomic hourly limits.
create table if not exists public.plus_subscriptions (
  user_id uuid primary key references auth.users(id) on delete cascade,
  expires_at timestamptz not null,
  updated_at timestamptz not null default now()
);
alter table public.plus_subscriptions enable row level security;
create policy "Users can read their own Plus subscription" on public.plus_subscriptions
  for select to authenticated using (auth.uid() = user_id);
revoke insert, update, delete on public.plus_subscriptions from anon, authenticated;
grant select on public.plus_subscriptions to authenticated;
grant all on public.plus_subscriptions to service_role;

create table if not exists public.plus_payments (
  reference text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  amount_kobo integer not null check (amount_kobo > 0),
  currency text not null check (currency = 'NGN'),
  paid_at timestamptz not null,
  created_at timestamptz not null default now()
);
alter table public.plus_payments enable row level security;
revoke all on public.plus_payments from anon, authenticated;
grant all on public.plus_payments to service_role;

create table if not exists public.radius_plan_usage (
  user_id uuid primary key references auth.users(id) on delete cascade,
  window_started_at timestamptz not null default now(),
  request_count integer not null default 0 check (request_count >= 0),
  updated_at timestamptz not null default now()
);
alter table public.radius_plan_usage enable row level security;
revoke all on public.radius_plan_usage from anon, authenticated;
grant all on public.radius_plan_usage to service_role;

create table if not exists public.radius_x_bonus_claims (
  user_id uuid primary key references auth.users(id) on delete cascade,
  claim_day date not null,
  claimed_at timestamptz not null default now()
);
alter table public.radius_x_bonus_claims enable row level security;
revoke all on public.radius_x_bonus_claims from anon, authenticated;
grant all on public.radius_x_bonus_claims to service_role;

create or replace function public.radius_grant_plus_payment(
  p_reference text, p_user_id uuid, p_amount_kobo integer, p_currency text, p_paid_at timestamptz, p_days integer default 30
) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_inserted integer; v_expiry timestamptz;
begin
  if p_reference is null or length(p_reference) > 100 or p_amount_kobo <> 202945 or p_currency <> 'NGN' or p_days <> 30 then
    raise exception 'invalid payment grant';
  end if;
  insert into public.plus_payments(reference, user_id, amount_kobo, currency, paid_at)
  values (p_reference, p_user_id, p_amount_kobo, p_currency, coalesce(p_paid_at, now()))
  on conflict (reference) do nothing;
  get diagnostics v_inserted = row_count;
  if v_inserted = 0 then
    select expires_at into v_expiry from public.plus_subscriptions where user_id = p_user_id;
    return jsonb_build_object('granted', false, 'already_used', true, 'expires_at', v_expiry);
  end if;
  insert into public.plus_subscriptions(user_id, expires_at, updated_at)
  values (p_user_id, now() + make_interval(days => p_days), now())
  on conflict (user_id) do update set
    expires_at = greatest(plus_subscriptions.expires_at, now()) + make_interval(days => p_days),
    updated_at = now()
  returning expires_at into v_expiry;
  return jsonb_build_object('granted', true, 'already_used', false, 'expires_at', v_expiry);
end;
$$;

create or replace function public.radius_check_plan_hourly(p_user_id uuid, p_limit integer)
returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
declare v_count integer; v_bonus integer := 0; v_effective integer; v_now timestamptz := now();
begin
  if p_user_id is null or p_limit not in (10, 40) then raise exception 'invalid plan limit'; end if;
  if p_limit = 10 and exists (select 1 from public.radius_x_bonus_claims where user_id = p_user_id and claim_day = (v_now at time zone 'Africa/Lagos')::date) then v_bonus := 5; end if;
  v_effective := p_limit + v_bonus;
  insert into public.radius_plan_usage(user_id, window_started_at, request_count, updated_at)
  values (p_user_id, v_now, 1, v_now)
  on conflict (user_id) do update set
    request_count = case when radius_plan_usage.window_started_at <= v_now - interval '1 hour' then 1 else least(radius_plan_usage.request_count + 1, v_effective + 1) end,
    window_started_at = case when radius_plan_usage.window_started_at <= v_now - interval '1 hour' then v_now else radius_plan_usage.window_started_at end,
    updated_at = v_now
  returning request_count into v_count;
  return v_count <= v_effective;
end;
$$;

create or replace function public.radius_refund_plan_hourly(p_user_id uuid)
returns void language sql security definer set search_path = public, pg_temp as $$
  update public.radius_plan_usage set request_count = greatest(0, request_count - 1), updated_at = now() where user_id = p_user_id;
$$;

create or replace function public.radius_claim_x_bonus(p_user_id uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_day date := (now() at time zone 'Africa/Lagos')::date; v_rows integer;
begin
  if p_user_id is null then raise exception 'missing user'; end if;
  insert into public.radius_x_bonus_claims(user_id, claim_day) values (p_user_id, v_day)
  on conflict (user_id) do update set claim_day = excluded.claim_day, claimed_at = now()
  where radius_x_bonus_claims.claim_day < excluded.claim_day;
  get diagnostics v_rows = row_count;
  return jsonb_build_object('claimed', v_rows = 1, 'bonus', case when v_rows = 1 then 5 else 0 end, 'claim_day', v_day);
end;
$$;

-- Database-side limits protect direct browser requests too; old values are not deleted.
create or replace function public.radius_enforce_memory_plan()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare v_plus boolean; v_limit integer; v_old_count integer; v_new_count integer; v_out jsonb := '[]'::jsonb; v_note text; v_i integer;
begin
  select exists(select 1 from public.plus_subscriptions where user_id = new.user_id and expires_at > now()) into v_plus;
  if not v_plus then
    begin v_plus := coalesce((public.get_access_status()->>'mode') = 'unlocked', false); exception when others then v_plus := false; end;
  end if;
  v_limit := case when v_plus then 30 else 5 end;
  if jsonb_typeof(new.notes) <> 'array' then new.notes := '[]'::jsonb; end if;
  v_new_count := jsonb_array_length(coalesce(new.notes, '[]'::jsonb));
  v_old_count := case when tg_op = 'UPDATE' and jsonb_typeof(old.notes) = 'array' then jsonb_array_length(old.notes) else 0 end;
  if tg_op = 'UPDATE' and v_old_count > v_limit then
    -- Existing Plus notes remain intact and manageable after expiry; do not
    -- silently truncate a legacy row merely because its owner is now Free.
    if v_new_count > v_old_count then new.notes := old.notes; end if;
    return new;
  end if;
  if v_new_count > 0 then
    for v_i in 0..least(v_new_count - 1, v_limit - 1) loop
      if jsonb_typeof(new.notes -> v_i) <> 'string' then continue; end if;
      v_note := new.notes ->> v_i;
      if tg_op = 'UPDATE' and v_i < v_old_count and old.notes -> v_i = new.notes -> v_i then
        v_out := v_out || jsonb_build_array(v_note);
      else
        v_out := v_out || jsonb_build_array(left(v_note, case when v_plus then 150 else 100 end));
      end if;
    end loop;
  end if;
  new.notes := v_out;
  return new;
end;
$$;
drop trigger if exists radius_memory_plan_limit on public.user_memory;
create trigger radius_memory_plan_limit before insert or update of notes on public.user_memory
for each row execute function public.radius_enforce_memory_plan();

create or replace function public.radius_enforce_pin_plan()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare v_plus boolean; v_pins integer;
begin
  if new.is_pinned is distinct from true or (tg_op = 'UPDATE' and old.is_pinned) then return new; end if;
  select exists(select 1 from public.plus_subscriptions where user_id = new.user_id and expires_at > now()) into v_plus;
  if not v_plus then
    begin v_plus := coalesce((public.get_access_status()->>'mode') = 'unlocked', false); exception when others then v_plus := false; end;
  end if;
  if v_plus then return new; end if;
  select count(*) into v_pins from public.conversations where user_id = new.user_id and is_pinned and id <> new.id;
  if v_pins >= 5 then raise exception 'Free plan allows up to 5 pinned chats' using errcode = 'P0001'; end if;
  return new;
end;
$$;
drop trigger if exists radius_pin_plan_limit on public.conversations;
create trigger radius_pin_plan_limit before insert or update of is_pinned on public.conversations
for each row execute function public.radius_enforce_pin_plan();

revoke all on function public.radius_grant_plus_payment(text, uuid, integer, text, timestamptz, integer) from public, anon, authenticated;
revoke all on function public.radius_check_plan_hourly(uuid, integer) from public, anon, authenticated;
revoke all on function public.radius_refund_plan_hourly(uuid) from public, anon, authenticated;
revoke all on function public.radius_claim_x_bonus(uuid) from public, anon, authenticated;
grant execute on function public.radius_grant_plus_payment(text, uuid, integer, text, timestamptz, integer) to service_role;
grant execute on function public.radius_check_plan_hourly(uuid, integer) to service_role;
grant execute on function public.radius_refund_plan_hourly(uuid) to service_role;
grant execute on function public.radius_claim_x_bonus(uuid) to service_role;
