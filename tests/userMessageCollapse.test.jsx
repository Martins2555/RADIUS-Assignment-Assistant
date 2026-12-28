// @vitest-environment jsdom
import { describe, it, expect, vi, beforeAll } from 'vitest'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MessageBubble } from '../src/chat.jsx'

// jsdom has no layout, so pretend the rendered height is 1px per character:
// a long sent message then measures taller than the crop limit.
beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, 'scrollHeight', {
    configurable: true,
    get() { return this.textContent ? this.textContent.length : 0 },
  })
})

const noop = () => {}
function renderBubble(props) {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  act(() => root.render(
    <MessageBubble
      id="m1"
      theme="light"
      onLongPress={noop}
      onCopy={noop}
      onFeedback={noop}
      onShare={noop}
      onExportPdf={noop}
      onReply={noop}
      {...props}
    />,
  ))
  return { host, root, unmount: () => { act(() => root.unmount()); host.remove() } }
}
const toggleOf = (host) => [...host.querySelectorAll('button')].find((b) => /Show (more|less)/.test(b.textContent))

describe('long sent messages', () => {
  it('crops a long user message with Show more, then expands and collapses again', () => {
    const { host, unmount } = renderBubble({ role: 'user', content: `Please solve this: ${'word '.repeat(120)}` })
    const md = host.querySelector('.radius-markdown')
    const btn = toggleOf(host)
    expect(btn).toBeTruthy()
    expect(btn.textContent).toContain('Show more')
    expect(btn.getAttribute('aria-expanded')).toBe('false')
    expect(md.style.maxHeight).toBe('180px')
    expect(md.style.overflow).toBe('hidden')

    act(() => btn.click())
    expect(toggleOf(host).textContent).toContain('Show less')
    expect(toggleOf(host).getAttribute('aria-expanded')).toBe('true')
    expect(md.style.maxHeight).toBe('')

    act(() => toggleOf(host).click())
    expect(toggleOf(host).textContent).toContain('Show more')
    expect(md.style.maxHeight).toBe('180px')
    unmount()
  })

  it('leaves a short user message fully visible with no button', () => {
    const { host, unmount } = renderBubble({ role: 'user', content: 'What is a truss?' })
    expect(host.querySelector('.radius-markdown').style.maxHeight).toBe('')
    expect(toggleOf(host)).toBeUndefined()
    unmount()
  })

  it('never crops an AI reply this way (its own solution toggle handles that)', () => {
    const { host, unmount } = renderBubble({ role: 'assistant', content: `Here is the answer. ${'word '.repeat(120)}` })
    expect(toggleOf(host)).toBeUndefined()
    expect(host.querySelector('.radius-markdown').style.maxHeight).toBe('')
    unmount()
  })
})
