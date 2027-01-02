# RADIUS — AI Assignment Assistant

RADIUS is an AI-powered assignment assistant that helps students break down, understand, and solve academic tasks — from calculative problems (math, physics, engineering) to non-calculative assignments (writing, research, humanities).

**Live app:** [radius-assignment-assistant.vercel.app](https://radius-assignment-assistant.vercel.app)

## Features

- **Chat-based interface** — conversations stay on one page, styled like modern AI chat apps
- **Calculative & Non-Calculative modes** — tailored responses depending on subject type
- **Proper math rendering** — equations and fractions render in real formatted LaTeX via KaTeX, not raw text
- **Chat history** — past conversations are saved and accessible from the sidebar
- **Image upload & camera capture** — snap a photo of a handwritten or printed problem and RADIUS reads and solves it
- **Google OAuth & email/password login** — powered by Supabase Auth
- **Dark and light themes**
- **Export replies and whole chats** — single replies export as PDF, Markdown (`.md`), Word or PowerPoint; whole chats export as clean Markdown or printable PDF from the sidebar
- **Guided tour of all 16 tools** — opens on first run (after splash and nickname prompt) and can be replayed anytime from Settings → Replay tour
- **Usage analytics (Settings)** — reads your own `request_logs` via Supabase RLS (`7` / `30` day windows) showing status counts, per-tool usage, latency and provider breakdowns; null-provider failures/rate limits/locks are reported separately rather than blamed on models, with a friendly fallback if the table/policy isn't set up
- **Flashcard spaced repetition** — Study Pack and Revision flashcards support Again / Hard / Good / Easy SM-2 review schedules saved locally in the browser
- **Cross-chat search snippets** — sidebar search finds message text and shows clean snippets with hidden metadata stripped

## Tech Stack

- **Frontend:** React + Vite
- **Backend:** Vercel Serverless Functions (`/api`)
- **Database & Auth & Storage:** Supabase (Postgres, Row Level Security, Storage buckets)
- **AI model:** Google Gemini API
- **Math rendering:** react-markdown, remark-math, rehype-katex, KaTeX

## Getting started (local development)

Requirements: **Node.js 24.x** (matching Vercel and `package.json` `engines`) and npm (a committed `package-lock.json` is included, so use `npm ci` for clean reproducible installs).

```bash
npm ci
npm run dev        # local Vite dev server (Vite proxies nothing by itself; /api runs on Vercel)
```

Before pushing or opening a pull request, run all three locally (CI runs the exact same sequence on Node.js 24):

```bash
npm run check      # verifies no empty source files and no broken/missing imports
npm test           # Vitest unit tests for pure logic (offline — never calls live Supabase/Gemini)
npm run build      # production Vite build (runs npm run check first via prebuild)
```

CI lives in `.github/workflows/ci.yml` (`npm ci` → `npm run check` → `npm test` → `npm run build`).

## Project Structure

- `api/generate.js` — Main Vercel serverless function (Gemini primary + Groq/Mistral/OpenRouter fallback chain, Tavily web search, NDJSON streaming)
- `api/` — Other Vercel functions (`title.js`, `memory.js`, `project-extract.js`, `project-generate.js`, `delete-account.js`, `cron-reminders.js`) and shared `_*.js` helpers
- `src/App.jsx` — Main application shell (`App` auth/session state and `Dashboard` hooks, handlers and view routing)
- `src/chatScreen.jsx` — Presentational chat screen pieces (`ChatScreen`, `ChatComposer`, `ProjectOverlays`) rendered by `Dashboard` with the exact original DOM, classes and refs
- `src/ErrorBoundary.jsx` — Root crash boundary with a friendly "Something went wrong — Reload" screen
- `src/supabaseClient.js` — Supabase browser client setup
- `src/index.css` — Global styles
- `public/` — Static assets, PWA manifest, app icons, logo and service worker (`sw.js`)
- `index.html` — Entry HTML file

## Environment Variables

Set these in **Vercel → Settings → Environment Variables** (or in a local `.env.local` for `npm run dev` — copy `.env.example` to `.env.local` to start).

**Never commit real keys.** Variables prefixed with `VITE_` are compiled into the public browser bundle — they must only ever contain public/publishable values. All other variables stay server-only inside Vercel functions.

| Variable | Required? | Side | What it unlocks / what happens without it |
|---|---|---|---|
| `VITE_SUPABASE_URL` | **Required** | Browser + server | Supabase project URL. Needed for Auth, chat history, storage and all `/api/*` routes (without it `/api/generate` returns HTTP 500). |
| `VITE_SUPABASE_ANON_KEY` | **Required** | Browser + server | Supabase anon/publishable key. Verifies each caller's login JWT and scopes database queries by RLS. |
| `GEMINI_API_KEY` | **Strongly recommended** (primary AI) | Server | Google Gemini primary model. Powers text replies, photo/PDF reading, chat titles and project note extraction. Backup providers can still serve plain-text replies if configured, but photo/PDF features rely on Gemini. |
| `SUPABASE_SERVICE_ROLE_KEY` | Required for account deletion & push reminders | Server (secret!) | Admin client for `/api/delete-account` and daily streak reminders in `/api/cron-reminders`. Never expose to the browser. |
| `GROQ_API_KEY` | Optional (fallback) | Server | Groq text & vision fallback when Gemini is overloaded/rate-limited; also powers the Groq fast lane, chat titles and memory notes (small model first, Gemini only as fallback). Without it, Groq steps are simply skipped. |
| `MISTRAL_API_KEY` | Optional (fallback) | Server | Mistral text & vision fallback in the provider chain. |
| `OPENROUTER_API_KEY` | Optional (fallback) | Server | OpenRouter text & vision fallback in the provider chain. |
| `TAVILY_API_KEY` | Optional (search) | Server | Live web search via Tavily for Research Mode and factual/current non-calculative questions, with source chips. Without it `webSearch` quietly returns `[]` (no search, answers come from model knowledge only). |
| `VITE_VAPID_PUBLIC_KEY` | Needed for push notifications | Browser | Public VAPID key used by the browser's `PushManager.subscribe(...)`. Without it Settings explains push is not configured. |
| `VAPID_PUBLIC_KEY` | Optional alias for push | Server | Server-side VAPID public key (defaults to `VITE_VAPID_PUBLIC_KEY` if unset). |
| `VAPID_PRIVATE_KEY` | Needed for push sending | Server (secret) | Private VAPID key for `web-push` to send notifications. Without a pair, sending quietly no-ops so chat never breaks. |
| `VAPID_SUBJECT` | Optional | Server | VAPID contact subject (mailto: URL or HTTPS site URL); defaults to `https://radiusassist.vercel.app`. |
| `CRON_SECRET` | Required for daily reminder cron | Server (secret) | Bearer token Vercel Cron must send to `/api/cron-reminders`. Compared with `crypto.timingSafeEqual`. Endpoint refuses to run if unset. |
| `CONT_SECRET` | Recommended (for very long answers) | Server (secret) | **Dedicated HMAC key only** for signing multi-part ("continuation") answer tokens (15-minute expiry). Generate with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`. **Never falls back to `SUPABASE_SERVICE_ROLE_KEY` or `GEMINI_API_KEY`.** If unset, cut-off long answers are still delivered as partial text rather than auto-continued. |
| `VITE_SENTRY_DSN` | Optional (error monitoring) | Browser (public DSN) | Your own Sentry project DSN (`VITE_` so it's browser-visible; Sentry DSNs are public client keys, not secret). When set, `src/sentry.js` lazily imports `@sentry/react`, initialises with `sendDefaultPii: false` and `tracesSampleRate: 0`, and `ErrorBoundary` reports render crashes via `captureException`. **When unset, `@sentry/react` is never loaded and nothing is sent anywhere.** Never commit someone else's or a sample DSN. CSP `connect-src` already permits `https://*.ingest.sentry.io` and `https://*.ingest.us.sentry.io`. |
| `VITE_X_HANDLE` | Optional override | Browser | X handle used for profile links when `xUserId` is absent (default `RadiusMO`). `VITE_UNLOCK_X_HANDLE` is accepted as a fallback. |
| `VITE_WHATSAPP_NUMBER` | Optional override | Browser | WhatsApp number (digits only, with country code) for the WhatsApp unlock link (default `2347013892555`). `VITE_UNLOCK_WHATSAPP_NUMBER` is accepted as a fallback. |
| `DEBUG_ERRORS` | Optional (`'true'`/`'false'`) | Server | When `'true'`, appends provider failure codes/which provider served the reply to error messages/replies. Keep `false` (default) in production. |
| `HISTORY_CHARS` | Optional | Server | Max characters of full chat history sent to the model (minimum `20000`, default `30000`). Older middle turns are summarised in code. |
| `GEMINI_MODELS_ORDER` | Optional | Server | Comma-separated Gemini model order (default `gemini-3.8-flash,gemini-3.7-flash,gemini-3.6-flash,gemini-3.5-flash-lite` in `generate.js`). |
| `GROQ_MODEL` / `GROQ_VISION_MODEL` | Optional | Server | Override Groq text (`openai/gpt-oss-120b`) and vision (`qwen/qwen3.8-27b`) model names. |
| `MISTRAL_MODEL` / `MISTRAL_VISION_MODEL` | Optional | Server | Override Mistral text / vision model names (both default `mistral-small-latest`). |
| `OPENROUTER_MODEL` / `OPENROUTER_VISION_MODEL` | Optional | Server | Override OpenRouter text / vision models (pinned free defaults `z-ai/glm-5.3:free` / `google/gemma-4-31b-it:free`; free rosters rotate, so override if one retires). |
| `TITLE_MODEL` / `TITLE_GROQ_MODEL` | Optional | Server | Models used by `/api/title` for AI chat titles (Groq `openai/gpt-oss-20b` first, Gemini `gemini-3.5-flash-lite` fallback). |
| `MEMORY_MODEL` / `MEMORY_GROQ_MODEL` | Optional | Server | Models used by `/api/memory` to update student memory notes (Groq `openai/gpt-oss-20b` first, Gemini lite fallback). |
| `THINK_HARD` | Optional | Server | Gemini thinking level for hard problems (default `medium`; set to `'low'` to turn off hard-problem thinking boost). |
| `FIRST_TOKEN_MS` | Optional | Server | Milliseconds before giving up waiting on first token for speed fallback (default `5500`). |
| `FIRST_TOKEN_PRIMARY_MS` | Optional | Server | Milliseconds for primary-model first-token timeout (default adapts: `4000` short plain, `9000` normal, `13000` big job). |
| `IDLE_MS` | Optional | Server | Idle-stream timeout in ms between chunks (default `15000`). |
| `FAST_LANE` | Optional | Server | Routing v1 only (see `ROUTING_V2`); set `'false'` to disable the old Groq fast lane. |
| `ROUTING_V2` | Optional | Server | Difficulty-tiered routing (default on): routine questions use Flash-Lite/small-model pools, hard text uses Groq/Cloudflare/OpenRouter strong models, Gemini Flash is reserved for the hardest questions, PDFs and Verify. Set `'off'` to return to the previous Gemini-first chain. |
| `CLOUDFLARE_ACCOUNT_ID` / `CLOUDFLARE_API_TOKEN` | Optional (fallback) | Server | Cloudflare Workers AI free pool (10,000 Neurons/day). Inert until both are set; create the token with the Workers AI template. |
| `QUEUE_MAX_WAIT_MS` | Optional | Server | Longest honest queue wait when every provider pool is throttled (default `20000`). |
| `PROVIDER_BUDGET_DB` | Optional | Server | Set `'on'` only after applying `supabase/migrations/20270102090000_provider_budget.sql`; mirrors provider attempts to Supabase for a shared budget view. |
| `SEARCH_ALWAYS` | Optional (`'true'`) | Server | Set `'true'` to run Tavily web search on every non-casual eligible question (uses more search quota). |

### Build, PWA and security notes

- **Vercel Speed Insights & Web Analytics:** `src/main.jsx` mounts `<SpeedInsights />` from `@vercel/speed-insights/react` and `<Analytics />` from `@vercel/analytics/react`. On this Vercel project Speed Insights is enabled (now that the component is mounted, metrics can flow), while Web Analytics (`webAnalytics`) is switched **off** in the Vercel dashboard — `<Analytics />` sends nothing while that setting stays off.
- **Security headers:** `vercel.json` sends `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: DENY`, `Permissions-Policy` (camera and microphone allowed for `self` for photo/voice input), HSTS, and a `Content-Security-Policy` covering self, Supabase (`https://*.supabase.co` and `wss://*.supabase.co`), Gemini and Tavily endpoints (`https://generativelanguage.googleapis.com`, `https://api.tavily.com`), Vercel analytics/speed insights (`/_vercel/...` on `self`, `https://va.vercel-scripts.com`, `https://vitals.vercel-insights.com` / `*.vercel-insights.com`), Sentry ingest (`https://*.ingest.sentry.io`, `https://*.ingest.us.sentry.io` — only used if you set `VITE_SENTRY_DSN`), Google Fonts (`fonts.googleapis.com` in `style-src`, `fonts.gstatic.com` in `font-src`), inline styles (`style-src 'unsafe-inline'` for React inline styles and KaTeX), and `data:`/`blob:` for images (`img-src`) and `data:` fetches (`connect-src` — used when reading picked files). Scripts are restricted to `'self'` (plus `https://va.vercel-scripts.com` for Vercel dev metrics) with **no `'unsafe-eval'` or `'unsafe-inline'` for scripts**. If you add a new browser-side external host later, add it to the matching CSP directive in `vercel.json`.
- **Database reference:** `docs/DATABASE.md` documents tables, columns, RLS, Storage buckets/policies and RPC contracts reconstructed from code — clearly marked **reconstructed / unverified**, plus reference SQL in `supabase/migrations/`. Human review against live Supabase required before applying.
- **Plans and limits:** Free accounts receive 10 generation requests per hour in the free modes (Assignment, Study Pack, Graph, Writer and Past Qs); the other modes are RADIUS Plus only. A one-time, trust-based X follow bonus raises the free hourly limit by 5 (to 15 per hour) for the Nigeria (Africa/Lagos) calendar day it is claimed, once per account. RADIUS Plus receives 40 requests per hour and its plan entitlements. The hourly window is a fixed one-hour window anchored at the first counted request (`radius_check_plan_hourly`), not a clock hour or calendar day; continuation rounds are not charged separately, and a charged request that produces no answer (or is rejected for oversized files) is refunded. Checkout is through server-verified Paystack; there is no unlock-code or request-code pathway. Apply the reviewed migrations in `supabase/migrations/` before deploying.

## Database Schema

RADIUS uses Supabase Postgres tables (`conversations`, `messages`, `profiles`, `user_memory`, `push_subscriptions`, `projects`, `project_files`, `study_library`, `saved_files`, `request_logs`, `rate_limits`), Row Level Security, and Storage buckets (`assignment-images` private with signed URLs; `avatars` public). See `docs/DATABASE.md` for the full reconstructed schema, RLS policies and RPC functions (marked as reconstructed — verify against your live Supabase project before applying).

## Developed By

RADIUS was developed by **Martins Chimezie Obasi**.
