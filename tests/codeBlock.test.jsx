// @vitest-environment jsdom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, test, vi } from 'vitest'
import { CodeBlock } from '../src/codeBlock.jsx'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
const mounted = []
const c = { text: '#111', subtext: '#555', accent: '#16a34a', accentText: '#fff', accentGrad: 'none', warn: '#b91c1c', border: '#ddd', bg: '#fff' }

function mount(lang, code) {
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  mounted.push({ root, host })
  act(() => root.render(<CodeBlock lang={lang} code={code} c={c} />))
  return host
}

afterEach(() => {
  mounted.splice(0).forEach(({ root, host }) => {
    act(() => root.unmount())
    host.remove()
  })
})

test('JavaScript code block runs in limited safe mode and keeps copy available', async () => {
  const host = mount('javascript', 'console.log("answer", 6 * 7);')
  const run = [...host.querySelectorAll('button')].find((button) => button.textContent.includes('Run JavaScript'))
  expect(run).toBeTruthy()
  expect([...host.querySelectorAll('button')].some((button) => button.getAttribute('aria-label') === 'Copy JavaScript code')).toBe(true)
  await act(async () => { run.click(); await new Promise((resolve) => setTimeout(resolve, 25)) })
  expect(host.textContent).toContain('answer 42')
  expect(host.textContent).toContain('not a full compiler')
})

test('non-JavaScript blocks are copy-only and do not offer code execution', () => {
  const host = mount('python', 'print("hello")')
  expect([...host.querySelectorAll('button')].some((button) => button.textContent.includes('Run JavaScript'))).toBe(false)
  expect([...host.querySelectorAll('button')].some((button) => button.getAttribute('aria-label') === 'Copy Python code')).toBe(true)
})

test('copy reports success when the browser copy command succeeds', async () => {
  const original = document.execCommand
  document.execCommand = vi.fn(() => true)
  try {
    const host = mount('python', 'print(3)')
    const copy = [...host.querySelectorAll('button')].find((button) => button.getAttribute('aria-label') === 'Copy Python code')
    await act(async () => { copy.click(); await Promise.resolve() })
    expect(host.textContent).toContain('Copied')
  } finally {
    if (original) document.execCommand = original
    else delete document.execCommand
  }
})
