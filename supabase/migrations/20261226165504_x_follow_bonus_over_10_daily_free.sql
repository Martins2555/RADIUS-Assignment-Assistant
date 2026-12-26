-- RECONSTRUCTED / UNVERIFIED: reviewed against the applied database migration; retain in migration order.
-- Base Free quota remains 10/day. A same-day trust-based X follow claim adds five.
create or replace function public.radius_consume_free_daily(p_user_id uuid, p_limit integer default 10)
returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
declare v_day date := (now() at time zone 'Africa/Lagos')::date; v_limit integer; v_count integer;
begin
  if p_user_id is null or p_limit <> 10 then raise exception 'invalid free daily quota'; end if;
  v_limit := 10 + case when exists (
    select 1 from public.radius_x_bonus_claims where user_id = p_user_id and claim_day = v_day
  ) then 5 else 0 end;
  insert into public.radius_plan_daily_usage(user_id, request_day, request_count)
  values (p_user_id, v_day, 1)
  on conflict (user_id, request_day) do update
    set request_count = public.radius_plan_daily_usage.request_count + 1, updated_at = now()
    where public.radius_plan_daily_usage.request_count < v_limit
  returning request_count into v_count;
  return v_count is not null;
end;
$$;
revoke all on function public.radius_consume_free_daily(uuid, integer) from public, anon, authenticated;
grant execute on function public.radius_consume_free_daily(uuid, integer) to service_role;
