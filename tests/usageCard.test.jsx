// @vitest-environment jsdom
import { test, expect, vi, beforeEach, afterEach } from 'vitest'
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { getPalette } from '../src/theme.js'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

// Mock supabase client before importing src/settings.jsx (which imports ./memory.jsx too).
const fromMock = vi.fn()
vi.mock('../src/supabaseClient', () => ({
  supabase: {
    from: (...args) => fromMock(...args),
    auth: { signOut: vi.fn() },
  },
}))

const { UsageCard } = await import('../src/settings.jsx')

let container = null
let root = null
let builders = null
let resultsQueue = null

function makeBuilder(result) {
  const b = {
    calls: [],
    select: (...a) => { b.calls.push(['select', ...a]); return b },
    eq: (...a) => { b.calls.push(['eq', ...a]); return b },
    gte: (...a) => { b.calls.push(['gte', ...a]); return b },
    order: (...a) => { b.calls.push(['order', ...a]); return b },
    limit: (...a) => { b.calls.push(['limit', ...a]); return b },
    then: (res, rej) => Promise.resolve(result).then(res, rej),
  }
  builders.push(b)
  return b
}

beforeEach(() => {
  builders = []
  resultsQueue = []
  fromMock.mockReset()
  fromMock.mockImplementation((table) => {
    expect(table).toBe('request_logs')
    const next = resultsQueue.length > 1 ? resultsQueue.shift() : resultsQueue[0]
    return makeBuilder(next)
  })
  container = document.createElement('div')
  document.body.appendChild(container)
})

afterEach(() => {
  if (root) { act(() => { root.unmount() }); root = null }
  if (container) { container.remove(); container = null }
})

async function renderCard(session = { user: { id: 'user-123' } }) {
  root = createRoot(container)
  await act(async () => {
    root.render(<UsageCard c={getPalette('dark', 'green')} session={session} />)
    await new Promise((r) => setTimeout(r, 20))
  })
}

function getTrigger() {
  return container.querySelector('[role="button"][aria-label="Open usage analytics"]')
}

function getDialog() {
  return container.querySelector('[role="dialog"][aria-label="Usage analytics"]')
}

async function openUsage() {
  const trigger = getTrigger()
  trigger.focus()
  await act(async () => {
    trigger.click()
    await new Promise((r) => setTimeout(r, 40))
  })
}

test('UsageCard is collapsed by default just like Memory: no stats, buttons or requests until tapped', async () => {
  resultsQueue = [{ data: [{ status: 'ok', tool: 'chat', provider: 'gemini:x' }], error: null }]
  await renderCard()

  expect(fromMock).not.toHaveBeenCalled()
  const trigger = getTrigger()
  expect(trigger).toBeTruthy()
  expect(trigger.getAttribute('tabindex')).toBe('0')
  expect(trigger.getAttribute('aria-haspopup')).toBe('dialog')
  expect(trigger.textContent).toContain('USAGE ANALYTICS')
  expect(trigger.textContent).toContain('See more details')
  expect(trigger.textContent).not.toContain('Total requests')
  expect(container.querySelectorAll('button').length).toBe(0)
  expect(getDialog()).toBeNull()

  // Clicking the compact card opens a dialog SIBLING to (never nested inside) the trigger.
  await openUsage()
  const dialog = getDialog()
  expect(dialog).toBeTruthy()
  expect(dialog.getAttribute('aria-modal')).toBe('true')
  expect(trigger.contains(dialog)).toBe(false)
  expect(dialog.textContent).toContain('Total requests')
  expect(fromMock).toHaveBeenCalledTimes(1)

  // Close (X) button hides details from the main Settings screen again.
  const closeBtn = dialog.querySelector('button[aria-label="Close usage analytics"]')
  await act(async () => { closeBtn.click(); await new Promise((r) => setTimeout(r, 20)) })
  expect(getDialog()).toBeNull()
  expect(container.textContent).not.toContain('Total requests')
  expect(container.textContent).not.toContain('7 days')

  // Keyboard (Enter) reopens it, and Escape closes it.
  const trigger2 = getTrigger()
  await act(async () => {
    trigger2.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await new Promise((r) => setTimeout(r, 40))
  })
  expect(getDialog()).toBeTruthy()
  await act(async () => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await new Promise((r) => setTimeout(r, 20))
  })
  expect(getDialog()).toBeNull()
})

