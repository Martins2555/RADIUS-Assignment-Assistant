import { useEffect, useState } from 'react'
import { supabase } from './supabaseClient'
import { styles } from './styles.js'
import { askConfirm, showNotice } from './dialogs.jsx'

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

// Settings card: see, add, delete or switch off what RADIUS remembers.
export function MemoryCard({ c, session }) {
  const [notes, setNotes] = useState([])
  const [enabled, setEnabled] = useState(true)
  const [draft, setDraft] = useState('')
  const [status, setStatus] = useState('loading')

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
    const note = draft.trim().slice(0, 160)
    if (!note) return
    setDraft('')
    save([...notes, note].slice(-30), enabled)
  }

  const small = { ...styles.chipBtn, padding: '0.3rem 0.7rem', fontSize: '0.74rem', borderColor: c.border, color: c.text, flexShrink: 0 }

  return (
    <div style={{ backgroundColor: 'var(--glass)', border: '1px solid var(--glass-border)', borderRadius: '20px', padding: '1.2rem', marginBottom: '1rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.6rem' }}>
        <p style={{ color: c.subtext, fontSize: '0.78rem', fontWeight: 'bold', letterSpacing: '0.04em', margin: 0 }}>MEMORY</p>
        {status === 'ready' && (
          <button type="button" style={enabled ? { ...small, borderColor: c.accent, color: c.accent } : small} onClick={() => save(notes, !enabled)}>
            {enabled ? 'On' : 'Off'}
          </button>
        )}
      </div>
      <p style={{ color: c.subtext, fontSize: '0.8rem', lineHeight: 1.5, margin: '0.5rem 0 0.8rem' }}>
        {status === 'unavailable'
          ? 'Memory is not set up yet.'
          : 'What RADIUS has learned about you, so you do not have to repeat it. It can also see the titles of your recent chats.'}
      </p>
      {status === 'ready' && (
        <>
          {notes.map((note, i) => (
            <div key={i} style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', marginBottom: '0.5rem' }}>
              <span style={{ flex: 1, fontSize: '0.85rem', wordBreak: 'break-word' }}>{note}</span>
              <button type="button" aria-label="Delete this memory" style={small} onClick={() => save(notes.filter((_, j) => j !== i), enabled)}>✕</button>
            </div>
          ))}
          {notes.length === 0 && <p style={{ color: c.subtext, fontSize: '0.82rem', margin: '0 0 0.6rem' }}>Nothing saved yet.</p>}
          <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.6rem' }}>
            <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="e.g. I study Mechanical Engineering" maxLength={160}
              style={{ flex: 1, minWidth: 0, padding: '0.55rem 0.8rem', borderRadius: '12px', border: `1px solid ${c.border}`, background: 'transparent', color: c.text, fontSize: '0.85rem' }} />
            <button type="button" style={small} onClick={add}>Add</button>
          </div>
          {notes.length > 0 && (
            <button type="button" style={{ ...small, marginTop: '0.8rem', color: '#ef4444' }} onClick={async () => { if (await askConfirm({ title: 'Delete your memory?', message: 'RADIUS will forget everything it has noted about you. This cannot be undone.', confirmText: 'Delete all', danger: true })) save([], enabled) }}>
              Clear all
            </button>
          )}
        </>
      )}
    </div>
  )
}
