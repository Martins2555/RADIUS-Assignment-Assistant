import { test } from 'vitest'
import assert from 'node:assert/strict'
import {
  USAGE_SELECT_COLUMNS, USAGE_LIMIT, buildUsageQuery, providerFamily, providerLabel,
  summarizeUsage, windowStartIso, formatDurationMs, STATUS_LABELS,
} from '../src/usageStats.js'

test('buildUsageQuery chains user_id filter, window and limit on the given builder (user JWT)', () => {
  const calls = []
  const chain = {
    select(cols) { calls.push(['select', cols]); return chain },
    eq(col, val) { calls.push(['eq', col, val]); return chain },
    gte(col, val) { calls.push(['gte', col, val]); return chain },
    order(col, opts) { calls.push(['order', col, opts]); return chain },
    limit(n) { calls.push(['limit', n]); return chain },
  }
  const now = Date.parse('2026-05-31T00:00:00.000Z')
  const out = buildUsageQuery(chain, { userId: 'user-123', days: 30, limit: 500, now })
  assert.equal(out, chain)
  assert.deepEqual(calls[0], ['select', USAGE_SELECT_COLUMNS])
  assert.deepEqual(calls[1], ['eq', 'user_id', 'user-123'])
  assert.deepEqual(calls[2], ['gte', 'created_at', new Date(now - 30 * 86400000).toISOString()])
  assert.deepEqual(calls[3], ['order', 'created_at', { ascending: false }])
  assert.deepEqual(calls[4], ['limit', 500])
  assert.equal(windowStartIso(7, now), new Date(now - 7 * 86400000).toISOString())
  assert.throws(() => buildUsageQuery(chain, { userId: '' }), /userId/)
})

test('providerFamily groups labels by family and returns null for missing providers', () => {
  assert.equal(providerFamily('gemini:gemini-3.8-flash:last-resort'), 'gemini')
  assert.equal(providerFamily('groq:openai/gpt-oss-120b'), 'groq')
  assert.equal(providerFamily('mistral-vision:mistral-small-latest'), 'mistral')
  assert.equal(providerFamily('instant'), 'instant')
  assert.equal(providerFamily(null), null)
  assert.equal(providerFamily(''), null)
  assert.equal(providerFamily('   '), null)
  assert.equal(providerLabel('gemini'), 'Gemini')
  assert.equal(STATUS_LABELS.failed, 'Failed')
})

test('summarizeUsage totals, status rates, per-tool fallback, provider rules and latency', () => {
  const rows = [
    { status: 'ok', provider: 'gemini:gemini-3.8-flash', tool: 'notes', latency_ms: 2000 }, // 1
    { status: 'ok', provider: 'gemini:gemini-3.8-flash', tool: 'notes', latency_ms: 3000 }, // 2
    { status: 'partial', provider: 'gemini:gemini-3.8-flash', tool: 'notes', action_kind: 'summary', latency_ms: 4000 }, // 3
    { status: 'ok', provider: 'groq:openai/gpt-oss-120b', tool: 'chat', latency_ms: 1000 }, // 4
    { status: 'failed', provider: null, tool: 'chat', error_status: 503, latency_ms: null }, // 5
    { status: 'failed', provider: null, tool: 'chat', error_status: 500 }, // 6 (no latency_ms)
    { status: 'rate_limited', provider: null, tool: 'chat', error_status: 429, latency_ms: 50 }, // 7
    { status: 'locked', provider: null, tool: null, action_kind: null, error_status: 402 }, // 8 -> 'other' tool bucket
    { status: 'weird_status', provider: 'mistral:mistral-small', tool: null, action_kind: 'hint', latency_ms: 800 }, // 9 -> fallback 'hint'
  ]
  const s = summarizeUsage(rows, { toolLabels: { notes: 'Study Pack', chat: 'Assignment' } })
  assert.equal(s.total, 9)
  assert.deepEqual(s.statusCounts, { ok: 3, partial: 1, failed: 2, rate_limited: 1, locked: 1, other: 1 })
  assert.equal(Object.values(s.statusCounts).reduce((a, b) => a + b, 0), 9)
  assert.equal(s.successPercent, 33.3)
  assert.equal(s.failurePercent, 22.2)

  const byKey = Object.fromEntries(s.tools.map((t) => [t.key, t]))
  assert.deepEqual(s.tools.map((t) => t.key), ['chat', 'notes', 'hint', 'other'])
  assert.equal(byKey.notes.count, 3)
  assert.equal(byKey.notes.label, 'Study Pack')
  assert.deepEqual(byKey.notes.actionKinds, [{ kind: 'summary', count: 1 }])
  assert.equal(byKey.chat.count, 4)
  assert.equal(byKey.hint.count, 1) // fallback to action_kind when tool is null
  assert.equal(byKey.other.count, 1)

  // Providers ONLY include non-null provider families. Null-provider rows are NOT blamed on any provider.
  assert.equal(s.providers.attributedTotal, 5) // 3 gemini + 1 groq + 1 mistral
  const provKeys = s.providers.rows.map((r) => r.key).sort()
  assert.deepEqual(provKeys, ['gemini', 'groq', 'mistral'])
  const gem = s.providers.rows.find((p) => p.key === 'gemini')
  assert.equal(gem.count, 3)
  assert.equal(gem.okCount, 2)
  assert.equal(gem.nonOkCount, 1)
  assert.equal(gem.okPercent, 66.7)
  assert.equal(gem.sharePercent, 60) // 3 out of 5 attributedTotal
  assert.equal(s.providers.unattributedTotal, 4)
  assert.equal(s.providers.nonOkUnattributed, 4) // all 4 provider-null rows had non-ok status

  // Latency: numeric latency_ms values are 2000,3000,4000,1000,50,800 -> sorted [50,800,1000,2000,3000,4000] -> median 1500
  assert.equal(s.latency.all.count, 6)
  assert.equal(s.latency.all.median, 1500)
  assert.equal(s.latency.ok.count, 3) // 2000, 3000, 1000
  assert.equal(s.latency.ok.median, 2000)

  assert.equal(summarizeUsage([]).total, 0)
  assert.equal(summarizeUsage([]).latency.all, null)
  assert.equal(summarizeUsage([]).successPercent, 0)
  assert.equal(formatDurationMs(1200), '1.2 s')
  assert.equal(formatDurationMs(50), '50 ms')
  assert.equal(formatDurationMs(null), '—')
  assert.ok(USAGE_LIMIT > 0)
})
