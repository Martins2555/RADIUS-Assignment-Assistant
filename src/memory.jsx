import { useEffect, useState } from 'react'
import { supabase } from './supabaseClient'
import { styles } from './styles.js'
import { askConfirm, showNotice } from './dialogs.jsx'
import { useModalDialog } from './a11y.js'

// Only messages that sound like they are about the student are worth checking.
const ABOUT_ME = /\b(i am|i'm|im|my|call me|remember|forget|i study|i'm studying|i prefer|i like|i want you to|i have (an?|my) (exam|test))\b/i

export function learnFromMessage(text, accessToken) {
  if (!text || !ABOUT_ME.test(text.replace(/’/g, "'"))) return
  fetch('/api/memory', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify({ text: text.slice(0, 1200) }),
  }).catch(() => {})
}

// Settings: a compact "Memory" row. Tapping it opens a pop-up where the student can see, add,
// delete or switch off what RADIUS remembers (the list scrolls when it grows long).
export function MemoryCard({ c, session, planInfo, onUpgrade }) {
  const [notes, setNotes] = useState([])
  const [enabled, setEnabled] = useState(true)
  const [draft, setDraft] = useState('')
  const [status, setStatus] = useState('loading')
  const [open, setOpen] = useState(false)
  const dialogRef = useModalDialog(open, () => setOpen(false), {})
  const plus = planInfo?.plan === 'plus'
  const maxEntries = plus ? 30 : 5
  const maxChars = plus ? 150 : 100

  useEffect(() => {
    supabase.from('user_memory').select('notes, enabled').eq('user_id', session.user.id).maybeSingle()
      .then(({ data, error }) => {
        if (error) return setStatus('unavailable')
        setNotes(Array.isArray(data?.notes) ? data.notes : [])
        setEnabled(data?.enabled !== false)
        setStatus('ready')
      })
  }, [])

  const save = async (nextNotes, nextEnabled) => {
    const before = [notes, enabled]
    setNotes(nextNotes)
    setEnabled(nextEnabled)
    const { error } = await supabase.from('user_memory').upsert({ user_id: session.user.id, notes: nextNotes, enabled: nextEnabled, updated_at: new Date().toISOString() })
    if (error) {
      setNotes(before[0])
      setEnabled(before[1])
      showNotice({ title: 'Could not save that change', message: 'Please check your connection and try again.' })
    }
  }

  const add = () => {
    const note = draft.trim().slice(0, maxChars)
    if (!note) return
    if (!plus && notes.length >= maxEntries) { onUpgrade?.(); return }
    setDraft('')
    save([...notes, note].slice(0, maxEntries), enabled)
  }

  const small = { ...styles.chipBtn, padding: '0.3rem 0.7rem', fontSize: '0.74rem', borderColor: c.border, color: c.text, flexShrink: 0 }
  const ready = status === 'ready'
  const summary = status === 'unavailable'
    ? 'Memory is not set up yet.'
    : !ready ? 'Loading...' : notes.length === 0 ? 'Nothing saved yet' : `${notes.length} saved ${notes.length === 1 ? 'note' : 'notes'}`

  return (
    <>
      <div
        role="button"
        tabIndex={0}
        aria-haspopup="dialog"
        aria-label="Open Memory settings"
        onClick={() => status !== 'unavailable' && setOpen(true)}
        onKeyDown={(e) => { if ((e.key === 'Enter' || e.key === ' ') && status !== 'unavailable') { e.preventDefault(); setOpen(true) } }}
        style={{ backgroundColor: 'var(--glass)', border: '1px solid var(--glass-border)', borderRadius: '20px', padding: '1.2rem', marginBottom: '1rem', cursor: status === 'unavailable' ? 'default' : 'pointer' }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.6rem' }}>
          <p style={{ color: c.subtext, fontSize: '0.78rem', fontWeight: 'bold', letterSpacing: '0.04em', margin: 0 }}>MEMORY</p>
          {ready && (
            <span style={enabled ? { ...small, borderColor: c.accent, color: c.accent } : small}>{enabled ? 'On' : 'Off'}</span>
          )}
        </div>
        <p style={{ color: c.subtext, fontSize: '0.8rem', lineHeight: 1.5, margin: '0.5rem 0 0' }}>
          What RADIUS remembers about you, so you do not have to repeat yourself.
        </p>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '0.7rem', fontSize: '0.85rem', fontWeight: 600, color: c.text }}>
          <span>{summary}</span>
          {status !== 'unavailable' && <span style={{ color: c.subtext, fontSize: '1.3rem', lineHeight: 1 }}>{'\u203A'}</span>}
        </div>
      </div>

      {open && (
        <div
          onClick={() => setOpen(false)}
          style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(0,0,0,0.5)', WebkitBackdropFilter: 'blur(16px)', backdropFilter: 'blur(16px)', zIndex: 200, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1.2rem' }}
        >
          <div
            ref={dialogRef}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-label="Memory"
            onClick={(e) => e.stopPropagation()}
            style={{ backgroundColor: 'var(--glass-strong)', WebkitBackdropFilter: 'var(--blur-heavy)', backdropFilter: 'var(--blur-heavy)', border: '1px solid var(--glass-border)', borderRadius: '22px', padding: '1.2rem', maxWidth: '420px', width: '100%', maxHeight: '82vh', display: 'flex', flexDirection: 'column', boxSizing: 'border-box', color: c.text }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.6rem', flexShrink: 0 }}>
              <p style={{ fontSize: '1.05rem', fontWeight: 'bold', margin: 0 }}>Memory</p>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <button type="button" aria-label={enabled ? 'Turn memory off' : 'Turn memory on'} aria-pressed={enabled} style={enabled ? { ...small, borderColor: c.accent, color: c.accent } : small} onClick={() => save(notes, !enabled)}>
                  {enabled ? 'On' : 'Off'}
                </button>
                <button type="button" aria-label="Close memory settings" style={small} onClick={() => setOpen(false)}>{'\u2715'}</button>
              </div>
            </div>
            <p style={{ color: c.subtext, fontSize: '0.8rem', lineHeight: 1.5, margin: '0.5rem 0 0.8rem', flexShrink: 0 }}>
              What RADIUS has learned about you, so you do not have to repeat it. {notes.length}/{maxEntries} entries used; up to {maxChars} characters each. It can also see the titles of your recent chats.
            </p>

            <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', WebkitOverflowScrolling: 'touch', paddingRight: '0.2rem' }}>
              {notes.map((note, i) => (
                <div key={i} style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', marginBottom: '0.5rem' }}>
                  <span style={{ width: '1.5rem', flexShrink: 0, color: c.subtext, fontSize: '0.75rem', fontVariantNumeric: 'tabular-nums' }}>{i + 1}.</span>
                  <span style={{ flex: 1, fontSize: '0.85rem', wordBreak: 'break-word' }}>{note}</span>
                  <button type="button" aria-label={`Delete memory: ${note}`} style={small} onClick={() => save(notes.filter((_, j) => j !== i), enabled)}>{'\u2715'}</button>
                </div>
              ))}
              {notes.length === 0 && <p style={{ color: c.subtext, fontSize: '0.82rem', margin: '0 0 0.6rem' }}>Nothing saved yet.</p>}
            </div>

            <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.8rem', flexShrink: 0 }}>
              <input aria-label="New memory note" value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') add() }} placeholder={notes.length >= maxEntries && !plus ? 'Upgrade for more memory entries' : 'e.g. I study Mechanical Engineering'} maxLength={maxChars}
                style={{ flex: 1, minWidth: 0, padding: '0.55rem 0.8rem', borderRadius: '12px', border: `1px solid ${c.border}`, background: 'transparent', color: c.text, fontSize: '0.85rem' }} />
              <button type="button" style={small} onClick={add}>Add</button>
            </div>
            {notes.length > 0 && (
              <button type="button" style={{ ...small, marginTop: '0.8rem', color: '#ef4444', alignSelf: 'flex-start' }} onClick={async () => { if (await askConfirm({ title: 'Delete your memory?', message: 'RADIUS will forget everything it has noted about you. This cannot be undone.', confirmText: 'Delete all', danger: true })) save([], enabled) }}>
                Clear all
              </button>
            )}
          </div>
        </div>
      )}
    </>
  )
}
