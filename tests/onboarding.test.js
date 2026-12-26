import { test } from 'vitest'
import assert from 'node:assert/strict'
import { TOOLS, TOOL_INFO } from '../src/constants.js'
import {
  TOUR_STORAGE_KEY, TOUR_FALLBACK_INFO, buildTourSteps, clampTourStep,
  canGoBack, canGoNext, hasSeenTour, markTourSeen, shouldAutoShowTour, placeTourCard,
} from '../src/onboarding.js'

function fakeStorage(initial = {}) {
  const data = { ...initial }
  return { data, getItem(k) { return data[k] ?? null }, setItem(k, v) { data[k] = String(v) } }
}

test('buildTourSteps contains 15 guided sections: core UI, five free modes, then grouped Plus modes', () => {
  assert.equal(TOOLS.length, 16)
  const steps = buildTourSteps(TOOLS, TOOL_INFO)
  assert.equal(steps.length, 15)
  assert.equal(steps[0].title, 'Menu')
  assert.equal(steps[0].total, 15)
  assert.deepEqual(steps.slice(6, 11).map((step) => step.toolId), ['chat', 'notes', 'graph', 'writer', 'pastq'])
  assert.deepEqual(steps.slice(11).map((step) => step.target), ['mode-cite', 'mode-project', 'mode-revise', 'mode-format'])
  for (const step of steps) {
    assert.equal(step.total, 15)
    assert.ok(step.title && step.title.length > 0)
    assert.ok(step.summary && step.summary.length > 0)
    assert.ok(Array.isArray(step.steps) && step.steps.length > 0)
  }
  for (const label of ['Citation', 'Exam Plan', 'Project', 'Tutor', 'Revision', 'Verify', 'Research', 'Format', 'Slides', 'Proofread', 'Code']) {
    assert.ok(steps.slice(11).some((step) => `${step.title} ${step.summary} ${step.steps.join(' ')}`.toLowerCase().includes(label.toLowerCase())))
  }
  assert.ok(TOUR_FALLBACK_INFO.chat && TOUR_FALLBACK_INFO.project)
})

test('tour card positions beside the spotlight without covering it when space allows', () => {
  const desktop = placeTourCard({ left: 100, right: 150, top: 150, bottom: 190, width: 50, height: 40 }, 300, 200, 1000, 700)
  const desktopOverlapW = Math.max(0, Math.min(desktop.x + 300, 150) - Math.max(desktop.x, 100))
  const desktopOverlapH = Math.max(0, Math.min(desktop.y + 200, 190) - Math.max(desktop.y, 150))
  assert.equal(desktopOverlapW * desktopOverlapH, 0)
  const mobile = placeTourCard({ left: 130, right: 190, top: 500, bottom: 550, width: 60, height: 50 }, 296, 260, 320, 640)
  const overlapW = Math.max(0, Math.min(mobile.x + 296, 190) - Math.max(mobile.x, 130))
  const overlapH = Math.max(0, Math.min(mobile.y + 260, 550) - Math.max(mobile.y, 500))
  assert.equal(overlapW * overlapH, 0)
  assert.ok(mobile.x >= 12 && mobile.y >= 12)
})

test('step navigation helpers clamp safely and never go out of bounds', () => {
  assert.equal(clampTourStep(-3, 16), 0)
  assert.equal(clampTourStep(20, 16), 15)
  assert.equal(clampTourStep(5, 16), 5)
  assert.equal(clampTourStep(NaN, 16), 0)
  assert.equal(clampTourStep(3, 0), 0)
  assert.equal(canGoBack(0), false)
  assert.equal(canGoBack(1), true)
  assert.equal(canGoNext(14, 16), true)
  assert.equal(canGoNext(15, 16), false)
  assert.equal(canGoNext(0, 0), false)
})

test('seen state persists via injected storage and handles unavailable storage gracefully', () => {
  const s = fakeStorage()
  assert.equal(hasSeenTour(s), false)
  assert.equal(markTourSeen(s), true)
  assert.equal(s.data[TOUR_STORAGE_KEY], '1')
  assert.equal(hasSeenTour(s), true)
  assert.equal(hasSeenTour(null), false)
  assert.equal(markTourSeen(null), false)
})

test('shouldAutoShowTour requires session, profile loaded, nickname prompt closed and main view', () => {
  const good = {
    hasSession: true, seen: false, profileLoaded: true,
    nicknamePromptOpen: false, view: 'main', splashDone: true,
  }
  assert.equal(shouldAutoShowTour(good), true)
  for (const broken of [
    { hasSession: false },
    { seen: true },
    { profileLoaded: false },
    { nicknamePromptOpen: true },
    { view: 'settings' },
    { splashDone: false },
  ]) {
    assert.equal(shouldAutoShowTour({ ...good, ...broken }), false, JSON.stringify(broken))
  }
})
