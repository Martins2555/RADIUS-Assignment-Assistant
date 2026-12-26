// Pure aggregation + query builder for the Settings -> Usage analytics card.
// Network-free module: `buildUsageQuery` only chains methods on a query object
// given to it (Supabase's user-JWT query builder in the app, a stub in tests).
// No service-role key is ever used here — the caller uses src/supabaseClient.js.

export const USAGE_SELECT_COLUMNS = 'created_at, tool, mode, status, error_status, provider, latency_ms, first_token_ms, action_kind'
export const USAGE_LIMIT = 500
export const DEFAULT_USAGE_DAYS = 30
export const USAGE_DAY_OPTIONS = [7, 30]

export const STATUS_LABELS = {
  ok: 'OK',
  partial: 'Partial reply',
  failed: 'Failed',
  rate_limited: 'Rate limited (hourly limit)',
  daily_limit: 'Free daily limit reached',
  rate_limited: 'Hourly request limit reached',
  other: 'Other / unlabelled status',
}

export const PROVIDER_LABELS = {
  gemini: 'Gemini',
  groq: 'Groq',
  mistral: 'Mistral',
  cerebras: 'Cerebras',
  openrouter: 'OpenRouter',
  instant: 'Instant reply (no model)',
}

export function clampDays(days) {
  const n = Number(days)
  return Number.isFinite(n) && n > 0 ? Math.min(365, Math.floor(n)) : DEFAULT_USAGE_DAYS
}

export function clampLimit(limit) {
  const n = Number(limit)
  return Number.isFinite(n) && n > 0 ? Math.min(1000, Math.max(1, Math.floor(n))) : USAGE_LIMIT
}

export function windowStartIso(days = DEFAULT_USAGE_DAYS, now = Date.now()) {
  return new Date(now - clampDays(days) * 24 * 60 * 60 * 1000).toISOString()
}

// Chains filters on `query` (user-JWT supabase.from('request_logs').select(...)):
// scoped to the user's own user_id, a recent created_at window, newest first, capped.
export function buildUsageQuery(query, { userId, days = DEFAULT_USAGE_DAYS, limit = USAGE_LIMIT, now = Date.now() } = {}) {
  if (!query || typeof query.select !== 'function') throw new Error('A Supabase query builder is required')
  if (!userId) throw new Error('userId is required')
  return query
    .select(USAGE_SELECT_COLUMNS)
    .eq('user_id', userId)
    .gte('created_at', windowStartIso(days, now))
    .order('created_at', { ascending: false })
    .limit(clampLimit(limit))
}

// `provider` in api/generate.js is an attempt label like `gemini:gemini-3.8-flash`,
// `groq:openai/gpt-oss-120b`, `mistral-vision:...` or `instant`. Group by family.
export function providerFamily(provider) {
  if (provider === null || provider === undefined) return null
  const s = String(provider).trim()
  if (!s) return null
  const beforeColon = s.includes(':') ? s.slice(0, s.indexOf(':')) : s
  const family = beforeColon.replace(/-vision$/i, '').toLowerCase().trim()
  return family || null
}

export function providerLabel(family) {
  if (!family) return 'Unlabelled'
  if (PROVIDER_LABELS[family]) return PROVIDER_LABELS[family]
  return family.charAt(0).toUpperCase() + family.slice(1)
}

function nonNegNumber(value) {
  if (value === null || value === undefined || value === '') return null
  const n = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(n) || n < 0) return null
  return n
}

function summarizeNumbers(list) {
  if (!list.length) return null
  const sorted = [...list].sort((a, b) => a - b)
  const sum = sorted.reduce((a, b) => a + b, 0)
  const mid = Math.floor(sorted.length / 2)
  const median = sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
  return {
    count: sorted.length,
    avg: Math.round(sum / sorted.length),
    median: Math.round(median),
    min: sorted[0],
    max: sorted[sorted.length - 1],
  }
}

function pct(part, total) {
  if (!total) return 0
  return Math.round((part / total) * 1000) / 10
}

/**
 * Pure summary of `request_logs` rows:
 *  - Status buckets sum exactly to `total` (`ok`, `partial`, `failed`,
 *    `rate_limited`, `locked`, plus `other` for null/unrecognised status values).
 *  - Per-tool usage groups by `tool` when present, falling back to `action_kind`
 *    when `tool` is null/empty, and to `'other'` if both are missing. Also breaks
 *    down `action_kind` counts (`actionKinds` overall and per tool).
 *  - Provider breakdown ONLY includes rows with a non-null/non-empty `provider`
 *    (grouped into families like gemini, groq...). Rows where `provider` is null
 *    (all early failures, rate limits, lockouts!) are counted separately in
 *    `providers.unattributedTotal` / `nonOkUnattributed` and NEVER blamed on a provider.
 *    Each provider row has `okPercent` = okCount/count (over rows naming it) and
 *    `sharePercent` = count/attributedTotal (share among provider-recorded rows).
 *  - Latency summaries (`latency.all` and `latency.ok`) are computed only over
 *    rows with a real numeric `latency_ms >= 0` (`null` when there are none — never 0-faked).
 */
