-- RECONSTRUCTED / UNVERIFIED (repo convention). Applied to the live project on 2026-12-26.
-- Step 2: run only after the new api/generate.js is live.
revoke all on function public.refund_message() from public, anon, authenticated;
revoke all on function public.rl_refund() from public, anon, authenticated;
