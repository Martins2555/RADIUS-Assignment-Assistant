// Pure SM-2 spaced repetition for RADIUS flashcards.
// Zero network calls and no React imports. Browser storage (localStorage) is
// injectable via `storage` parameters (pass a `{ getItem, setItem }` object in
// tests; `undefined` uses window.localStorage if available; `null` means none).

export const SRS_STORAGE_KEY = 'radius-srs-v1'
export const DAY_MS = 24 * 60 * 60 * 1000
export const DEFAULT_EASE = 2.5
export const MIN_EASE = 1.3
export const REVIEW_GRADES = ['again', 'hard', 'good', 'easy']
export const QUALITY_BY_GRADE = { again: 1, hard: 3, good: 4, easy: 5 }

export function resolveStorage(storage) {
  if (storage !== undefined) return storage
  try {
    return typeof globalThis !== 'undefined' ? globalThis.localStorage || null : null
  } catch (e) {
    return null
  }
}

export function normalizeQuestion(text) {
  return String(text || '').replace(/\s+/g, ' ').trim()
}

// Deterministic FNV-1a 32-bit hash so the same question text always maps to the
// same card id (across reloads, decks and devices on the same browser profile).
export function cardIdForQuestion(questionText) {
  const s = normalizeQuestion(questionText)
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return 'q-' + (h >>> 0).toString(16).padStart(8, '0')
}

// Local end of day (23:59:59.999). A card is "due today" when it is overdue or
// scheduled to come due any time today.
export function endOfTodayMs(now = Date.now()) {
  const d = new Date(now)
  d.setHours(23, 59, 59, 999)
  return d.getTime()
}

export function isDueToday(cardState, now = Date.now()) {
  return Boolean(
    cardState &&
      typeof cardState.due === 'number' &&
      Number.isFinite(cardState.due) &&
      cardState.due <= endOfTodayMs(now)
  )
}

function round2(n) {
  return Math.round(n * 100) / 100
}

function sanitizePrev(prev) {
  const ease = prev && typeof prev.ease === 'number' && Number.isFinite(prev.ease) && prev.ease >= MIN_EASE ? prev.ease : DEFAULT_EASE
  const interval = prev && typeof prev.interval === 'number' && Number.isFinite(prev.interval) && prev.interval >= 0 ? Math.floor(prev.interval) : 0
  const repetitions = prev && typeof prev.repetitions === 'number' && Number.isFinite(prev.repetitions) && prev.repetitions >= 0 ? Math.floor(prev.repetitions) : 0
  return { ease, interval, repetitions, id: prev && typeof prev.id === 'string' ? prev.id : '' }
}

/**
 * Pure SM-2 review transition. Never mutates `prev`.
 * Grades map to SM-2 quality: again=1, hard=3, good=4, easy=5 (quality < 3 = failed).
 * Returns `{ id, ease, interval, repetitions, due }` with `due` in epoch ms
 * (`now + interval * DAY_MS`) and `interval` in days (>= 1 after every review).
 */
export function reviewCard(prev, grade, now = Date.now()) {
  const q = QUALITY_BY_GRADE[grade]
  if (!q) throw new RangeError(`Unknown review grade: ${grade}`)
  const p = sanitizePrev(prev)

  // Standard SM-2 easiness factor update: EF' = EF + (0.1 - (5-q)*(0.08+(5-q)*0.02)), min 1.3.
  const nextEase = Math.max(MIN_EASE, round2(p.ease + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02))))

  let repetitions
  let interval
  if (grade === 'again') {
    repetitions = 0
    interval = 1
  } else {
    repetitions = p.repetitions + 1
    if (grade === 'hard') {
      interval = repetitions === 1 ? 1 : Math.max(2, Math.round(Math.max(1, p.interval) * 1.2))
    } else if (grade === 'good') {
      interval = repetitions === 1 ? 1 : repetitions === 2 ? 6 : Math.max(p.interval + 1, Math.round(p.interval * nextEase))
    } else {
      // easy
      interval = repetitions === 1 ? 4 : Math.max(p.interval * 2, Math.round(p.interval * nextEase * 1.3))
    }
  }

  return {
    id: p.id,
    ease: nextEase,
    interval,
    repetitions,
    due: now + interval * DAY_MS,
  }
}

export function readSrsStore(storage) {
  const s = resolveStorage(storage)
  if (!s || typeof s.getItem !== 'function') return {}
  let raw
  try { raw = s.getItem(SRS_STORAGE_KEY) } catch (e) { return {} }
  if (!raw || typeof raw !== 'string') return {}
  let parsed
  try { parsed = JSON.parse(raw) } catch (e) { return {} }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}

  const clean = {}
  for (const [k, v] of Object.entries(parsed)) {
    if (!v || typeof v !== 'object') continue
    if (typeof v.due !== 'number' || !Number.isFinite(v.due)) continue
    clean[k] = {
      id: typeof v.id === 'string' && v.id ? v.id : k,
      ease: typeof v.ease === 'number' && Number.isFinite(v.ease) ? Math.max(MIN_EASE, round2(v.ease)) : DEFAULT_EASE,
      interval: typeof v.interval === 'number' && Number.isFinite(v.interval) ? Math.max(0, Math.floor(v.interval)) : 0,
      repetitions: typeof v.repetitions === 'number' && Number.isFinite(v.repetitions) ? Math.max(0, Math.floor(v.repetitions)) : 0,
      due: v.due,
    }
  }
  return clean
}

export function writeSrsStore(store, storage) {
  const s = resolveStorage(storage)
  if (!s || typeof s.setItem !== 'function') return false
  try {
    s.setItem(SRS_STORAGE_KEY, JSON.stringify(store || {}))
    return true
  } catch (e) {
    return false
  }
}

// Pure map update — returns a NEW store object and the updated card state.
export function applyReviewToStore(store, questionText, grade, now = Date.now()) {
  const q = normalizeQuestion(questionText)
  if (!q) throw new RangeError('Cannot review an empty question')
  const id = cardIdForQuestion(q)
  const prevStore = store && typeof store === 'object' ? store : {}
  const nextCard = { ...reviewCard(prevStore[id], grade, now), id }
  return { store: { ...prevStore, [id]: nextCard }, card: nextCard }
}

// Reads storage, applies the review and persists it. Returns the new card state.
export function reviewQuestion(questionText, grade, { storage, now = Date.now() } = {}) {
  const prevStore = readSrsStore(storage)
  const { store, card } = applyReviewToStore(prevStore, questionText, grade, now)
  writeSrsStore(store, storage)
  return card
}

// Counts how many of `questions` (array of question text strings) have a saved
// review schedule that is due today or overdue.
export function countDueToday(questions, store, now = Date.now()) {
  if (!Array.isArray(questions) || !store) return 0
  let count = 0
  for (const q of questions) {
    const id = cardIdForQuestion(q)
    if (isDueToday(store[id], now)) count++
  }
  return count
}

export function questionsInDeck(deck) {
  const cards = Array.isArray(deck?.flashcards) ? deck.flashcards : []
  return cards.map((c) => (c && typeof c.q === 'string' ? c.q : '')).filter(Boolean)
}
