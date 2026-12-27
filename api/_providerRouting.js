// Warm-instance cooldown so text requests do not repeatedly wait on a throttled
// Gemini endpoint. File/photo requests intentionally keep their own routing.
export const GEMINI_COOLDOWN_MS = 2 * 60 * 1000
const state = globalThis.__radiusGeminiProviderState || (globalThis.__radiusGeminiProviderState = { until: 0 })

export function isGeminiCooling(now = Date.now()) {
  return now < state.until
}

export function coolGemini(now = Date.now()) {
  state.until = now + GEMINI_COOLDOWN_MS
  return state.until
}

export function geminiNeedsCooldown(result, error) {
  if (error) return error.name === 'AbortError' || /abort|timed? ?out|timeout/i.test(error.message || '')
  if (!result || result.ok) return false
  return result.status === 429 || result.status === 503 ||
    ((result.status === 408 || result.status === 502) && /abort|timed? ?out|timeout|interrupted/i.test(result.detail || ''))
}

// During cooldown, use only the configured text-capable backups first, retaining
// Gemini as the last resort if none of them returns an answer.
export function orderTextAttempts(attempts, cooling = isGeminiCooling()) {
  if (!cooling) return attempts
  return [
    ...attempts.filter((a) => !a.label.startsWith('gemini:')),
    ...attempts.filter((a) => a.label.startsWith('gemini:')),
  ]
}

// Small injectable runner shared by tests and diagnostics for provider fallback
// policy. Production streaming retains its richer loop in generate.js.
export async function runProviderFallback(attempts, { cooling = false, onGeminiCooldown = () => {} } = {}) {
  const ordered = orderTextAttempts(attempts, cooling)
  for (const attempt of ordered) {
    try {
      const result = await attempt.run()
      if (attempt.label.startsWith('gemini:') && geminiNeedsCooldown(result)) onGeminiCooldown()
      if (result?.ok) return { ...result, provider: attempt.label }
    } catch (error) {
      if (attempt.label.startsWith('gemini:') && geminiNeedsCooldown(null, error)) onGeminiCooldown()
    }
  }
  return { ok: false, provider: null }
}

// Seconds kept free at the end of a request for the fast non-Gemini backups.
// Sequential Gemini attempts (503s, silent thinking models) can otherwise eat
// the whole deadline — request logs show failures that end "out of time" with
// the backups never even tried — so remaining Gemini attempts are skipped
// once only this much time is left and a backup is still waiting its turn.
export const FALLBACK_RESERVE_MS = 12000

export function hasPendingFallback(attempts, fromIndex = 0) {
  return (attempts || []).slice(fromIndex).some(
    (a) => a && typeof a.label === 'string' && !a.label.startsWith('gemini:') && !a.lastResort
  )
}

export function shouldReserveFallbackTime({ remainingMs, hasFallback, reserveMs = FALLBACK_RESERVE_MS } = {}) {
  return !!hasFallback && Number.isFinite(remainingMs) && remainingMs <= reserveMs
}

// How long a backup provider may stay silent before its first word. Sized from
// the time actually left, not from a "first word due by" clock that is already
// in the past when a backup is reached late — late backups get a fair few
// seconds instead of the bare floor.
export function compatFirstWaitMs(remainingMs, capMs = 8000) {
  const left = Number.isFinite(remainingMs) ? remainingMs : capMs
  return Math.max(2500, Math.min(capMs, left - 1500))
}
