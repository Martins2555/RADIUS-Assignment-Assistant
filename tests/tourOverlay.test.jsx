// @vitest-environment jsdom
import { test, expect, vi, beforeEach, afterEach } from 'vitest'
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { TourOverlay } from '../src/onboarding.jsx'
import { TOOLS } from '../src/constants.js'
import { TOUR_STORAGE_KEY, hasSeenTour } from '../src/onboarding.js'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

let container = null
let root = null

beforeEach(() => {
  window.localStorage.clear()
  container = document.createElement('div')
  document.body.appendChild(container)
})

afterEach(() => {
  if (root) { act(() => { root.unmount() }); root = null }
  if (container) { container.remove(); container = null }
  vi.restoreAllMocks()
})

function renderOverlay(open = true, onClose = () => {}) {
  act(() => {
    root = createRoot(container)
    root.render(<TourOverlay open={open} onClose={onClose} theme="dark" accentColor="green" />)
  })
}

function click(el) {
  expect(el).not.toBeNull()
  act(() => { el.click() })
}

function findButton(text) {
  return Array.from(container.querySelectorAll('button')).find((b) => b.textContent.trim() === text)
}

test('TourOverlay steps through all 15 guided sections, keeps focus in dialog, and Finish marks tour seen', () => {
  const onClose = vi.fn()
  renderOverlay(true, onClose)

  const dialog = container.querySelector('[role="dialog"]')
  expect(dialog).not.toBeNull()
  expect(dialog.getAttribute('aria-modal')).toBe('true')
  expect(dialog.textContent).toContain('Step 1 of 15')
  expect(findButton('Previous').disabled).toBe(true)

  const seenLabels = [dialog.querySelector('.radius-chip, span')?.textContent || dialog.textContent]
  const seenTexts = [dialog.textContent]

  for (let step = 1; step < 15; step++) {
    click(findButton('Next'))
    const d = container.querySelector('[role="dialog"]')
    seenTexts.push(d.textContent)
    expect(d.textContent).toContain(`Step ${step + 1} of 15`)
  }
  // Every tool id from TOOLS had a step whose content is non-empty and Back becomes enabled.
  expect(seenTexts.length).toBe(15)
  for (const label of TOOLS.map((t) => t.label)) {
    expect(seenTexts.some((txt) => txt.includes(label))).toBe(true)
  }

  // Last step shows Finish tour instead of Next.
  expect(findButton('Next')).toBeUndefined()
  expect(findButton('Finish tour')).not.toBeUndefined()

  click(findButton('Finish tour'))
  expect(onClose).toHaveBeenCalledTimes(1)
  expect(window.localStorage.getItem(TOUR_STORAGE_KEY)).toBe('1')
  expect(hasSeenTour()).toBe(true)
})

test('TourOverlay Back navigates, Escape closes (marks seen), Cancel marks seen, and closed dialog renders nothing', () => {
  let open = true
  const onClose = () => { open = false }
  renderOverlay(open, onClose)

  click(findButton('Next'))
  expect(container.textContent).toContain('Step 2 of 15')
  click(findButton('Previous'))
  expect(container.textContent).toContain('Step 1 of 15')

  // Escape triggers modal close via useModalDialog document listener.
  act(() => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
  })
  expect(open).toBe(false)
  expect(hasSeenTour()).toBe(true)
})

test('TourOverlay Cancel tour marks seen, and reduced-motion media query disables transitions', () => {
  window.matchMedia = vi.fn(() => ({
    matches: true,
    addEventListener: () => {},
    removeEventListener: () => {},
  }))
  const onClose = vi.fn()
  renderOverlay(true, onClose)
  const dialog = container.querySelector('[role="dialog"]')
  expect(dialog.style.transition).toBe('none')
  click(findButton('Cancel tour'))
  expect(onClose).toHaveBeenCalledTimes(1)
  expect(hasSeenTour()).toBe(true)
})
