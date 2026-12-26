import { test } from 'vitest'
import assert from 'node:assert/strict'
import { TOOLS, TOOL_INFO } from '../src/constants.js'
import {
  TOUR_STORAGE_KEY, TOUR_FALLBACK_INFO, buildTourSteps, clampTourStep,
  canGoBack, canGoNext, hasSeenTour, markTourSeen, shouldAutoShowTour,
} from '../src/onboarding.js'

function fakeStorage(initial = {}) {
  const data = { ...initial }
  return { data, getItem(k) { return data[k] ?? null }, setItem(k, v) { data[k] = String(v) } }
}

test('buildTourSteps covers all 16 TOOLS in order with title, summary, steps from TOOL_INFO', () => {
  assert.equal(TOOLS.length, 16)
  const steps = buildTourSteps(TOOLS, TOOL_INFO)
  assert.equal(steps.length, 22)
  assert.equal(steps[0].title, 'Menu')
  assert.equal(steps[0].total, 22)
  assert.equal(steps[6].toolId, 'chat')
  assert.equal(steps[21].total, 22)
  for (let i = 0; i < TOOLS.length; i++) {
    const s = steps[i + 6]
    assert.equal(s.index, i + 6)
    assert.equal(s.toolId, TOOLS[i].id)
    assert.ok(s.title && s.title.length > 0)
    assert.ok(s.summary && s.summary.length > 0)
    assert.ok(Array.isArray(s.steps) && s.steps.length >= 3)
    if (TOOL_INFO[TOOLS[i].id]) {
      assert.equal(s.title, TOOL_INFO[TOOLS[i].id].title)
      assert.equal(s.summary, TOOL_INFO[TOOLS[i].id].summary)
      assert.deepEqual(s.steps, TOOL_INFO[TOOLS[i].id].steps)
    }
  }
  // Fallback info documents the two tools without TOOL_INFO entries.
  assert.ok(TOUR_FALLBACK_INFO.chat && TOUR_FALLBACK_INFO.project)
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
    nicknamePromptOpen: false, view: 'main', splashDone: true, lockOpen: false,
  }
  assert.equal(shouldAutoShowTour(good), true)
  for (const broken of [
    { hasSession: false },
    { seen: true },
    { profileLoaded: false },
    { nicknamePromptOpen: true },
    { view: 'settings' },
    { splashDone: false },
    { lockOpen: true },
  ]) {
    assert.equal(shouldAutoShowTour({ ...good, ...broken }), false, JSON.stringify(broken))
  }
})
