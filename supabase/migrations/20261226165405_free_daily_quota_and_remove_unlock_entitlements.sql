-- RECONSTRUCTED / UNVERIFIED: review against the live Supabase schema before applying.
-- Daily Free-plan quota. Counts one newly submitted request per Nigeria calendar day;
-- multi-turn continuation rounds are not counted separately. No unlock-code pathway.
create table if not exists public.radius_plan_daily_usage (
  user_id uuid not null references auth.users(id) on delete cascade,
  request_day date not null,
  request_count integer not null default 0 check (request_count >= 0),
  updated_at timestamptz not null default now(),
  primary key (user_id, request_day)
);
alter table public.radius_plan_daily_usage enable row level security;
revoke all on public.radius_plan_daily_usage from anon, authenticated;
grant all on public.radius_plan_daily_usage to service_role;

create or replace function public.radius_consume_free_daily(p_user_id uuid, p_limit integer default 10)
returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
declare v_day date := (now() at time zone 'Africa/Lagos')::date; v_count integer;
begin
  if p_user_id is null or p_limit <> 10 then raise exception 'invalid free daily quota'; end if;
  insert into public.radius_plan_daily_usage(user_id, request_day, request_count)
  values (p_user_id, v_day, 1)
  on conflict (user_id, request_day) do update
    set request_count = public.radius_plan_daily_usage.request_count + 1, updated_at = now()
    where public.radius_plan_daily_usage.request_count < p_limit
  returning request_count into v_count;
  return v_count is not null;
end;
$$;
revoke all on function public.radius_consume_free_daily(uuid, integer) from public, anon, authenticated;
grant execute on function public.radius_consume_free_daily(uuid, integer) to service_role;

create or replace function public.radius_refund_free_daily(p_user_id uuid)
returns void language sql security definer set search_path = public, pg_temp as $$
  update public.radius_plan_daily_usage
  set request_count = greatest(0, request_count - 1), updated_at = now()
  where user_id = p_user_id and request_day = (now() at time zone 'Africa/Lagos')::date;
$$;
revoke all on function public.radius_refund_free_daily(uuid) from public, anon, authenticated;
grant execute on function public.radius_refund_free_daily(uuid) to service_role;


create or replace function public.radius_enforce_memory_plan()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare v_plus boolean; v_limit integer; v_old_count integer; v_new_count integer; v_out jsonb := '[]'::jsonb; v_note text; v_i integer;
begin
  select exists(select 1 from public.plus_subscriptions where user_id = new.user_id and expires_at > now()) into v_plus;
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
  if v_plus then return new; end if;
  select count(*) into v_pins from public.conversations where user_id = new.user_id and is_pinned and id <> new.id;
  if v_pins >= 5 then raise exception 'Free plan allows up to 5 pinned chats' using errcode = 'P0001'; end if;
  return new;
end;
$$;
drop trigger if exists radius_pin_plan_limit on public.conversations;
create trigger radius_pin_plan_limit before insert or update of is_pinned on public.conversations
for each row execute function public.radius_enforce_pin_plan();

