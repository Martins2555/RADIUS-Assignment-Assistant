// Shared keyboard accessibility helpers for RADIUS dialogs and pop-ups:
// focus trapping (Tab / Shift+Tab), Escape close on the top-most modal only,
// initial focus placement and returning focus to the trigger element on close.

import { useEffect, useRef } from 'react'

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',')

export function getFocusableElements(container) {
  if (!container || typeof container.querySelectorAll !== 'function') return []
  return Array.from(container.querySelectorAll(FOCUSABLE_SELECTOR)).filter((el) => {
    if (!el || el.hidden || el.getAttribute('aria-hidden') === 'true') return false
    return true
  })
}

// Returns true when Tab focus was moved by us (i.e. it hit a boundary or left the box).
export function trapFocusTabKey(event, container) {
  if (!event || event.key !== 'Tab' || !container) return false
  const items = getFocusableElements(container)
  const doc = container.ownerDocument || (typeof document !== 'undefined' ? document : null)
  const active = doc ? doc.activeElement : null
  if (items.length === 0) {
    event.preventDefault()
    if (typeof container.focus === 'function') container.focus()
    return true
  }
  const first = items[0]
  const last = items[items.length - 1]
  if (event.shiftKey) {
    if (active === first || !container.contains(active)) {
      event.preventDefault()
      last.focus()
      return true
    }
  } else if (active === last || !container.contains(active)) {
    event.preventDefault()
    first.focus()
    return true
  }
  return false
}

// Module-level stack of open modals so nested dialogs (e.g. a Confirm box opened
// from MemoryCard or LockModal) are the only one to react to Escape / Tab.
const modalStack = []

export function activeModalCount() {
  return modalStack.length
}

/**
 * Registers an open modal. Returns a ref to attach to the inner dialog element
 * (give it tabIndex={-1}).
 *
 * options:
 *   initialFocusRef  — element to focus on open (defaults to first focusable child)
 *   focusOnOpen      — set false if the caller manages initial focus itself (DialogHost)
 *   closeOnEscape    — defaults true
 */
export function useModalDialog(active, onClose, options = {}) {
  const { initialFocusRef, focusOnOpen = true, closeOnEscape = true } = options
  const dialogRef = useRef(null)
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  const idRef = useRef({})
  const previousFocusRef = useRef(null)
  const wasActiveRef = useRef(false)

  // Capture the trigger element during render, before autoFocus or effects move focus.
  if (active && !wasActiveRef.current) {
    previousFocusRef.current = typeof document !== 'undefined' ? document.activeElement : null
  }
  wasActiveRef.current = active

  useEffect(() => {
    if (!active) return undefined
    modalStack.push(idRef.current)

    const focusTimer = focusOnOpen
      ? setTimeout(() => {
          const container = dialogRef.current
          if (!container) return
          const doc = container.ownerDocument || document
          if (doc.activeElement && container.contains(doc.activeElement)) return
          const preferred = initialFocusRef && initialFocusRef.current
          const target = preferred || getFocusableElements(container)[0] || container
          if (target && typeof target.focus === 'function') {
            try { target.focus() } catch (e) { /* ignore */ }
          }
        }, 25)
      : null

    const onKeyDown = (event) => {
      if (modalStack[modalStack.length - 1] !== idRef.current) return
      if (event.key === 'Escape' && closeOnEscape) {
        event.preventDefault()
        event.stopPropagation()
        if (typeof closeRef.current === 'function') closeRef.current()
        return
      }
      if (event.key === 'Tab') {
        trapFocusTabKey(event, dialogRef.current)
      }
    }

    document.addEventListener('keydown', onKeyDown)
    return () => {
      if (focusTimer) clearTimeout(focusTimer)
      document.removeEventListener('keydown', onKeyDown)
      const idx = modalStack.lastIndexOf(idRef.current)
      if (idx !== -1) modalStack.splice(idx, 1)
      const prev = previousFocusRef.current
      if (prev && typeof prev.focus === 'function' && prev.isConnected !== false) {
        try { prev.focus() } catch (e) { /* element may be gone */ }
      }
    }
  }, [active, initialFocusRef, focusOnOpen, closeOnEscape])

  return dialogRef
}
