// @vitest-environment jsdom
import { test, expect, vi, beforeEach, afterEach } from 'vitest'
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { trapFocusTabKey } from '../src/a11y.js'
import { DialogHost, askConfirm } from '../src/dialogs.jsx'
import { LockModal, NicknamePrompt } from '../src/modals.jsx'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

let container = null
let root = null

beforeEach(() => {
  container = document.createElement('div')
  document.body.appendChild(container)
})

afterEach(() => {
  if (root) {
    act(() => { root.unmount() })
    root = null
  }
  if (container) {
    container.remove()
    container = null
  }
})

function pressKey(target, init) {
  act(() => {
    (target || document).dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }))
  })
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms))

test('trapFocusTabKey wraps Tab from last to first and Shift+Tab from first to last', () => {
  const box = document.createElement('div')
  box.innerHTML = '<button id="a">One</button><input id="b" /><button id="c">Three</button><button disabled>Skip</button>'
  document.body.appendChild(box)
  const a = box.querySelector('#a')
  const b = box.querySelector('#b')
  const c = box.querySelector('#c')
  c.focus()
  const ev1 = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })
  expect(trapFocusTabKey(ev1, box)).toBe(true)
  expect(document.activeElement).toBe(a)

  a.focus()
  const ev2 = new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true })
  expect(trapFocusTabKey(ev2, box)).toBe(true)
  expect(document.activeElement).toBe(c)

  b.focus()
  const ev3 = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })
  expect(trapFocusTabKey(ev3, box)).toBe(false)
  box.remove()
})

test('LockModal has dialog semantics, closes on Escape via onClose and restores focus', () => {
  root = createRoot(container)
  const trigger = document.createElement('button')
  trigger.textContent = 'Open lock'
  document.body.appendChild(trigger)
  trigger.focus()

  const onClose = vi.fn()
  const onSkip = vi.fn()
  act(() => {
    root.render(<LockModal theme="dark" accentColor="green" access={{ mode: 'trial' }} email="student@example.com" onClose={onClose} onRedeemed={() => {}} />)
  })

  const dialog = document.querySelector('[role="dialog"]')
  expect(dialog).not.toBeNull()
  expect(dialog.getAttribute('aria-modal')).toBe('true')
  const labelId = dialog.getAttribute('aria-labelledby')
  expect(labelId).toBeTruthy()
  expect(document.getElementById(labelId)).not.toBeNull()
  expect(container.querySelector('input')).toBeTruthy()

  pressKey(document, { key: 'Escape' })
  expect(onClose).toHaveBeenCalledTimes(1)
  expect(onSkip).not.toHaveBeenCalled()

  act(() => { root.render(null) })
  expect(document.activeElement).toBe(trigger)
  trigger.remove()
})

test('NicknamePrompt closes via onSkip on Escape', () => {
  root = createRoot(container)
  const onSkip = vi.fn()
  act(() => {
    root.render(<NicknamePrompt theme="dark" accentColor="green" onSkip={onSkip} onSave={() => {}} />)
  })
  expect(document.querySelector('[role="dialog"][aria-modal="true"]')).not.toBeNull()
  pressKey(document, { key: 'Escape' })
  expect(onSkip).toHaveBeenCalledTimes(1)
})

test('DialogHost keeps its promise queue working with Escape and button clicks, and restores focus', async () => {
  root = createRoot(container)
  let results = []
  act(() => {
    root.render(
      <div>
        <button id="open-trig" onClick={async () => {
          const first = askConfirm({ title: 'First question', confirmText: 'Yes one' })
          const second = askConfirm({ title: 'Second question', confirmText: 'Yes two' })
          results = await Promise.all([first, second])
        }}>Trigger</button>
        <DialogHost />
      </div>
    )
  })

  const trigger = document.getElementById('open-trig')
  trigger.focus()
  act(() => { trigger.click() })
  expect(document.querySelector('[role="alertdialog"]')).not.toBeNull()
  expect(document.getElementById('radius-dialog-title').textContent).toBe('First question')

  // Escape cancels the first dialog and advances to the queued second one.
  await act(async () => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    await wait(20)
  })
  expect(document.getElementById('radius-dialog-title').textContent).toBe('Second question')

  // Click confirm on the second one.
  await act(async () => {
    const buttons = Array.from(document.querySelectorAll('[role="alertdialog"] button'))
    buttons[buttons.length - 1].click()
    await wait(20)
  })
  expect(results).toEqual([false, true])
  expect(document.querySelector('[role="alertdialog"]')).toBeNull()
  expect(document.activeElement).toBe(trigger)
})