export function summarizeUsage(rows, { toolLabels = {} } = {}) {
  const list = Array.isArray(rows) ? rows.filter((r) => r && typeof r === 'object') : []
  const total = list.length

  const statusCounts = { ok: 0, partial: 0, failed: 0, rate_limited: 0, locked: 0, other: 0 }
  for (const r of list) {
    const s = typeof r.status === 'string' ? r.status.trim() : ''
    if (Object.prototype.hasOwnProperty.call(statusCounts, s) && s !== 'other') statusCounts[s]++
    else statusCounts.other++
  }

  const toolMap = new Map()
  const actionMap = new Map()
  for (const r of list) {
    const toolRaw = typeof r.tool === 'string' ? r.tool.trim() : ''
    const actRaw = typeof r.action_kind === 'string' ? r.action_kind.trim() : ''
    const key = toolRaw || actRaw || 'other'
    if (!toolMap.has(key)) {
      toolMap.set(key, { key, label: toolLabels[key] || (key === 'other' ? 'Other / unlabelled' : key), count: 0, okCount: 0, actionKindMap: new Map() })
    }
    const bucket = toolMap.get(key)
    bucket.count++
    if (r.status === 'ok') bucket.okCount++
    if (actRaw) {
      bucket.actionKindMap.set(actRaw, (bucket.actionKindMap.get(actRaw) || 0) + 1)
      actionMap.set(actRaw, (actionMap.get(actRaw) || 0) + 1)
    }
  }

  const tools = Array.from(toolMap.values())
    .map((b) => ({
      key: b.key,
      label: b.label,
      count: b.count,
      okCount: b.okCount,
      sharePercent: pct(b.count, total),
      actionKinds: Array.from(b.actionKindMap.entries())
        .map(([kind, count]) => ({ kind, count }))
        .sort((a, b) => b.count - a.count || a.kind.localeCompare(b.kind)),
    }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))

  const actionKinds = Array.from(actionMap.entries())
    .map(([kind, count]) => ({ kind, count }))
    .sort((a, b) => b.count - a.count || a.kind.localeCompare(b.kind))

  const providerMap = new Map()
  let attributedTotal = 0
  let nonOkUnattributed = 0
  for (const r of list) {
    const family = providerFamily(r.provider)
    if (!family) {
      if (r.status !== 'ok') nonOkUnattributed++
      continue
    }
    attributedTotal++
    if (!providerMap.has(family)) providerMap.set(family, { key: family, label: providerLabel(family), count: 0, okCount: 0, partialCount: 0, nonOkCount: 0 })
    const p = providerMap.get(family)
    p.count++
    if (r.status === 'ok') p.okCount++
    if (r.status === 'partial') p.partialCount++
    if (r.status !== 'ok') p.nonOkCount++
  }

  const providerRows = Array.from(providerMap.values())
    .map((p) => ({
      ...p,
      sharePercent: pct(p.count, attributedTotal),
      okPercent: pct(p.okCount, p.count),
      nonOkPercent: pct(p.nonOkCount, p.count),
    }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))

  const allLat = []
  const okLat = []
  for (const r of list) {
    const ms = nonNegNumber(r.latency_ms)
    if (ms !== null) {
      allLat.push(ms)
      if (r.status === 'ok') okLat.push(ms)
    }
  }

  const successPercent = pct(statusCounts.ok, total)
  const failurePercent = pct(statusCounts.failed, total)

  return {
    total,
    statusCounts,
    successPercent,
    failurePercent,
    tools,
    actionKinds,
    providers: {
      attributedTotal,
      unattributedTotal: total - attributedTotal,
      nonOkUnattributed,
      rows: providerRows,
    },
    latency: {
      all: summarizeNumbers(allLat),
      ok: summarizeNumbers(okLat),
    },
  }
}

export function formatDurationMs(ms) {
  const n = nonNegNumber(ms)
  if (n === null) return '—'
  if (n < 1000) return `${Math.round(n)} ms`
  return `${((Math.round(n / 100)) / 10).toFixed(1)} s`
}
