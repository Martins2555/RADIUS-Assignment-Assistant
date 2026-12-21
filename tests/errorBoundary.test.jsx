// @vitest-environment jsdom
import { test, expect, vi, afterEach } from 'vitest'
import React from 'react'
import { createRoot } from 'react-dom/client'
import { act } from 'react-dom/test-utils'
import { ErrorBoundary } from '../src/ErrorBoundary.jsx'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

function Boom() {
  throw new Error('test render explosion')
}

let root = null
let container = null

afterEach(() => {
  if (root) {
    act(() => { root.unmount() })
    root = null
  }
  if (container) {
    container.remove()
    container = null
  }
  vi.restoreAllMocks()
})

test('renders children normally when nothing throws', () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  act(() => {
    root.render(<ErrorBoundary><p>All good</p></ErrorBoundary>)
  })
  expect(container.textContent).toContain('All good')
})

test('catches a child crash and offers a Reload button', () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const reload = vi.fn()
  const onError = vi.fn()

  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  act(() => {
    root.render(<ErrorBoundary onError={onError} onReload={reload}><Boom /></ErrorBoundary>)
  })

  expect(container.textContent).toMatch(/something went wrong/i)
  const btn = container.querySelector('button')
  expect(btn).not.toBeNull()
  expect(btn.textContent).toBe('Reload')
  act(() => { btn.click() })
  expect(reload).toHaveBeenCalledTimes(1)
  expect(onError).toHaveBeenCalledTimes(1)
})
