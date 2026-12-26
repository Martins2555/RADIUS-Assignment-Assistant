-- RECONSTRUCTED / UNVERIFIED (repo convention). Applied to the live project on 2026-12-26.
-- Step 1 (safe to run before the new code is live).
create table if not exists public.side_usage (
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null,
  window_started_at timestamptz not null default now(),
  used integer not null default 0,
  primary key (user_id, kind)
);
alter table public.side_usage enable row level security;
revoke all on public.side_usage from anon, authenticated;

create or replace function public.side_limit(p_kind text)
returns boolean language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  cap int := case p_kind when 'title' then 60 when 'memory' then 60 when 'extract' then 30 when 'generate' then 10 end;
  n int;
begin
  if uid is null or cap is null then return false; end if;
  insert into side_usage as s (user_id, kind, used) values (uid, p_kind, 1)
  on conflict (user_id, kind) do update set
    used = case when s.window_started_at <= now() - interval '1 hour' then 1 else least(s.used + 1, cap + 1) end,
    window_started_at = case when s.window_started_at <= now() - interval '1 hour' then now() else s.window_started_at end
  returning used into n;
  return n <= cap;
end $$;
revoke all on function public.side_limit(text) from public, anon;
grant execute on function public.side_limit(text) to authenticated;

create or replace function public.refund_message_for(p_user uuid)
returns void language sql security definer set search_path = public as $$
  update usage_limits set
    grace_used = case when last_bucket = 'grace' and grace_used > 0 then grace_used - 1 else grace_used end,
    day_count = case when last_bucket = 'day' and day_count > 0 then day_count - 1 else day_count end,
    last_bucket = null
  where user_id = p_user;
$$;

create or replace function public.rl_refund_for(p_user uuid)
returns void language sql security definer set search_path = public as $$
  delete from api_usage where id = (select id from api_usage where user_id = p_user order by id desc limit 1);
$$;

revoke all on function public.refund_message_for(uuid) from public, anon, authenticated;
revoke all on function public.rl_refund_for(uuid) from public, anon, authenticated;
grant execute on function public.refund_message_for(uuid) to service_role;
grant execute on function public.rl_refund_for(uuid) to service_role;
