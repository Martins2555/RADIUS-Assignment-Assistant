# RADIUS Database Reference

> ## ⚠️ RECONSTRUCTED / UNVERIFIED
>
> Everything in this document and in `supabase/migrations/*.sql` was **reconstructed on 2026-12-21 by reading the application source code** (`src/*` and `api/*`).
> **It has NOT been compared with, applied to, or tested against the live Supabase project.**
> Tables created before this document existed may have different column sizes, extra columns, triggers, helper tables, or slightly different RLS policies in production.
>
> **Before applying any SQL to a real project:**
> 1. Have a human compare `pg_policies`, table definitions and function bodies from the Supabase dashboard (`Project → SQL Editor`) against this document.
> 2. Test on a **Supabase branch database, staging project, or local `supabase start` Postgres** first — never straight to production.
> 3. Confirm `request_logs` has the SELECT policy (`user_id = auth.uid()`) before expecting **Settings → Usage analytics** (Item 19) to load for a normal signed-in user.

---

## 1. How Supabase is connected

| Environment | Client / auth | Where used | Bypasses RLS? |
|---|---|---|---|
| Browser | `createClient(VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY)` in `src/supabaseClient.js` with user session JWT | All `.from(...)` and `.rpc(...)` calls in `src/*.jsx` | No (RLS applies) |
| Vercel functions (`api/*.js`) | `createClient(VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY, { global: { headers: { Authorization: 'Bearer <user-jwt>' } } })` (`supabaseAsUser` in `api/generate.js`; `db` in `api/project-extract.js` line 75 and `api/project-generate.js` line 78) | Saving assistant messages, reading profiles/memory/project files, updating `project_files` status/`extracted_text`, creating signed URLs for `assignment-images`, `request_logs` insert | No (runs as that user — RLS applies) |
| Vercel functions (`api/delete-account.js`, `api/cron-reminders.js`) | `createClient(VITE_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY)` | Account cleanup, sending scheduled push reminders | **Yes** — service role bypasses RLS (`SUPABASE_SERVICE_ROLE_KEY` must never appear in browser code) |

---

## 2. Tables (public schema)

The code queries **11 tables** via `.from('<table>')` plus `.rpc(...)` functions listed in §5. Column lists below are compiled from `.select(...)`, `.insert(...)`, `.update(...)`, `.upsert(...)` and `.eq(...)` strings across `src/` and `api/`.

### `conversations`
| Column | Type (reconstructed) | Notes / source evidence |
|---|---|---|
| `id` | `uuid PK default gen_random_uuid()` | Selected as `id`; returned from insert |
| `user_id` | `uuid` FK → `auth.users(id)` | `insert` sets `session.user.id` |
| `title` | `text` | Renamed via `.update({ title })` and `/api/title` (`smartTitle` fallback) |
| `mode` | `text` | `'calculative'` or `'non-calculative'` in chat |
| `subject` | `text` nullable | Optional subject from input |
| `is_pinned` | `boolean default false` | Sidebar pin/unpin. **Added later**: App falls back to a SELECT/INSERT without `is_pinned` if Postgres says the column is missing |
| `project_id` | `uuid` nullable FK → `projects(id)` `on delete set null` | Set only for Project tool chats. **Added later**: App retries insert/select without it if missing |
| `created_at` | `timestamptz default now()` | Default timestamps |
| `updated_at` | `timestamptz default now()` | Ordered by descending `updated_at` in sidebar and `/api/generate` memory lookup |

RLS (reconstructed): `user_id = auth.uid()` for SELECT / INSERT / UPDATE / DELETE. `handleDeleteConversation` deletes matching `messages` and then the conversation (also FK cascade recommended).

### `messages`
> **`messages` does NOT have a `user_id` column in code.** Ownership is resolved through `conversations.user_id`. `api/delete-account.js` deletes messages with `.in('conversation_id', conversationIds)` (never `.eq('user_id', ...)`).

