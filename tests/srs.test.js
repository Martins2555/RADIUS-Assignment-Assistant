import { test } from 'vitest'
import assert from 'node:assert/strict'
import {
  SRS_STORAGE_KEY, DAY_MS, DEFAULT_EASE, MIN_EASE, REVIEW_GRADES,
  normalizeQuestion, cardIdForQuestion, endOfTodayMs, isDueToday,
  reviewCard, readSrsStore, writeSrsStore, applyReviewToStore, reviewQuestion,
  countDueToday, questionsInDeck,
} from '../src/srs.js'

// Local wall-clock noon on a fixed date (timezone-independent).
const NOW = new Date(2026, 4, 20, 12, 0, 0).getTime()

function fakeStorage(initial = {}) {
  const data = { ...initial }
  return {
    data,
    getItem(k) { return Object.prototype.hasOwnProperty.call(data, k) ? data[k] : null },
    setItem(k, v) { data[k] = String(v) },
  }
}

test('question ids are deterministic from normalized text and distinct for different questions', () => {
  assert.equal(normalizeQuestion('  What   is\n mass? '), 'What is mass?')
  assert.equal(cardIdForQuestion('What is mass?'), cardIdForQuestion('  What  is\n mass? '))
  assert.notEqual(cardIdForQuestion('What is mass?'), cardIdForQuestion('What is energy?'))
  assert.match(cardIdForQuestion('What is mass?'), /^q-[0-9a-f]{8}$/)
})

test('SM-2 Good progression follows 1 day, 6 days, then interval * EF and clamps ease minimum', () => {
  let c = reviewCard(null, 'good', NOW)
  assert.equal(c.ease, 2.5)
  assert.equal(c.repetitions, 1)
  assert.equal(c.interval, 1)
  assert.equal(c.due, NOW + DAY_MS)

  c = reviewCard(c, 'good', NOW + DAY_MS)
  assert.equal(c.repetitions, 2)
  assert.equal(c.interval, 6)
  assert.equal(c.due, NOW + DAY_MS + 6 * DAY_MS)
  assert.equal(c.ease, 2.5)

  c = reviewCard(c, 'good', NOW + 7 * DAY_MS)
  assert.equal(c.repetitions, 3)
  assert.equal(c.interval, 15) // round(6 * 2.5)
  assert.equal(c.due, NOW + 7 * DAY_MS + 15 * DAY_MS)

  // Repeated Again never drops EF below 1.3 and resets repetitions + 1 day interval.
  const minCard = reviewCard({ ease: 1.35, repetitions: 4, interval: 20 }, 'again', NOW)
  assert.equal(minCard.ease, MIN_EASE)
  assert.equal(minCard.repetitions, 0)
  assert.equal(minCard.interval, 1)
})

test('Easy interval exceeds Good, Again resets repetitions, prev object is not mutated', () => {
  const prev = { id: 'c1', ease: 2.5, interval: 6, repetitions: 2, due: NOW }
  const frozen = { ...prev }
  const easy = reviewCard(prev, 'easy', NOW)
  const good = reviewCard(prev, 'good', NOW)
  const hard = reviewCard(prev, 'hard', NOW)
  const again = reviewCard(prev, 'again', NOW)
  assert.ok(easy.interval > good.interval)
  assert.ok(good.interval > hard.interval)
  assert.ok(hard.interval >= 2)
  assert.ok(easy.ease > good.ease && good.ease > hard.ease)
  assert.equal(again.repetitions, 0)
  assert.equal(again.interval, 1)
  assert.equal(again.id, 'c1')
  assert.deepEqual(prev, frozen)
  assert.throws(() => reviewCard(prev, 'banana', NOW), RangeError)
  assert.deepEqual(REVIEW_GRADES, ['again', 'hard', 'good', 'easy'])
  assert.equal(DEFAULT_EASE, 2.5)
})

test('isDueToday counts due-later-today and overdue cards, not tomorrow, and countDueToday sums them', () => {
  const morning = new Date(2026, 4, 20, 8, 0, 0).getTime()
  const laterToday = new Date(2026, 4, 20, 21, 0, 0).getTime()
  const tomorrow = new Date(2026, 4, 21, 0, 5, 0).getTime()
  assert.equal(isDueToday({ due: morning }, NOW), true)
  assert.equal(isDueToday({ due: laterToday }, NOW), true)
  assert.equal(isDueToday({ due: tomorrow }, NOW), false)
  assert.equal(isDueToday(null, NOW), false)
  assert.equal(endOfTodayMs(NOW) >= laterToday, true)

  const q1 = 'Force equals mass times acceleration'
  const q2 = 'State Ohm law'
  const store = {
    [cardIdForQuestion(q1)]: { id: cardIdForQuestion(q1), due: morning, ease: 2.5, interval: 1, repetitions: 1 },
    [cardIdForQuestion(q2)]: { id: cardIdForQuestion(q2), due: tomorrow, ease: 2.5, interval: 1, repetitions: 1 },
  }
  assert.equal(countDueToday([q1, q2, 'Never reviewed question'], store, NOW), 1)
  assert.equal(countDueToday([], {}, NOW), 0)
})

test('reviewQuestion persists via injected storage and applyReviewToStore is pure', () => {
  const storage = fakeStorage()
  assert.deepEqual(readSrsStore(storage), {})
  const r1 = reviewQuestion('State the unit of force', 'good', { storage, now: NOW })
  assert.equal(r1.interval, 1)
  assert.equal(JSON.parse(storage.data[SRS_STORAGE_KEY])[r1.id].interval, 1)
  // Push due time past today so countDueToday reflects 0.
  const r2 = reviewQuestion('State the unit of force', 'easy', { storage, now: r1.due })
  assert.equal(r2.interval, 3) // reps 2: max(prev*2 = 2, round(1 * 2.6 * 1.3)) = 3
  assert.equal(readSrsStore(storage)[r2.id].repetitions, 2)

  const pureBefore = JSON.stringify(storage.data)
  const result = applyReviewToStore(readSrsStore(storage), 'Another brand new question', 'again', NOW)
  assert.equal(result.card.repetitions, 0)
  assert.equal(result.card.id, cardIdForQuestion('Another brand new question'))
  assert.equal(JSON.stringify(storage.data), pureBefore, 'applyReviewToStore never writes storage')
  assert.equal(typeof writeSrsStore(readSrsStore(storage), storage), 'boolean')
})

test('corrupt storage data degrades safely to empty or sanitized entries', () => {
  assert.deepEqual(readSrsStore(fakeStorage({ [SRS_STORAGE_KEY]: 'not json{{' })), {})
  assert.deepEqual(readSrsStore(fakeStorage({ [SRS_STORAGE_KEY]: '[]' })), {})
  assert.deepEqual(readSrsStore(null), {})
  assert.equal(writeSrsStore({}, null), false)
  const partial = fakeStorage({ [SRS_STORAGE_KEY]: JSON.stringify({ good: { due: NOW + 100 }, bad: 'nope', nodue: { ease: 2 } }) })
  const clean = readSrsStore(partial)
  assert.deepEqual(Object.keys(clean), ['good'])
  assert.equal(clean.good.ease, 2.5)
  assert.deepEqual(questionsInDeck({ flashcards: [{ q: 'a' }, { q: 'b' }], quiz: [] }), ['a', 'b'])
  assert.deepEqual(questionsInDeck({ quiz: [{ q: 'q' }] }), [])
})
