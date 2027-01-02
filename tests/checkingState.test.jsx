// @vitest-environment jsdom
// Phase C H2: streaming calculative replies show a "checking" state and lock
// copy/share/export while the server's independent check is pending, then
// re-enable on done/error/abort. Saved and non-calculative messages (which
// never carry the flag) are unaffected.
import { describe, it, expect, vi } from 'vitest'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import {
  anyMessageChecking,
  clearChecking,
  isCheckingMessage,
  messageActionsLocked,
  nextCheckingState,
  withChecking,
} from '../src/checkingState.js'
import { MessageBubble } from '../src/chat.jsx'

describe('checking state transitions', () => {
  it('starts only when the server flags a delta', () => {
    expect(nextCheckingState(false, { t: 'delta', text: 'x' })).toBe(false)
    expect(nextCheckingState(false, { t: 'delta', text: 'x', checking: true })).toBe(true)
    expect(nextCheckingState(false, { t: 'status', text: 'busy' })).toBe(false)
    expect(nextCheckingState(false, null)).toBe(false)
  })

  it('stays pending across resets, status notes, unflagged deltas and continuation rounds', () => {
    let checking = nextCheckingState(false, { t: 'delta', checking: true })
    for (const ev of [
      { t: 'delta', text: 'more', checking: true },
      { t: 'reset' },
      { t: 'delta', text: 're-streamed', checking: true },
      { t: 'status', text: 'busy' },
      { t: 'more' },
      // Continuation rounds are not flagged by the server; the final
      // answer is not settled yet, so the lock must not drop.
      { t: 'delta', text: 'continued' },
    ]) {
      checking = nextCheckingState(checking, ev)
      expect(checking).toBe(true)
    }
  })

  it('re-enables on done, error and abort', () => {
    for (const t of ['done', 'error', 'abort']) {
      expect(nextCheckingState(true, { t })).toBe(false)
    }
  })
})

describe('checking flag on messages', () => {
  const saved = { id: 'saved-1', role: 'assistant', content: 'old answer' }
  const user = { id: 'u1', role: 'user', content: 'solve 2 + 2' }
  const streaming = { id: 'temp-a-1', role: 'assistant', content: 'working…' }

  it('locks only the flagged streaming assistant message', () => {
    const messages = withChecking([user, saved, streaming], 'temp-a-1', true)
    expect(messages.map(messageActionsLocked)).toEqual([false, false, true])
    expect(anyMessageChecking(messages)).toBe(true)
    // Untouched messages keep their identity (memoised bubbles).
    expect(messages[0]).toBe(user)
    expect(messages[1]).toBe(saved)
  })

  it('never locks saved or non-calculative messages (no flag)', () => {
    expect(isCheckingMessage(saved)).toBe(false)
    expect(messageActionsLocked({ ...saved, checking: false })).toBe(false)
    expect(messageActionsLocked({ ...user, checking: true })).toBe(false)
    expect(anyMessageChecking([user, saved])).toBe(false)
    expect(anyMessageChecking(null)).toBe(false)
  })

  it('clearing removes the flag so done/error/abort unlock the actions', () => {
    const locked = withChecking([saved, streaming], 'temp-a-1', true)
    const unlocked = withChecking(locked, 'temp-a-1', false)
    expect(unlocked[1]).toEqual(streaming)
    expect('checking' in unlocked[1]).toBe(false)
    expect(anyMessageChecking(unlocked)).toBe(false)
    expect(clearChecking(locked)).toEqual([saved, streaming])
    // No-ops return the same array.
    expect(withChecking(unlocked, 'temp-a-1', false)).toBe(unlocked)
    expect(clearChecking(unlocked)).toBe(unlocked)
  })
})

const noop = () => {}
function renderBubble(props) {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  const render = (p) => act(() => root.render(
    <MessageBubble
      id="m1"
      role="assistant"
      theme="light"
      onLongPress={noop}
      onCopy={noop}
      onFeedback={noop}
      onShare={noop}
      onExportPdf={noop}
      onExportMarkdown={noop}
      onExportWord={noop}
      onReply={noop}
      onSaveLibrary={noop}
      {...p}
    />,
  ))
  render(props)
  return { host, render, unmount: () => { act(() => root.unmount()); host.remove() } }
}
const byLabel = (host, label) => [...host.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === label)

describe('message bubble while checking', () => {
  it('shows the checking note and disables copy/share/download/save, then re-enables', () => {
    const onCopy = vi.fn()
    const content = 'Final Answer: 42\n\n```python\nprint(42)\n```'
    const { host, render, unmount } = renderBubble({ content, checking: true, onCopy })

    expect(host.textContent).toContain('Checking this answer')
    // The streamed answer itself is fully visible (no hold).
    expect(host.textContent).toContain('Final Answer: 42')
    for (const label of ['Copy', 'Share', 'Download', 'Save to Study Library']) {
      expect(byLabel(host, label).disabled).toBe(true)
    }
    // The code block's own Copy button is locked too.
    const codeCopy = [...host.querySelectorAll('button')].find((b) => /Copy unlocks/.test(b.getAttribute('aria-label') || ''))
    expect(codeCopy).toBeTruthy()
    expect(codeCopy.disabled).toBe(true)
    act(() => byLabel(host, 'Copy').click())
    expect(onCopy).not.toHaveBeenCalled()
    // Reading actions stay available.
    expect(byLabel(host, 'Reply').disabled).toBe(false)
    expect(byLabel(host, 'Good response').disabled).toBe(false)

    // Done: corrected text in place, note gone, actions re-enabled.
    render({ content: 'Final Answer: 43\n\n```python\nprint(43)\n```', checking: false, onCopy })
    expect(host.textContent).not.toContain('Checking this answer')
    expect(host.textContent).toContain('Final Answer: 43')
    for (const label of ['Copy', 'Share', 'Download', 'Save to Study Library']) {
      expect(byLabel(host, label).disabled).toBe(false)
    }
    const codeCopyAfter = [...host.querySelectorAll('button')].find((b) => /Copy Python code/.test(b.getAttribute('aria-label') || ''))
    expect(codeCopyAfter.disabled).toBe(false)
    act(() => byLabel(host, 'Copy').click())
    expect(onCopy).toHaveBeenCalledTimes(1)
    unmount()
  })

  it('saved / non-calculative bubbles (no checking flag) are unaffected', () => {
    const { host, unmount } = renderBubble({ content: 'An essay about rivers.' })
    expect(host.textContent).not.toContain('Checking this answer')
    for (const label of ['Copy', 'Share', 'Download']) {
      expect(byLabel(host, label).disabled).toBe(false)
    }
    unmount()
  })
})
