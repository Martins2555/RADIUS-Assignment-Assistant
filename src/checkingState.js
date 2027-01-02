// Phase C H2: "checking" state for a streaming calculative reply.
//
// The answer streams to the student exactly as before (no hold, no added
// reply time) while the server's independent second check runs in parallel.
// Only the server knows whether that check actually started (it depends on
// the SECOND_CHECK flag, academic routing, deterministic solvers, file and
// number counts, actions and continuations), so it flags streamed deltas
// with `checking: true` when verification is pending. Older clients simply
// ignore the extra field.
//
// While checking is pending the bubble shows a subtle "Checking…" note and
// its copy / share / export actions are disabled, so an answer that is about
// to be corrected in place at `done` cannot be taken away unverified. The
// flag lives only on the in-memory streaming message: it is never saved, so
// saved messages and non-calculative replies are unaffected.

export function isCheckingMessage(message) {
  return !!(message && message.role === 'assistant' && message.checking === true)
}

// Copy, share and export (per-message and whole-chat) are locked while the
// message they would carry is still being checked.
export function messageActionsLocked(message) {
  return isCheckingMessage(message)
}

export function anyMessageChecking(messages) {
  return Array.isArray(messages) && messages.some(isCheckingMessage)
}

// Next pending state for one streamed reply, given a stream event (or a
// local terminal event such as { t: 'abort' }). Verification starts when a
// delta arrives flagged by the server and stays pending across resets
// (another provider re-streaming), status notes and continuation rounds
// ('more' — the final answer is not settled yet). It ends at 'done' (the
// corrected final text replaces the streamed text), 'error' or 'abort', so
// the actions always re-enable. A delta without the flag never clears a
// pending check: continuation rounds are not flagged by the server.
export function nextCheckingState(checking, event) {
  const t = event && event.t
  if (t === 'done' || t === 'error' || t === 'abort') return false
  if (t === 'delta' && event.checking === true) return true
  return checking === true
}

// Set (or clear) the flag on exactly one message, leaving every other
// message object untouched so memoised bubbles do not re-render.
export function withChecking(messages, id, checking) {
  if (!Array.isArray(messages)) return messages
  let changed = false
  const next = messages.map((m) => {
    if (!m || m.id !== id) return m
    if (checking === true) {
      if (m.checking === true) return m
      changed = true
      return { ...m, checking: true }
    }
    if (!m.checking) return m
    changed = true
    const { checking: _dropped, ...rest } = m
    return rest
  })
  return changed ? next : messages
}

// Clear the flag wherever it is (Stop pressed, request settled): actions
// re-enable immediately even before the request cleanup finishes.
export function clearChecking(messages) {
  if (!anyMessageChecking(messages)) return messages
  return messages.map((m) => {
    if (!isCheckingMessage(m)) return m
    const { checking: _dropped, ...rest } = m
    return rest
  })
}
