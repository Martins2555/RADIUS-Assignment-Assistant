import { getPalette } from './theme.js'
import { useState } from 'react'
import { useModalDialog } from './a11y.js'

export function NicknamePrompt({ theme, accentColor, onSave, onSkip }) {
  const c = getPalette(theme, accentColor)
  const [value, setValue] = useState('')
  const dialogRef = useModalDialog(true, onSkip, {})

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(0,0,0,0.5)', WebkitBackdropFilter: 'blur(16px)', backdropFilter: 'blur(16px)',
        zIndex: 90,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '1.2rem',
      }}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="radius-nickname-title"
        style={{ backgroundColor: 'var(--glass-strong)', WebkitBackdropFilter: 'var(--blur-heavy)', backdropFilter: 'var(--blur-heavy)', border: '1px solid var(--glass-border)', borderRadius: '22px', padding: '1.4rem', maxWidth: '340px', width: '100%' }}
      >
        <p id="radius-nickname-title" style={{ fontSize: '1.05rem', fontWeight: 'bold', color: c.text, margin: '0 0 0.4rem' }}>What should I call you?</p>
        <p style={{ fontSize: '0.85rem', color: c.subtext, margin: '0 0 1rem' }}>
          RADIUS will use this to address you, instead of your email.
        </p>
        <input
          autoFocus
          aria-label="Nickname"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="e.g. Martins"
          style={{
            width: '100%',
            boxSizing: 'border-box',
            padding: '0.7rem 0.9rem',
            borderRadius: '10px',
            border: `1px solid ${c.border}`,
            backgroundColor: c.bg,
            color: c.text,
            fontSize: '0.95rem',
            marginBottom: '1rem',
            outline: 'none',
          }}
        />
        <div style={{ display: 'flex', gap: '0.6rem' }}>
          <button
            onClick={onSkip}
            style={{ flex: 1, padding: '0.7rem', borderRadius: '10px', border: `1px solid ${c.border}`, backgroundColor: 'transparent', color: c.subtext, cursor: 'pointer', fontSize: '0.9rem' }}
          >
            Skip for now
          </button>
          <button
            onClick={() => value.trim() && onSave(value.trim())}
            style={{ flex: 1, padding: '0.7rem', borderRadius: '10px', border: 'none', backgroundColor: c.accent, backgroundImage: c.accentGrad, color: c.accentText, fontWeight: 'bold', cursor: 'pointer', fontSize: '0.9rem' }}
          >
            Save
          </button>
        </div>
      </div>
    </div>
  )
}
