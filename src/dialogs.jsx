import { useCallback, useEffect, useRef, useState } from 'react'
import { useModalDialog } from './a11y.js'

// RADIUS pop-ups. The browser's own confirm() and alert() boxes show the website address
// ("radius-assignment-assistant.vercel.app says") and look like a web page, not an app. These
// replace them with a pop-up in the same glass style as the rest of RADIUS.
//
//   const yes = await askConfirm({ title: 'Delete this chat?', message: '...', confirmText: 'Delete', danger: true })
//   showNotice({ title: 'Could not save', message: 'Please try again.' })
//
// <DialogHost /> is mounted once at the top of App.jsx, so it works on every screen. It takes its
// colours from the CSS variables the app sets (--text, --accent ...), so it follows dark/light and
// the chosen accent colour by itself.

let showOnHost = null

function open(spec) {
  return new Promise((resolve) => {
    if (showOnHost) showOnHost({ ...spec, resolve })
    // No host on screen (should not happen): fall back to the browser box so nothing hangs.
    else if (spec.kind === 'confirm') resolve(window.confirm([spec.title, spec.message].filter(Boolean).join('\n\n')))
    else {
      window.alert([spec.title, spec.message].filter(Boolean).join('\n\n'))
      resolve(true)
    }
  })
}

export function askConfirm({ title = 'Are you sure?', message = '', confirmText = 'OK', cancelText = 'Cancel', danger = false } = {}) {
  return open({ kind: 'confirm', title, message, confirmText, cancelText, danger })
}

export function showNotice({ title = '', message = '', okText = 'Got it' } = {}) {
  return open({ kind: 'notice', title, message, okText })
}

function Glyph({ danger, notice, color }) {
  const common = { width: 24, height: 24, viewBox: '0 0 24 24', fill: 'none', stroke: color, strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true }
  if (danger) {
    return (
      <svg {...common}>
        <path d="M4 7h16" />
        <path d="M9 7V4.5h6V7" />
        <path d="M6.5 7l1 12.5h9l1-12.5" />
        <path d="M10 11v5M14 11v5" />
      </svg>
    )
  }
  if (notice) {
    return (
      <svg {...common}>
        <circle cx="12" cy="12" r="9" />
        <path d="M12 11v5" />
        <path d="M12 8h.01" />
      </svg>
    )
  }
  return (
    <svg {...common}>
      <circle cx="12" cy="12" r="9" />
      <path d="M9.6 9.5a2.5 2.5 0 1 1 3.6 2.2c-.8.4-1.2 1-1.2 1.8" />
      <path d="M12 16.6h.01" />
    </svg>
  )
}

// Dark or white text, whichever reads better on the accent colour.
function readableOn(color) {
  const m = String(color || '').trim().match(/^#?([0-9a-f]{6})$/i)
  if (!m) return '#0b0b0f'
  const n = parseInt(m[1], 16)
  const lum = (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255
  return lum > 0.6 ? '#0b0b0f' : '#ffffff'
}

export function DialogHost() {
  const [current, setCurrent] = useState(null)
  const queue = useRef([])
  const cancelRef = useRef(null)
  const okRef = useRef(null)

  useEffect(() => {
    showOnHost = (item) => {
      setCurrent((cur) => {
        if (cur) {
          queue.current.push(item)
          return cur
        }
        return item
      })
    }
    return () => { showOnHost = null }
  }, [])

  const close = useCallback((result) => {
    setCurrent((cur) => {
      if (cur) cur.resolve(result)
      return queue.current.length ? queue.current.shift() : null
    })
  }, [])

  // Escape closes on the top-most modal, Tab stays trapped, and focus returns to the
  // element that opened the dialog once the queue is empty (see a11y.js).
  const dialogRef = useModalDialog(Boolean(current), () => close(false), { focusOnOpen: false })

  // Focus goes to the safe button (Cancel for a delete, the main button otherwise).
  useEffect(() => {
    if (!current) return undefined
    const t = setTimeout(() => {
      const target = current.kind === 'confirm' && current.danger ? cancelRef.current : okRef.current
      if (target) target.focus()
    }, 30)
    return () => clearTimeout(t)
  }, [current, close])

  if (!current) return null

  let accentHex = ''
  try { accentHex = getComputedStyle(document.documentElement).getPropertyValue('--accent') } catch (e) { /* default below */ }
  const accentText = readableOn(accentHex)
  const text = 'var(--text)'
  const accent = 'var(--accent)'
  const isConfirm = current.kind === 'confirm'
  const danger = isConfirm && current.danger
  const tint = danger ? 'rgba(239,68,68,0.15)' : 'var(--accent-soft)'
  const glyphColor = danger ? '#ef4444' : accent

  const buttonBase = {
    flex: 1,
    minHeight: '48px',
    borderRadius: '15px',
    border: 'none',
    fontSize: '0.95rem',
    fontWeight: 700,
    cursor: 'pointer',
    fontFamily: 'inherit',
    WebkitTapHighlightColor: 'transparent',
  }

  return (
    <div
      onClick={() => close(false)}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 300,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '1.2rem',
        backgroundColor: 'rgba(0,0,0,0.58)',
        WebkitBackdropFilter: 'blur(18px)',
        backdropFilter: 'blur(18px)',
      }}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="radius-dialog-title"
        aria-describedby={current.message ? 'radius-dialog-message' : undefined}
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: '340px',
          boxSizing: 'border-box',
          padding: '1.5rem 1.25rem 1.2rem',
          textAlign: 'center',
          backgroundColor: 'var(--glass-strong)',
          WebkitBackdropFilter: 'var(--blur-heavy)',
          backdropFilter: 'var(--blur-heavy)',
          border: '1px solid var(--glass-border)',
          borderRadius: '26px',
          boxShadow: '0 28px 70px rgba(0,0,0,0.55)',
          animation: 'radius-fade-scale 0.2s ease-out',
        }}
      >
        <div style={{ width: '52px', height: '52px', margin: '0 auto 0.9rem', borderRadius: '50%', backgroundColor: tint, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <Glyph danger={danger} notice={!isConfirm} color={glyphColor} />
        </div>
        <p id="radius-dialog-title" style={{ margin: 0, fontSize: '1.1rem', fontWeight: 700, color: text, lineHeight: 1.3 }}>
          {current.title}
        </p>
        {current.message && (
          <p id="radius-dialog-message" style={{ margin: '0.5rem 0 0', fontSize: '0.88rem', color: text, opacity: 0.68, lineHeight: 1.55 }}>
            {current.message}
          </p>
        )}
        <div style={{ display: 'flex', gap: '0.6rem', marginTop: '1.3rem' }}>
          {isConfirm && (
            <button
              type="button"
              ref={cancelRef}
              onClick={() => close(false)}
              style={{ ...buttonBase, backgroundColor: 'var(--fill)', border: '1px solid var(--glass-border)', color: text }}
            >
              {current.cancelText}
            </button>
          )}
          <button
            type="button"
            ref={okRef}
            onClick={() => close(true)}
            style={{
              ...buttonBase,
              backgroundColor: danger ? '#ef4444' : accent,
              backgroundImage: danger ? 'none' : 'linear-gradient(135deg, var(--accent), var(--accent2))',
              color: danger ? '#ffffff' : accentText,
            }}
          >
            {isConfirm ? current.confirmText : current.okText}
          </button>
        </div>
      </div>
    </div>
  )
}
