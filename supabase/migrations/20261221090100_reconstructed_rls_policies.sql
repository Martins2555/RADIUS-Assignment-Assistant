-- ============================================================================
-- RECONSTRUCTED / UNVERIFIED — DO NOT RUN AGAINST PRODUCTION WITHOUT REVIEW
-- ----------------------------------------------------------------------------
-- Row Level Security policies inferred from how browser (user JWT via Supabase
-- anon key) and server routes (user-JWT clients vs service-role admin client)
-- access each table in this repository.
--
--   * `api/delete-account.js` uses SUPABASE_SERVICE_ROLE_KEY, which BYPASSES RLS.
--   * `api/generate.js`, `api/memory.js` and `src/*.jsx` use the user's JWT, so
--     they rely on RLS policies on these tables.
--   * `request_logs` uses INSERT (from api/generate.js `supabaseAsUser`) and needs
--     SELECT (`user_id = auth.uid()`) for students to read their own analytics in
--     Settings -> Usage. On the live project this SELECT policy MUST be confirmed
--     to exist before Usage analytics can work with a non-admin JWT.
--   * Messages have no user_id column; ownership is inherited via `conversations`.
--   * No UPDATE or DELETE policies are granted on `request_logs` (append-only logs).
-- ============================================================================

alter table public.projects enable row level security;
alter table public.conversations enable row level security;
alter table public.messages enable row level security;
alter table public.profiles enable row level security;
alter table public.user_memory enable row level security;
alter table public.project_files enable row level security;
alter table public.study_library enable row level security;
alter table public.saved_files enable row level security;
alter table public.push_subscriptions enable row level security;
alter table public.request_logs enable row level security;
alter table public.rate_limits enable row level security;

-- Projects -------------------------------------------------------------------
drop policy if exists "Users manage own projects" on public.projects;
create policy "Users manage own projects" on public.projects
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- Conversations ---------------------------------------------------------------
drop policy if exists "Users manage own conversations" on public.conversations;
create policy "Users manage own conversations" on public.conversations
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- Messages (ownership through parent conversation; code updates `feedback`) ----
drop policy if exists "Users read messages in own conversations" on public.messages;
create policy "Users read messages in own conversations" on public.messages
  for select to authenticated
  using (exists (
    select 1 from public.conversations c
    where c.id = messages.conversation_id and c.user_id = auth.uid()
  ));

drop policy if exists "Users insert messages in own conversations" on public.messages;
create policy "Users insert messages in own conversations" on public.messages
  for insert to authenticated
  with check (exists (
    select 1 from public.conversations c
    where c.id = messages.conversation_id and c.user_id = auth.uid()
  ));

drop policy if exists "Users update feedback on messages in own conversations" on public.messages;
create policy "Users update feedback on messages in own conversations" on public.messages
  for update to authenticated
  using (exists (
    select 1 from public.conversations c
    where c.id = messages.conversation_id and c.user_id = auth.uid()
  ))
  with check (exists (
    select 1 from public.conversations c
    where c.id = messages.conversation_id and c.user_id = auth.uid()
  ));

drop policy if exists "Users delete messages in own conversations" on public.messages;
create policy "Users delete messages in own conversations" on public.messages
  for delete to authenticated
  using (exists (
    select 1 from public.conversations c
    where c.id = messages.conversation_id and c.user_id = auth.uid()
  ));

-- Profiles (also read by user-JWT in /api/generate and updated via upsert) -------
drop policy if exists "Users manage own profile" on public.profiles;
create policy "Users manage own profile" on public.profiles
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- User memory ------------------------------------------------------------------
drop policy if exists "Users manage own memory" on public.user_memory;
create policy "Users manage own memory" on public.user_memory
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- Project files (rows have user_id; uploads insert user_id explicitly) ---------
drop policy if exists "Users manage own project files" on public.project_files;
create policy "Users manage own project files" on public.project_files
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- Study library -----------------------------------------------------------------
drop policy if exists "Users manage own study library" on public.study_library;
create policy "Users manage own study library" on public.study_library
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- Saved files -------------------------------------------------------------------
drop policy if exists "Users manage own saved files" on public.saved_files;
create policy "Users manage own saved files" on public.saved_files
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- Push subscriptions (read, upsert, update and delete by endpoint) --------------
drop policy if exists "Users manage own push subscriptions" on public.push_subscriptions;
create policy "Users manage own push subscriptions" on public.push_subscriptions
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- Request logs: user can INSERT own rows and SELECT only own rows ----------------
drop policy if exists "Users insert own request logs" on public.request_logs;
create policy "Users insert own request logs" on public.request_logs
  for insert to authenticated
  with check (user_id = auth.uid());

drop policy if exists "Users read own request logs" on public.request_logs;
create policy "Users read own request logs" on public.request_logs
  for select to authenticated
  using (user_id = auth.uid());

-- Rate limits: user_id column policies for SELECT/INSERT/DELETE are only needed if
-- code queries it directly (app calls rpc functions instead); not granted here
-- beyond RLS being enabled so no one can read other students' counters.
