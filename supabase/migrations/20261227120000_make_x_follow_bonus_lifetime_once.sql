-- RECONSTRUCTED / UNVERIFIED: apply only after reviewing against the live schema.
-- The X follow bonus is a one-time account claim, not a recurring daily claim.
-- Keep claim_day so the five extra messages apply only on the Nigeria-local day
-- the user claims it; the primary key on user_id prevents claiming again later.
create or replace function public.radius_claim_x_bonus(p_user_id uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_day date := (now() at time zone 'Africa/Lagos')::date;
  v_rows integer;
  v_claim_day date;
begin
  if p_user_id is null then raise exception 'missing user'; end if;
  insert into public.radius_x_bonus_claims(user_id, claim_day)
  values (p_user_id, v_day)
  on conflict (user_id) do nothing;
  get diagnostics v_rows = row_count;
  select claim_day into v_claim_day
  from public.radius_x_bonus_claims
  where user_id = p_user_id;
  return jsonb_build_object(
    'claimed', v_rows = 1,
    'bonus', case when v_rows = 1 then 5 else 0 end,
    'claim_day', v_claim_day
  );
end;
$$;
revoke all on function public.radius_claim_x_bonus(uuid) from public, anon, authenticated;
grant execute on function public.radius_claim_x_bonus(uuid) to service_role;