| Column | Type (reconstructed) | Notes |
|---|---|---|
| `id` | `uuid PK` | Message bubble keys, feedback update `.eq('id', messageId)` |
| `conversation_id` | `uuid` FK → `conversations(id)` on delete cascade | Always `.eq('conversation_id', ...)` in selects/inserts |
| `role` | `text` | `'user'` or `'assistant'` |
| `content` | `text` | Full text + attachment markdown (`![...](signedUrl)` / `[file](...)`) + metadata comments (`<!--KIND:...-->`, `<!--SRC:...-->`, `<!--STUDY:...-->`) and stop markers. Sidebar searches `content` with `.ilike(...)` (RLS must ensure it only searches the user's own conversations!) |
| `feedback` | `text` nullable | `'up'` or `'down'` (or set back to `null`) via `.update({ feedback })` |
| `created_at` | `timestamptz default now()` | `api/generate.js` also filters `.gt('created_at', requestStartedAt)` |

RLS (reconstructed): `exists (select 1 from public.conversations c where c.id = messages.conversation_id and c.user_id = auth.uid())` for SELECT, INSERT (`with check`), UPDATE (for `feedback`, also with `with check`), and DELETE.

### `profiles`
| Column | Type (reconstructed) | Notes |
|---|---|---|
| `user_id` | `uuid PK` FK → `auth.users(id)` | Upserted with `user_id: session.user.id` (no `id` column referenced anywhere) |
| `nickname` | `text` nullable | |
| `avatar_url` | `text` nullable | Public URL from `avatars` bucket + `?t=...` cache buster |
| `streak_count` | `integer default 0` | Displayed in Settings; refreshed by `touch_daily_streak` RPC |
| `last_active_date` | `date` (or text) nullable | Selected in App and cron reminders; written by `touch_daily_streak` |
| `response_style` | `text default 'balanced'` | `'concise'`, `'balanced'`, `'detailed'` |
| `preferred_subject` | `text default 'auto'` | Subject preference (`'auto'` default in `GlassSelect`) |
| `always_diagrams` | `boolean default true` | UI treats anything except `false` as on (`profile?.always_diagrams !== false`) |

RLS (reconstructed): `user_id = auth.uid()` for ALL (browser reads/upserts it; `/api/generate` also does a harmless user-JWT `.select('user_id').from('profiles').limit(1)` on continuation requests — so SELECT policy is required!).

### `user_memory`
| Column | Type | Notes |
|---|---|---|
| `user_id` | `uuid PK` FK → `auth.users(id)` | Upsert key |
| `notes` | `text[]` | Array of strings (App caps at last 30 items, each sliced to 160 chars) |
| `enabled` | `boolean default true` | Toggled in Settings → Memory; `/api/memory` and `/api/generate` read it |
| `updated_at` | `timestamptz` | Explicitly set by App and `/api/memory` |

RLS (reconstructed): `user_id = auth.uid()` for ALL.

### `projects`
| Column | Type | Notes |
|---|---|---|
| `id` | `uuid PK` | Selected for project links |
| `user_id` | `uuid` FK → `auth.users(id)` | Set on insert `{ user_id, name }` |
| `name` | `text` | |
| `created_at` | `timestamptz` | Ordered `created_at desc` |

RLS (reconstructed): `user_id = auth.uid()` for ALL.

### `project_files`
| Column | Type | Notes |
|---|---|---|
| `id` | `uuid PK` | Passed as `fileId` to `/api/project-extract` |
| `project_id` | `uuid` FK → `projects(id)` on delete cascade | Filtered on heavily |
| `user_id` | `uuid` FK → `auth.users(id)` | Inserted on upload and by `/api/project-generate`; also queried in `api/delete-account.js` (`.delete().eq('user_id', userId)`) |
| `name` | `text` | Original filename or generated notes title |
| `mime_type` | `text` | `'application/pdf'`, image mimes, `'text/plain'`, `'text/markdown'` |
| `storage_path` | `text` nullable | **Can be `null`** — AI-generated study notes are saved directly in `extracted_text` with `storage_path: null`, `mime_type: 'text/markdown'`, `status: 'ready'` |
| `status` | `text default 'pending'` | `'pending'` → `'processing'` → `'ready'` or `'failed'` (`/api/project-extract` updates `status` and `error`) |
| `error` | `text` nullable | Failure message shown in project UI |
| `char_count` | `integer` nullable | `extracted_text.length` |
| `extracted_text` | `text` nullable | Extracted content read by `/api/generate` (`.eq('status', 'ready')`) for Project context |
| `created_at` | `timestamptz` | Ordered ascending |

RLS (reconstructed): `user_id = auth.uid()` for ALL (works because every inserted row carries `user_id`). Note `/api/project-extract` also calls `.eq('id', fileId)` after verifying the row — the app uses a user-JWT client (or admin, depending on route setup), verify in live project.

### `study_library`
| Column | Type | Notes |
|---|---|---|
| `id` | `uuid PK` | `.eq('id', item.id)` on delete in `src/study.jsx` |
| `user_id` | `uuid` FK → `auth.users(id)` | Filtered implicitly via RLS in `LibraryScreen` (selects only `id, kind, ...` — relies on RLS to scope to current user!) |
| `kind` | `text` | Filter chips in `src/study.jsx`: `'quiz'`, `'summary'`, `'solution'`, `'explain'`, `'hint'`, `'note'` (filter `'all'` is UI-only) |
| `title` | `text` | Trimmed and capped at 80 chars by App (`slice(0, 80)`) |
| `content` | `text` | Saved markdown body (`content || ''`) |
| `data` | `jsonb` nullable | Structured quiz/flashcard data when `kind === 'quiz'` (rendered by `StudyDeck` when non-null) |
| `project_id` | `uuid` nullable FK → `projects(id)` | Set for Project saves; App retries insert without `project_id` if column missing (so the column is a later addition) |
| `created_at` | `timestamptz` | Ordered `created_at desc` |

RLS (reconstructed): **`user_id = auth.uid()` for ALL is critical here** — `LibraryScreen` queries `.from('study_library').select(...)` **without `.eq('user_id', ...)`**, relying on RLS alone to hide other students' items.

### `saved_files` ("My Uploads")
| Column | Type | Notes |
|---|---|---|
| `id` | `uuid PK` | Row id |
| `user_id` | `uuid` FK → `auth.users(id)` | Inserted and listed (`select('id, name, mime_type, storage_path').order('created_at', ...)` relies on RLS or user filter — insert sets `user_id` explicitly; list relies on RLS!) |
| `name` | `text` | Display name |
| `mime_type` | `text` | e.g. `image/png`, `application/pdf` |
| `storage_path` | `text` | Path inside the `assignment-images` bucket (`${user_id}/saved-...`) |
| `created_at` | `timestamptz` | Ordered `created_at desc` |

RLS (reconstructed): `user_id = auth.uid()` for ALL (also relied on for `.select(...)` without explicit user filter).

### `push_subscriptions`
| Column | Type | Notes |
|---|---|---|
| `id` | `uuid PK` | Read and deleted by `.eq('id', s.id)` in `api/_push.js` and `api/cron-reminders.js` (using service role) |
| `user_id` | `uuid` FK → `auth.users(id)` | Owner |
| `endpoint` | `text unique` | Upsert uses `{ onConflict: 'endpoint' }` and update/delete filter `.eq('endpoint', ...)` — **unique constraint on `endpoint` is required** for that upsert |
| `p256dh` | `text` | `sub.toJSON().keys.p256dh` |
| `auth` | `text` | `sub.toJSON().keys.auth` |
| `notify_replies` | `boolean default true` | Reply push preference |
| `notify_reminders` | `boolean default true` | Streak reminder preference (`api/cron-reminders.js` filters `.eq('notify_reminders', true)`) |
| `user_agent` | `text` | `(navigator.userAgent || '').slice(0, 200)` |

RLS (reconstructed): `user_id = auth.uid()` for ALL.

### `request_logs` (telemetry — written in `api/generate.js` via user JWT)
Every row is inserted by `logRequest(fields)` (`api/generate.js` ~line 749), which builds:
`{ user_id: authedUser.id, tool: body.tool.slice(0,20) || null, mode: body.mode.slice(0,20) || null, latency_ms: Date.now() - t0, ...logCtx, ...fields }`.

**Important timing fact for analytics (`src/usageStats.js`):** `logCtx` is only assigned part-way through the handler (after quota, lock, and file-size checks — line ~1109). Therefore early-exit logs do **not** contain `subject`, `action_kind`, `has_files`, `prompt_chars`, `diagram_rules`, `streamed`, `searched` or history counts — those columns are `NULL` on those rows:

| `status` value | `error_status` | What is populated | What is null / missing |
|---|---|---|---|
| `'rate_limited'` | `429` | `user_id, tool, mode, latency_ms, status, error_status` | `provider` (null), `attempts` (null), `logCtx` fields (null) |
| `'locked'` | `402` | `user_id, tool, mode, latency_ms, status, error_status` | Same — free messages used up (`access.reason` is returned to client, not stored in `request_logs`) |
| `'failed'` (files too big) | `413` | Above + `attempts: 'files too big'` | `provider` null, `logCtx` null |
| `'failed'` (all models failed / threw) | `429`, `503`, or `500` | `user_id, tool, mode, latency_ms, error_status, attempts` (failure trail, ≤400 chars), sometimes `prep_ms`/`model_wait_ms` (and `logCtx` if thrown after line 1109) | **`provider` is null** — no model served the reply (`api/generate.js` only sets `provider` on `successFields()` or `'partial'`) |
| `'ok'` / `'partial'` | (null) | `provider` (label or null for partial), `reply_chars`, `first_token_ms` (if stream), `input_tokens`, `output_tokens`, `thinking_tokens`, `cached_tokens` (Gemini usage — non-Gemini providers may have null `usage`!), `arithmetic_flags` (int), `prep_ms`, `model_wait_ms` (may be null), `attempts` (null if first model succeeded, otherwise failure trail of earlier models), plus `logCtx` fields | `error_status` null |

Column meanings:
- `tool`: tool id from `TOOLS` (`chat`, `notes`, `project`, `tutor`, `quiz`?, etc. — sliced to 20 chars from `body.tool`).
- `mode`: `'calculative'` or `'non-calculative'` (sliced to 20 chars).
- `subject`: user's typed subject string (up to **40 chars** — **the only user-typed string fragment in this table**).
- `action_kind`: non-null only for quick-action runs (`.action.kind`, ≤20 chars, e.g. quiz/hint/summary/explain/solution); ordinary questions have `action_kind = null`.
- `provider`: `attempt.label` strings such as `gemini:<model>` (occasionally ending `:last-resort`), `groq:<model>`, `mistral:<model>` (or `<name>-vision:<model>` for vision routes), `cerebras:<model>`, `openrouter:<model>`, or `instant` (instant canned reply path).
- **Privacy:** Prompt and answer **text bodies are never stored** in `request_logs`. Stored metrics are lengths (`prompt_chars`, `reply_chars`), counts (`history_in`, `history_sent`, `file_count`, token counts, `arithmetic_flags`), booleans (`has_files`, `searched`, `diagram_rules`, `streamed`), timings (`latency_ms`, `first_token_ms`, `prep_ms`, `model_wait_ms`) and labels (`tool`, `mode`, `subject` ≤40 chars, `provider`, `action_kind`, `status`, `attempts` ≤400 chars of model labels/status codes).
- **Retention / account deletion:** `api/delete-account.js` does not call `.from('request_logs').delete()` — it only deletes conversations, messages, profiles, rate_limits, study_library, saved_files, user_memory, push_subscriptions, project_files and projects explicitly, then calls `auth.admin.deleteUser(userId)`. Therefore **deletion of `request_logs` on account deletion depends on an `ON DELETE CASCADE` foreign key to `auth.users(id)`** (included in our reconstructed SQL). **Flag for human check on live DB.**

RLS required for Item 19:
- `INSERT` policy: `for insert to authenticated with check (user_id = auth.uid())` (already needed for `api/generate.js` `logRequest` to work under `supabaseAsUser` — confirmed code intends RLS insert via user JWT).
- `SELECT` policy: `for select to authenticated using (user_id = auth.uid())` — needed by the new Usage analytics card. If your live DB never granted SELECT on `request_logs` to `authenticated`, the usage card must be run after adding this policy (the UI shows a friendly "not available yet" state on RLS/policy error until then).
- No UPDATE/DELETE policies for regular users.

### `rate_limits` (minimal inference)
`api/delete-account.js` runs `.from('rate_limits').delete().eq('user_id', userId)`, so the table exists with at least `user_id`. Everything else (`created_at`/timestamps array, etc.) belongs to `radius_rate_limit_fix.sql`, which is **not in this repo** — treat its columns in our migration as a placeholder and verify on live DB.

---

## 3. Row Level Security summary

RLS is enabled on all 11 tables. Ownership predicate is `user_id = auth.uid()` on every table **except `messages`**, which uses ownership of its parent `conversations` row (`exists (...)`). Two tables (`study_library` list view and `saved_files` list view, plus `profiles` continuation probe) are queried without `.eq('user_id', ...)` and rely 100% on RLS for privacy — double-check those policies are active on live.

## 4. Storage buckets

| Bucket | Visibility | Path convention (all under `<user_id>/`) | Reads | Writes / upserts | Deletes |
|---|---|---|---|---|---|
| `assignment-images` | **Private** (`public: false`) | `<uid>/<ts>-<rand>.<ext>` (chat attachments), `<uid>/saved-...` (My Uploads), `<uid>/proj-<projectId>-...` (Project uploads) | `createSignedUrl(path, ...)` (10y TTL for chat attachments baked into `messages.content`; 1h TTL in `src/uploads.jsx`) and `createSignedUrls` — requires **SELECT** policy on `storage.objects` | `.upload(path, blob, { contentType })` (`{ contentType: ... }`, upsert default false for new paths) — requires **INSERT** policy | `.remove([path])` on remove/upload failure/account cleanup — requires **DELETE** policy |
| `avatars` | **Public** (`public: true`) | `<uid>/avatar.<ext>` | `getPublicUrl(path)` (public URL) | `.upload(path, file, { contentType, upsert: true })` — requires **INSERT and UPDATE** policies for own folder on `storage.objects` | Service-role cleanup in `delete-account.js` (and optional user DELETE) |

All paths start with `foldername(name)[1] = auth.uid()::text` (first path segment equals user UUID), which matches `<user_id>/...` in all three upload locations.

---

## 5. RPC functions (contracts inferred from call sites — SQL bodies NOT in repo)

Two referenced migration filenames appear in `api/generate.js` comments — `radius_rate_limit_fix.sql` and `radius_access_lock.sql` — **neither file is committed to this repository**. Because these functions implement **paid/unlock-code access, free-message quotas and hourly rate limits**, we deliberately do **not** ship guessed function bodies in `supabase/migrations/` (a guessed body could grant free unlocks or break locking). Export the live definitions with a human (`pg_get_functiondef` in Supabase SQL editor) and store them properly in migrations.

Exact signatures and return shapes the frontend/server rely on:

| RPC | Arguments sent by code | Expected `data` shape used by code | Where called | Behaviour inferred |
|---|---|---|---|---|
| `rl_check` | `{ p_limit: 20, p_window_minutes: 60 }` | `boolean` (`true` = within limit; `rateLimitOk === false` → 429) | `api/generate.js` | Atomically increments per-user rolling-window counter and returns whether under `p_limit` in `p_window_minutes` |
| `rl_refund` | `{}` (no params) | Ignored (fire-and-forget via `await supabaseAsUser.rpc('rl_refund')`) | `api/generate.js` | Undoes one `rl_check` increment for the current user (`refundQuota()` on failed reply / locked) |
| `rl_used` | `{ p_window_minutes: 60 }` | `number` (`typeof serverCount === 'number'` shown as "requests left this hour" via `HOURLY_LIMIT - used`) | `src/App.jsx` `fetchUsage()` | Count of requests recorded for the calling user in the last `p_window_minutes` minutes |
| `check_rate_limit` | `{ p_limit: 20, p_window_minutes: 60 }` | `boolean` | `api/generate.js` (fallback when `rl_check` RPC errors / missing) | Older non-refundable version of hourly check (used if `rl_check` SQL wasn't run) |
| `consume_message` | `{}` (no params) | Object: `{ allowed: boolean, reason?: string }` (code checks `access.allowed === false` → 402 with `reason: access.reason \|\| 'limit'` and `access.allowed === true` → `accessCharged = true`) | `api/generate.js` | Counts/consumes one free/trial message atomically for `auth.uid()`; skips for continuations |
| `refund_message` | `{}` | Ignored | `api/generate.js` | Refunds a message consumed by `consume_message` when reply fails |
| `get_access_status` | `{}` | `{ mode: string, trial_ends_at?: string, grace_left?: number, daily_left?: number }` — `mode` compared against `'unlocked'`, `'unauthenticated'`, `'trial'`, `'grace'`, `'daily'`; `trial_ends_at` is ISO timestamp subtracted from `Date.now()`; `daily_left` and `grace_left` are numbers | `src/App.jsx` `fetchAccess()` (`accessBlocked()` is true iff `access.mode === 'daily' && access.daily_left <= 0`) | Returns student's current access tier (unlock-code unlocked, trial with end time, grace messages remaining, daily free allowance left) |
| `redeem_code` | `{ p_code: string }` (`code` raw or uppercased string from `LockModal`; App uppercases input via `setCode(e.target.value.toUpperCase())`) | `{ ok: boolean, reason?: string }` — `data.reason === 'too_many_attempts'` shows 15-minute lockout message; other falsy `ok` shows invalid code message | `src/modals.jsx` `LockModal` | Marks an unlock code as used by this account (one account per code), marks user unlocked, rate-limits wrong guesses |
| `touch_daily_streak` | `{}` | `number` (`if (!error && typeof data === 'number')` sets `profile.streak_count`) | `src/App.jsx` `touchStreak()` | Updates `profiles.streak_count` and `profiles.last_active_date` once per calendar day, returns current streak count |

Because `consume_message`, `refund_message`, `get_access_status` and `redeem_code` are called via user JWT from `/api/generate` and `LockModal` (anon/authenticated key), they need `EXECUTE` granted to `authenticated` (or `anon` for `get_access_status` if unauthenticated landing uses it) and are typically `security definer` functions managing private access tables. Check live grants with `information_schema.routine_privileges` — do not guess.

---

## 6. Additional schema objects inferred indirectly

- **`updated_at` maintenance on `conversations`:** Checked with `grep updated_at src/App.jsx` — `updated_at` only appears in `.select(...)` and `.order('updated_at', { ascending: false })` calls (lines 514–530, 1674). Client code updates `title` and `is_pinned` on `conversations` and inserts into `messages`, but never updates `updated_at` when sending a message. Yet the sidebar lists recent chats by `updated_at` descending. So the live DB **likely already has a database trigger on `messages` updating `conversations.updated_at`** (or an RPC doing so). `supabase/migrations/20261221090300_reconstructed_updated_at_triggers.sql` provides an explicit reference trigger for fresh/staging databases — **confirm live trigger names first** so you do not install a duplicate bump trigger on production.
- **Indexes** in our SQL are performance suggestions (user_id/created_at for listings and RLS joins, conversation_id/created_at for message loads). Live index names will differ — `create index if not exists` with different names will create extra indexes rather than replace live ones. Review before applying!
