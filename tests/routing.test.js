import { test, expect } from 'vitest'
import { classifyTier, orderAttemptsByTier, slotForProvider, slotForGeminiModel, routingV2Enabled } from '../api/_routing.js'
import { parseRetryAfterMs, recordAttempt, isCooling, queueWaitMs, dayFraction, _resetBudgetForTests } from '../api/_providerBudget.js'

test('routing v2 is on unless explicitly disabled', () => {
  expect(routingV2Enabled({})).toBe(true)
  expect(routingV2Enabled({ ROUTING_V2: 'off' })).toBe(false)
})

test('routine chat is tier 1 and never needs the scarce Flash pool first', () => {
  expect(classifyTier({ mode: 'non-calculative', tool: 'chat', text: 'What is osmosis?' })).toBe(1)
  expect(classifyTier({ lightMsg: true, text: 'thanks' })).toBe(1)
})

test('hard calculative and PDFs are reserve tier', () => {
  expect(classifyTier({ academic: true, strongAcademic: true, mode: 'calculative' })).toBe(3)
  expect(classifyTier({ hasFiles: true, hasPdf: true })).toBe(3)
  expect(classifyTier({ tool: 'verify' })).toBe(3)
})

test('ordinary academic and numeric calculative work is tier 2', () => {
  expect(classifyTier({ academic: true, mode: 'calculative' })).toBe(2)
  expect(classifyTier({ mode: 'calculative', text: 'A 5 kg mass moves at 3 m/s, find momentum' })).toBe(2)
})

test('tier 1 order puts lite/small pools before Gemini Flash', () => {
  const attempts = [
    { label: 'gemini:gemini-3.8-flash', slot: 'gemini-flash' },
    { label: 'groq:openai/gpt-oss-120b', slot: 'groq-strong' },
    { label: 'gemini:gemini-3.5-flash-lite', slot: 'gemini-lite' },
    { label: 'groq:openai/gpt-oss-20b', slot: 'groq-small' },
  ]
  const ordered = orderAttemptsByTier(attempts, 1).map((a) => a.slot)
  expect(ordered[0]).toBe('gemini-lite')
  expect(ordered.indexOf('groq-small')).toBeLessThan(ordered.indexOf('gemini-flash'))
  expect(ordered[ordered.length - 1]).toBe('gemini-flash')
})

test('tier 3 order reserves Gemini Flash first', () => {
  const attempts = [
    { label: 'groq:openai/gpt-oss-120b', slot: 'groq-strong' },
    { label: 'gemini:gemini-3.8-flash', slot: 'gemini-flash' },
  ]
  expect(orderAttemptsByTier(attempts, 3)[0].slot).toBe('gemini-flash')
})

test('slots are derived from provider and model names', () => {
  expect(slotForProvider({ name: 'groq', model: 'openai/gpt-oss-120b' })).toBe('groq-strong')
  expect(slotForProvider({ name: 'groq', model: 'openai/gpt-oss-20b' })).toBe('groq-small')
  expect(slotForProvider({ name: 'cloudflare', model: '@cf/zai-org/glm-4.7-flash' })).toBe('cloudflare-small')
  expect(slotForGeminiModel('gemini-3.5-flash-lite')).toBe('gemini-lite')
  expect(slotForGeminiModel('gemini-3.8-flash')).toBe('gemini-flash')
})

test('Retry-After parsing handles seconds, dates and Groq durations', () => {
  const h = (v) => ({ get: (k) => (k === 'retry-after' ? v : null) })
  expect(parseRetryAfterMs(h('12'))).toBe(12000)
  expect(parseRetryAfterMs(h('7.66s'))).toBe(7660)
  expect(parseRetryAfterMs(h('1m30s'))).toBe(90000)
  expect(parseRetryAfterMs(h('9999'))).toBe(120000) // capped
  expect(parseRetryAfterMs(h(null))).toBe(0)
  expect(parseRetryAfterMs(null)).toBe(0)
})

test('a 429 with Retry-After cools the pool and queue wait reflects it', () => {
  _resetBudgetForTests()
  const now = Date.now()
  recordAttempt('groq:openai/gpt-oss-120b', { status: 429, retryAfterMs: 15000, now })
  expect(isCooling('groq:openai/gpt-oss-120b', now + 1000)).toBe(true)
  expect(queueWaitMs('groq:openai/gpt-oss-120b', now + 1000)).toBe(14000)
  expect(isCooling('groq:openai/gpt-oss-120b', now + 16000)).toBe(false)
})

test('daily fraction tracks the known free cap', () => {
  _resetBudgetForTests()
  const now = Date.now()
  for (let i = 0; i < 10; i++) recordAttempt('gemini:gemini-3.8-flash', { status: 200, now })
  expect(dayFraction('gemini:gemini-3.8-flash', {}, now)).toBe(0.5)
  expect(dayFraction('mistral:mistral-small-latest', {}, now)).toBe(0)
})

import { isFallbackServed } from '../api/_routing.js'

test('fallback flagging: only later attempts count', () => {
  const attempts = [{ label: 'gemini:gemini-3.5-flash-lite' }, { label: 'groq:openai/gpt-oss-20b' }]
  expect(isFallbackServed(attempts, 'gemini:gemini-3.5-flash-lite')).toBe(false)
  expect(isFallbackServed(attempts, 'groq:openai/gpt-oss-20b')).toBe(true)
  expect(isFallbackServed([{ label: 'instant' }], 'instant')).toBe(false)
  expect(isFallbackServed(attempts, '')).toBe(false)
})
