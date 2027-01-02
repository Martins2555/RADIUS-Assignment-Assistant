-- RECONSTRUCTED / UNVERIFIED: proposed 2027-01-02, not yet applied to the live project.
-- Provider budget state (Phase A, FIX-PLAN §3.2): shared view of free-tier
-- provider usage across Vercel instances.
--
-- PROPOSED ONLY: Martins applies this in the Supabase SQL editor (or via a
-- write-scoped token) and then sets PROVIDER_BUDGET_DB=on in Vercel. Until
-- then api/generate.js uses per-instance budget state and never calls the
-- RPC. No user data is stored here, only provider labels and counters.

create table if not exists public.provider_budget (
  label text not null,
  bucket_minute timestamptz not null,
  attempts integer not null default 0,
  failures integer not null default 0,
  last_status integer,
  updated_at timestamptz not null default now(),
  primary key (label, bucket_minute)
);

alter table public.provider_budget enable row level security;
-- No policies: service-role only, like the other server-only tables.

create or replace function public.radius_provider_touch(p_label text, p_status integer)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.provider_budget (label, bucket_minute, attempts, failures, last_status, updated_at)
  values (left(p_label, 120), date_trunc('minute', now()), 1, case when p_status >= 400 then 1 else 0 end, p_status, now())
  on conflict (label, bucket_minute) do update
    set attempts = provider_budget.attempts + 1,
        failures = provider_budget.failures + (case when p_status >= 400 then 1 else 0 end),
        last_status = p_status,
        updated_at = now();
  -- Keep the table tiny: drop buckets older than 2 days.
  delete from public.provider_budget where bucket_minute < now() - interval '2 days';
end;
$$;

revoke all on function public.radius_provider_touch(text, integer) from public, anon, authenticated;
grant execute on function public.radius_provider_touch(text, integer) to service_role;
