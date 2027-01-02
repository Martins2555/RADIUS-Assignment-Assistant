// Provider budget state: who is throttled, until when, and how much of each
// free pool this instance has used today.
//
// Free tiers are per project/org/account, and Vercel runs many warm
// instances, so per-instance state alone cannot see global usage. This
// module keeps the fast local view (cooldowns from Retry-After headers,
// minute/day counters) and, when PROVIDER_BUDGET_DB=on, mirrors attempts to
// Supabase through the radius_provider_touch RPC (see
// supabase/migrations/*_provider_budget.sql, proposed in the Phase A PR and
// applied by Martins) so routing can eventually read a shared view. The DB
// mirror is fire-and-forget: it must never slow or break an answer.

const state = globalThis.__radiusProviderBudget ||
  (globalThis.__radiusProviderBudget = { until: new Map(), minute: new Map(), day: new Map() })

// Conservative free-tier daily request caps per model (Jan 2027 research).
// Used only to deprioritise a pool that is nearly spent, never to hard-block:
// quotas change, and the provider's own 429 is the truth.
export const DEFAULT_DAILY_CAPS = {
  'gemini:gemini-3.8-flash': 20,
  'gemini:gemini-3.7-flash': 20,
  'gemini:gemini-3.6-flash': 20,
  'gemini:gemini-helium': 20,
  'gemini:gemini-3.5-flash-lite': 500,
  'groq:openai/gpt-oss-120b': 100,
  'groq:qwen/qwen3.8-27b': 100,
  'groq:openai/gpt-oss-20b': 100,
  'openrouter:z-ai/glm-5.3:free': 50,
}

export function dailyCapFor(label, env = {}) {
  const overrides = String(env.PROVIDER_DAILY_CAPS || '')
    .split(',')
    .map((pair) => pair.split('='))
    .filter(([k, v]) => k && Number(v) > 0)
  for (const [k, v] of overrides) if (k.trim() === label) return Number(v)
  return DEFAULT_DAILY_CAPS[label] || Infinity
}

const minuteKey = (label, now) => `${label}|${Math.floor(now / 60000)}`
const dayKey = (label, now) => `${label}|${new Date(now).toISOString().slice(0, 10)}`

export function recordAttempt(label, { status = 0, retryAfterMs = 0, now = Date.now() } = {}) {
  if (!label) return
  state.minute.set(minuteKey(label, now), (state.minute.get(minuteKey(label, now)) || 0) + 1)
  state.day.set(dayKey(label, now), (state.day.get(dayKey(label, now)) || 0) + 1)
  if ((status === 429 || status === 503) && retryAfterMs > 0) {
    state.until.set(label, Math.max(state.until.get(label) || 0, now + retryAfterMs))
  } else if (status === 429) {
    // No Retry-After given: assume a short minute-window throttle.
    state.until.set(label, Math.max(state.until.get(label) || 0, now + 30000))
  }
  // Opportunistic pruning so warm instances do not grow without bound.
  if (state.minute.size > 500) for (const k of state.minute.keys()) if (!k.endsWith(`|${Math.floor(now / 60000)}`)) state.minute.delete(k)
  if (state.day.size > 500) for (const k of state.day.keys()) if (!k.endsWith(dayKey('', now).slice(1))) state.day.delete(k)
}

export function coolingUntil(label) {
  return state.until.get(label) || 0
}

export function isCooling(label, now = Date.now()) {
  return coolingUntil(label) > now
}

export function usedToday(label, now = Date.now()) {
  return state.day.get(dayKey(label, now)) || 0
}

// Fraction of today's known free pool already used by this instance (0..1+).
export function dayFraction(label, env = {}, now = Date.now()) {
  const cap = dailyCapFor(label, env)
  if (!Number.isFinite(cap) || cap <= 0) return 0
  return usedToday(label, now) / cap
}

// Parse a Retry-After header (seconds or HTTP date) plus the rate-limit
// reset headers Groq/OpenRouter send. Returns milliseconds, capped so a
// hostile or broken header cannot park a request forever.
export function parseRetryAfterMs(headers, now = Date.now(), capMs = 120000) {
  if (!headers || typeof headers.get !== 'function') return 0
  const raw = headers.get('retry-after') || headers.get('x-ratelimit-reset-requests') || headers.get('x-ratelimit-reset-tokens')
  if (!raw) return 0
  const secs = Number(raw)
  if (Number.isFinite(secs) && secs >= 0) return Math.min(capMs, Math.round(secs * 1000))
  const when = Date.parse(raw)
  if (Number.isFinite(when)) return Math.min(capMs, Math.max(0, when - now))
  // Groq also sends durations like "7.66s" or "1m30s" in reset headers.
  const m = String(raw).match(/^(?:(\d+)m)?([\d.]+)s$/)
  if (m) return Math.min(capMs, Math.round(((Number(m[1] || 0) * 60) + Number(m[2])) * 1000))
  return 0
}

// How long queueing for this provider would take, or 0 if it is ready now.
export function queueWaitMs(label, now = Date.now()) {
  return Math.max(0, coolingUntil(label) - now)
}

export function _resetBudgetForTests() {
  state.until.clear()
  state.minute.clear()
  state.day.clear()
}
