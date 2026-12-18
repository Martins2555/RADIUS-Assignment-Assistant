import { useEffect, useRef, useState } from 'react'

// A pop-up picker in the same glass style as the RADIUS dialogs (delete chat, RADIUS Plus).
// It replaces the phone's own <select> list, which looks like a plain Android menu.
//
//   <GlassSelect title="Answer length" value={v} options={[{ value, label }]} onChange={(v) => ...} c={c} />
//
// `c` is the palette object Settings already uses. Colours that matter for the glass come from the
// CSS variables the app sets, so it follows dark/light and the chosen accent colour by itself.

function readableOn(color) {
  const m = String(color || '').trim().match(/^#?([0-9a-f]{6})$/i)
  if (!m) return '#0b0b0f'
  const n = parseInt(m[1], 16)
  const lum = (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255
  return lum > 0.6 ? '#0b0b0f' : '#ffffff'
}

export function GlassSelect({ title, value, options, onChange, c }) {
  const [open, setOpen] = useState(false)
  const listRef = useRef(null)
  const current = options.find((o) => o.value === value) || options[0]

  useEffect(() => {
    if (!open) return undefined
    const onKey = (e) => {
      if (e.key === 'Escape') setOpen(false)
    }
    window.addEventListener('keydown', onKey)
    // Bring the chosen row into view when the list is long.
    const t = setTimeout(() => {
      const el = listRef.current && listRef.current.querySelector('[data-chosen="true"]')
      if (el && el.scrollIntoView) el.scrollIntoView({ block: 'center' })
    }, 30)
    return () => {
      window.removeEventListener('keydown', onKey)
      clearTimeout(t)
    }
  }, [open])

  const pick = (v) => {
    setOpen(false)
    if (v !== value) onChange(v)
  }

  let accentHex = ''
  try { accentHex = getComputedStyle(document.documentElement).getPropertyValue('--accent') } catch (e) { /* default below */ }
  const accentText = readableOn(accentHex)

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        style={{
          width: '100%',
          padding: '0.8rem 0.95rem',
          borderRadius: '14px',
          border: `1.5px solid ${c.border}`,
          backgroundColor: c.surfaceAlt,
          color: c.text,
          fontSize: '0.9rem',
          fontWeight: 600,
          fontFamily: 'inherit',
          textAlign: 'left',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '0.6rem',
          cursor: 'pointer',
          WebkitTapHighlightColor: 'transparent',
        }}
      >
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{current ? current.label : ''}</span>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={c.subtext} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0 }}>
          <path d="M6 9l6 6 6-6" />
        </svg>
      </button>

      {open && (
        <div
          onClick={() => setOpen(false)}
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
            role="dialog"
            aria-modal="true"
            aria-label={title}
            onClick={(e) => e.stopPropagation()}
            style={{
              width: '100%',
              maxWidth: '340px',
              maxHeight: '78vh',
              boxSizing: 'border-box',
              display: 'flex',
              flexDirection: 'column',
              padding: '1.2rem 0.9rem 0.9rem',
              backgroundColor: 'var(--glass-strong)',
              WebkitBackdropFilter: 'var(--blur-heavy)',
              backdropFilter: 'var(--blur-heavy)',
              border: '1px solid var(--glass-border)',
              borderRadius: '26px',
              boxShadow: '0 28px 70px rgba(0,0,0,0.55)',
              animation: 'radius-fade-scale 0.2s ease-out',
            }}
          >
            <p style={{ margin: '0 0 0.7rem', textAlign: 'center', fontSize: '1.05rem', fontWeight: 700, color: 'var(--text)' }}>{title}</p>
            <div ref={listRef} style={{ overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '0.35rem', WebkitOverflowScrolling: 'touch' }}>
              {options.map((o) => {
                const chosen = o.value === value
                return (
                  <button
                    key={o.value}
                    type="button"
                    data-chosen={chosen ? 'true' : 'false'}
                    onClick={() => pick(o.value)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '0.7rem',
                      width: '100%',
                      minHeight: '50px',
                      padding: '0.7rem 0.95rem',
                      borderRadius: '16px',
                      border: chosen ? '1px solid var(--accent)' : '1px solid transparent',
                      backgroundColor: chosen ? 'var(--accent-soft)' : 'var(--fill)',
                      color: 'var(--text)',
                      fontSize: '0.95rem',
                      fontWeight: chosen ? 700 : 500,
                      fontFamily: 'inherit',
                      textAlign: 'left',
                      cursor: 'pointer',
                      WebkitTapHighlightColor: 'transparent',
                    }}
                  >
                    <span>{o.label}</span>
                    <span
                      aria-hidden="true"
                      style={{
                        width: '22px',
                        height: '22px',
                        borderRadius: '50%',
                        flexShrink: 0,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        border: chosen ? 'none' : '2px solid var(--glass-border)',
                        backgroundColor: chosen ? 'var(--accent)' : 'transparent',
                        backgroundImage: chosen ? 'linear-gradient(135deg, var(--accent), var(--accent2))' : 'none',
                      }}
                    >
                      {chosen && (
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke={accentText} strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M5 12.5l4.5 4.5L19 7.5" />
                        </svg>
                      )}
                    </span>
                  </button>
                )
              })}
            </div>
          </div>
        </div>
      )}
    </>
  )
}
