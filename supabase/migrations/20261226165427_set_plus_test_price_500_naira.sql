-- RECONSTRUCTED / UNVERIFIED: reviewed against the applied database migration; retain in migration order.
-- Reviewed price alignment: ₦500 plus the 1.5% domestic card fee is 50,762 kobo.
-- Update this and api/planRules.js together when restoring the standard price.
create or replace function public.radius_grant_plus_payment(
  p_reference text, p_user_id uuid, p_amount_kobo integer, p_currency text, p_paid_at timestamptz, p_days integer default 30
) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_inserted integer; v_expiry timestamptz;
begin
  if p_reference is null or length(p_reference) > 100 or p_amount_kobo <> 50762 or p_currency <> 'NGN' or p_days <> 30 then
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
