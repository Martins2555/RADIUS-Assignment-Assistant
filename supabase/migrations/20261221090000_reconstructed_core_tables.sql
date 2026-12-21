-- ============================================================================
-- RECONSTRUCTED / UNVERIFIED — DO NOT RUN AGAINST PRODUCTION WITHOUT REVIEW
-- ----------------------------------------------------------------------------
-- Reconstructed on 2026-12-21 purely from source-code usage in this repository
-- (src/*.jsx, src/*.js, api/*.js). It has NOT been diffed with, applied to, or
-- verified against the project's live Supabase database.
--
-- Column types, defaults, CHECKs and foreign keys here are best-effort matches to
-- how the code reads and writes them; the live project may differ (e.g. column
-- sizes, extra columns added by uncommitted SQL scripts, or missing FK actions).
--
-- Known NOT included here:
--   * The SQL bodies and backing tables of `rl_check`, `rl_refund`, `rl_used`,
--     `check_rate_limit` (referred to in api/generate.js comments as
--     `radius_rate_limit_fix.sql`, which is NOT in this repository), and of
--     `consume_message`, `refund_message`, `get_access_status`, `redeem_code`
--     (referred to as `radius_access_lock.sql`, also NOT in this repository).
--   * `touch_daily_streak` SQL body (only its contract is documented in
--     docs/DATABASE.md).
-- Test on a Supabase branch / local Postgres first and diff against live.
-- ============================================================================

create extension if not exists pgcrypto;

-- 1. Projects (groups course material files and chats together) ----------------
create table if not exists public.projects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  created_at timestamptz not null default now()
);

create index if not exists projects_user_id_created_at_idx on public.projects (user_id, created_at desc);

-- 2. Conversations --------------------------------------------------------------
create table if not exists public.conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null default 'New chat',
  mode text not null default 'calculative',
  subject text,
  is_pinned boolean not null default false,
  project_id uuid references public.projects(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists conversations_user_id_updated_at_idx on public.conversations (user_id, updated_at desc);
create index if not exists conversations_project_id_idx on public.conversations (project_id);

-- 3. Messages (note: messages rows do NOT have user_id; they belong to a conversation)
-- `content` can embed attachment markdown links, plus HTML comments such as
-- `<!--KIND:...-->`, `<!--SRC:...-->`, `<!--STUDY:...-->`, and stop markers.
create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  content text not null default '',
  feedback text check (feedback in ('up', 'down')),
  created_at timestamptz not null default now()
);

create index if not exists messages_conversation_id_created_at_idx on public.messages (conversation_id, created_at asc);

-- 4. Profiles (keyed by user_id, upserted with user_id from App) ----------------
create table if not exists public.profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  nickname text,
  avatar_url text,
  streak_count integer not null default 0,
  last_active_date date,
  response_style text not null default 'balanced',
  preferred_subject text default 'auto',
  always_diagrams boolean not null default true
);

-- 5. User memory (one row per user; notes array up to ~30 strings of <=160 chars in app)
create table if not exists public.user_memory (
  user_id uuid primary key references auth.users(id) on delete cascade,
  notes text[] not null default '{}'::text[],
  enabled boolean not null default true,
  updated_at timestamptz not null default now()
);

-- 6. Project files (extracted_text + char_count filled by /api/project-extract) -
-- Generated study notes also live here with mime_type = 'text/markdown',
-- storage_path = null and status = 'ready'.
create table if not exists public.project_files (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  mime_type text,
  storage_path text,
  status text not null default 'pending', -- observed: pending, processing, ready, failed
  error text,
  char_count integer,
  extracted_text text,
  created_at timestamptz not null default now()
);

create index if not exists project_files_project_id_created_at_idx on public.project_files (project_id, created_at asc);
create index if not exists project_files_user_id_idx on public.project_files (user_id);

-- 7. Study library (saved summaries, quizzes, solutions, explanations, hints, notes)
-- `data` holds structured decks (e.g. flashcards / quiz questions) as JSON.
-- Observed `kind` values in src/study.jsx: quiz, summary, solution, explain, hint, note.
create table if not exists public.study_library (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null,
  title text not null default 'Saved item',
  content text not null default '',
  data jsonb,
  project_id uuid references public.projects(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists study_library_user_id_created_at_idx on public.study_library (user_id, created_at desc);

-- 8. Saved files ("My Uploads" — pointers to files kept in assignment-images storage)
create table if not exists public.saved_files (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text,
  mime_type text,
  storage_path text not null,
  created_at timestamptz not null default now()
);

create index if not exists saved_files_user_id_created_at_idx on public.saved_files (user_id, created_at desc);

-- 9. Push subscriptions (upserted with onConflict: 'endpoint')
create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  notify_replies boolean not null default true,
  notify_reminders boolean not null default true,
  user_agent text
);

create index if not exists push_subscriptions_user_id_idx on public.push_subscriptions (user_id);

-- 10. Request logs (written via user-JWT Supabase client in api/generate.js logRequest)
-- IMPORTANT: many columns are null for early-exit failures (rate_limited 429,
-- locked 402, files too big 413, exceptions before prep) and `provider` is null
-- when no model served the answer. See docs/DATABASE.md for exact logging rules.
create table if not exists public.request_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),

  -- Always included by logRequest():
  tool text,
  mode text,
  latency_ms integer,

  -- logCtx (assigned after quota/lock/file-size gates in api/generate.js):
  subject text,
  action_kind text,
  has_files boolean,
  file_count integer,
  searched boolean,
  history_in integer,
  history_sent integer,
  diagram_rules boolean,
  prompt_chars integer,
  streamed boolean,

  -- Per-outcome fields:
  status text, -- observed: ok, partial, failed, rate_limited, locked
  error_status integer,
  provider text, -- label like 'gemini:<model>', 'groq:<model>', 'mistral:<model>', 'instant'; NULL on failed attempts
  attempts text, -- provider failure/attempt trail (<= 400 chars)
  reply_chars integer,
  first_token_ms integer,
  prep_ms integer,
  model_wait_ms integer,
  input_tokens integer,
  output_tokens integer,
  thinking_tokens integer,
  cached_tokens integer,
  arithmetic_flags integer
);

create index if not exists request_logs_user_id_created_at_idx on public.request_logs (user_id, created_at desc);

-- 11. Rate limits -------------------------------------------------------------------
-- MINIMALLY INFERRED: code only touches rate_limits via `.delete().eq('user_id', ...)`
-- in api/delete-account.js and via the rpc() functions listed in docs/DATABASE.md.
-- The real table structure lives in uncommitted SQL (`radius_rate_limit_fix.sql`).
-- Review against the live database before using this placeholder definition.
create table if not exists public.rate_limits (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create index if not exists rate_limits_user_id_created_at_idx on public.rate_limits (user_id, created_at desc);