test('UsageCard details inside dialog show status counts, per-tool usage and NEVER blame null-provider failures on a provider', async () => {
  const rows = [
    { status: 'ok', provider: 'gemini:gemini-3.8-flash', tool: 'chat', latency_ms: 1800, created_at: new Date().toISOString() },
    { status: 'ok', provider: 'gemini:gemini-3.8-flash', tool: 'notes', latency_ms: 2200, created_at: new Date().toISOString() },
    { status: 'failed', provider: null, tool: 'chat', latency_ms: 100, created_at: new Date().toISOString() },
    { status: 'rate_limited', provider: null, tool: 'chat', latency_ms: 40, created_at: new Date().toISOString() },
    { status: 'locked', provider: null, tool: 'chat', latency_ms: 30, created_at: new Date().toISOString() },
  ]
  resultsQueue = [{ data: rows, error: null }]
  await renderCard()
  expect(container.textContent).not.toContain('Total requests')
  await openUsage()

  const dialog = getDialog()
  expect(dialog).toBeTruthy()

  // Scoped to this user's own user_id, selected from request_logs with limit.
  const firstCalls = builders[0].calls
  expect(firstCalls.some((c) => c[0] === 'eq' && c[1] === 'user_id' && c[2] === 'user-123')).toBe(true)
  expect(firstCalls.some((c) => c[0] === 'limit' && c[1] === 500)).toBe(true)

  const text = dialog.textContent
  expect(text).toContain('Total requests')
  expect(text).toContain('No provider recorded:')
  expect(text).toContain('never counted against any AI model')
  // Correct pluralization (no 'replyies').
  expect(text).toContain('(over 2 timed OK replies)')
  expect(text).not.toContain('replyies')
  // Gemini had 2 out of 2 provider-recorded -> never saddled with the 3 null-provider failures.
  const gemLine = Array.from(dialog.querySelectorAll('p')).find((p) => p.textContent.startsWith('Gemini:'))
  expect(gemLine).toBeTruthy()
  expect(gemLine.textContent).toContain('2')
  expect(gemLine.textContent).not.toContain('5')
  expect(gemLine.textContent).toContain('100% fully OK')
  // Locked + rate limited + failed each = 1 in the outcomes grid.
  const cards = Array.from(dialog.querySelectorAll('div')).filter((d) => d.children.length === 2 && d.children[0].tagName === 'P')
  const byLabel = Object.fromEntries(cards.map((d) => [d.children[1].textContent, d.children[0].textContent]))
  expect(byLabel.OK).toBe('2')
  expect(byLabel.Failed).toBe('1')
  expect(byLabel['Rate limited']).toBe('1')
  expect(byLabel.Locked).toBe('1')
  // Study Pack label for tool 'notes'.
  expect(text).toContain('Study Pack')
})

test('UsageCard handles missing request_logs table/RLS errors inside the dialog with a friendly setup message, not raw SQL errors', async () => {
  resultsQueue = [{ data: null, error: { code: '42P01', message: 'relation "public.request_logs" does not exist' } }]
  await renderCard()
  // Main Settings stays compact even when usage logging is not set up.
  expect(container.textContent).not.toContain('Usage logging is not set up')

  await openUsage()
  expect(getDialog().textContent).toContain('Usage logging is not set up on this server yet')
  expect(container.textContent).not.toContain('relation "public.request_logs"')
  expect(getDialog().textContent).toContain('Your chats and study tools still work normally')
})

test('UsageCard generic error shows Retry and 7/30 day switch re-queries with updated window', async () => {
  resultsQueue = [
    { data: null, error: { code: 'PGRST301', message: 'Network fetch failed suddenly' } },
    { data: [], error: null },
    { data: [], error: null },
  ]
  await renderCard()
  await openUsage()
  const alert = getDialog().querySelector('[role="alert"]')
  expect(alert).toBeTruthy()
  expect(alert.textContent).toContain('Could not load your usage stats')

  const retryBtn = Array.from(getDialog().querySelectorAll('button')).find((b) => b.textContent.trim() === 'Retry')
  await act(async () => { retryBtn.click(); await new Promise((r) => setTimeout(r, 30)) })
  expect(getDialog().textContent).toContain('No requests were recorded in the last 30 days')
  const defaultGte = builders[1].calls.find((c) => c[0] === 'gte')
  expect(defaultGte[1]).toBe('created_at')

  const btn7 = Array.from(getDialog().querySelectorAll('button')).find((b) => b.textContent.trim() === '7 days')
  await act(async () => { btn7.click(); await new Promise((r) => setTimeout(r, 30)) })
  expect(btn7.getAttribute('aria-pressed')).toBe('true')
  expect(getDialog().textContent).toContain('No requests were recorded in the last 7 days')
  const gte7Iso = builders[2].calls.find((c) => c[0] === 'gte')[2]
  const diffDays = (Date.now() - Date.parse(gte7Iso)) / (24 * 60 * 60 * 1000)
  expect(diffDays).toBeGreaterThan(6.9)
  expect(diffDays).toBeLessThan(7.1)
})
