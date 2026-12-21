// @vitest-environment jsdom
import { test, expect, vi, beforeEach, afterEach } from 'vitest'
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

const ilikeCalls = []
const messageSearchResult = {
  data: [
    { conversation_id: 'c1', content: 'How do you compute torque using the moment of a force about point O? Show steps.', created_at: '2026-12-21T10:00:00Z' },
  ],
  error: null,
}

vi.mock('../src/supabaseClient', () => {
  const b = {
    select: () => b,
    ilike: (col, pattern) => { ilikeCalls.push({ col, pattern }); return b },
    order: () => b,
    limit: () => Promise.resolve(messageSearchResult),
  }
  return { supabase: { from: (t) => (t === 'messages' ? b : b) } }
})

vi.mock('../src/visuals.jsx', () => ({
  Logo: () => <span>LOGO</span>,
}))

const { Sidebar } = await import('../src/sidebar.jsx')
const { getPalette } = await import('../src/theme.js')
void getPalette

let container = null
let root = null
const convs = [
  { id: 'c2', title: 'Thermodynamics notes', is_pinned: true },
  { id: 'c1', title: 'Static friction problems', is_pinned: false },
]
let selectedConv = null

beforeEach(() => {
  ilikeCalls.length = 0
  selectedConv = null
  container = document.createElement('div')
  document.body.appendChild(container)
})

afterEach(() => {
  if (root) { act(() => { root.unmount() }); root = null }
  if (container) { container.remove(); container = null }
})

async function renderSidebar(props = {}) {
  root = createRoot(container)
  act(() => {
    root.render(
      <Sidebar
        open
        onClose={() => {}}
        conversations={convs}
        activeConversationId="c1"
        onSelectConversation={(c) => { selectedConv = c }}
        onNewChat={() => {}}
        onOpenSettings={() => {}}
        onGoHome={() => {}}
        onOpenAbout={() => {}}
        onOpenLibrary={() => {}}
        onRenameConversation={() => {}}
        onDeleteConversation={() => {}}
        onTogglePin={() => {}}
        theme="dark"
        accentColor="green"
        session={{ user: { email: 'student@example.com' } }}
        {...props}
      />
    )
  })
}

test('ConversationRow has a visible keyboard-accessible menu button and Escape closes it', async () => {
  await renderSidebar()
  const btn = container.querySelector('button[aria-label="Chat menu for Static friction problems"]')
  expect(btn).not.toBeNull()
  expect(btn.getAttribute('aria-haspopup')).toBe('menu')
  expect(btn.getAttribute('aria-expanded')).toBe('false')

  // Simulate keyboard click on the button element (not long-press).
  act(() => { btn.click() })
  const menu = container.querySelector('[role="menu"]')
  expect(menu).not.toBeNull()
  expect(btn.getAttribute('aria-expanded')).toBe('true')
  const items = Array.from(menu.querySelectorAll('[role="menuitem"]')).map((el) => el.textContent.trim())
  expect(items.some((t) => t.includes('Pin') || t.includes('Unpin'))).toBe(true)
  expect(items.some((t) => t.includes('Rename'))).toBe(true)
  expect(items.some((t) => t.includes('Delete'))).toBe(true)

  // Menu must NOT trigger selecting the chat underneath when opened.
  expect(selectedConv).toBeNull()

  act(() => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
  })
  expect(container.querySelector('[role="menu"]')).toBeNull()
})

test('Sidebar content search uses ilikePattern and renders cleaned snippets from matching message text', async () => {
  await renderSidebar()
  const input = container.querySelector('input[aria-label="Search chats"]')
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set
  await act(async () => {
    setter.call(input, 'torque')
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await new Promise((r) => setTimeout(r, 450))
  })

  expect(ilikeCalls.length).toBeGreaterThan(0)
  expect(ilikeCalls[0].col).toBe('content')
  expect(ilikeCalls[0].pattern).toBe('%torque%')
  expect(container.textContent).toContain('torque using the moment')
  expect(container.textContent).toContain('Static friction problems')
})
