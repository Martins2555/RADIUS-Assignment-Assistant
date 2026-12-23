// @vitest-environment jsdom
import { test, expect, vi, beforeEach, afterEach } from 'vitest'
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'

vi.mock('../src/supabaseClient', () => ({
  supabase: { from: vi.fn(() => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null }) }) }) })) },
}))

const { StudyDeck } = await import('../src/study.jsx')
const { getPalette } = await import('../src/theme.js')
const { SRS_STORAGE_KEY, cardIdForQuestion, readSrsStore } = await import('../src/srs.js')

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
})

test('StudyDeck flashcards grade with SM-2, persist to localStorage and advance to the next card', async () => {
  const deck = {
    flashcards: [
      { q: 'What is the SI unit of torque?', a: 'Newton metre (N·m)' },
      { q: 'State Ohm law.', a: 'V = IR' },
    ],
    quiz: [],
  }
  root = createRoot(container)
  act(() => { root.render(<StudyDeck deck={deck} c={getPalette('dark', 'green')} />) })
  expect(container.textContent).toContain('1 / 2')
  expect(container.textContent).toContain('New card')

  // Flip card so the answer shows, then grade "Good".
  const labelSpan = Array.from(container.querySelectorAll('span')).find((s) => s.textContent.trim() === 'QUESTION (tap to flip)')
  expect(labelSpan).toBeTruthy()
  act(() => { labelSpan.click() })

  const goodBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent.trim() === 'Good')
  expect(goodBtn).toBeTruthy()
  await act(async () => {
    goodBtn.click()
    await new Promise((r) => setTimeout(r, 280))
  })

  const saved = window.localStorage.getItem(SRS_STORAGE_KEY)
  expect(saved).not.toBeNull()
  const parsed = JSON.parse(saved)
  const cardState = parsed[cardIdForQuestion(deck.flashcards[0].q)]
  expect(cardState).toBeTruthy()
  expect(cardState.interval).toBe(1)
  expect(cardState.repetitions).toBe(1)
  expect(cardState.due).toBeGreaterThan(Date.now())

  expect(container.textContent).toContain('2 / 2')
  expect(container.textContent).toContain('Reviewed this session: 1')
  expect(container.textContent).toContain('Next review in 1 day')
})
