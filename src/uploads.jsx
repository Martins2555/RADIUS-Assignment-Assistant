// My Uploads: files a student chose to keep, so they can attach them again without
// opening the phone's gallery.
import { useEffect, useState } from 'react'
import { supabase } from './supabaseClient'
import { styles } from './styles.js'
import { askConfirm } from './dialogs.jsx'

const BUCKET = 'assignment-images'

export async function saveUpload(userId, file) {
  const ext = file.mimeType === 'application/pdf' ? 'pdf' : file.mimeType === 'application/vnd.openxmlformats-officedocument.presentationml.presentation' ? 'pptx' : (file.mimeType.split('/')[1] || 'dat')
  // Kept directly in the student's folder, so deleting the account removes it too.
  const path = `${userId}/saved-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`
  const blob = await (await fetch(`data:${file.mimeType};base64,${file.base64}`)).blob()
  const { error: uploadError } = await supabase.storage.from(BUCKET).upload(path, blob, { contentType: file.mimeType })
  if (uploadError) throw new Error(uploadError.message)
  const name = file.name || `Photo ${new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}`
  const { data, error } = await supabase.from('saved_files').insert({ user_id: userId, name, mime_type: file.mimeType, storage_path: path }).select('id').single()
  if (error) {
    await supabase.storage.from(BUCKET).remove([path])
    throw new Error(error.message)
  }
  return { id: data.id, path }
}

export async function listUploads(limit = 60) {
  const { data, error } = await supabase.from('saved_files').select('id, name, mime_type, storage_path').order('created_at', { ascending: false }).limit(limit)
  if (error) throw new Error(error.message)
  if (!data.length) return []
  const { data: links } = await supabase.storage.from(BUCKET).createSignedUrls(data.map((f) => f.storage_path), 3600)
  return data.map((f, i) => ({ ...f, url: links?.[i]?.signedUrl || null }))
}

// Turns a saved file into an attachment WITHOUT downloading it: the copy already in storage is used
// as it is, so picking is instant and sending needs no second upload (App.jsx reads savedPath).
export async function uploadToAttachment(item) {
  const isImage = item.mime_type.startsWith('image/')
  return { savedPath: item.storage_path, mimeType: item.mime_type, preview: isImage ? item.url || null : null, name: item.name, savedId: item.id }
}

async function deleteUpload(item) {
  const { error } = await supabase.from('saved_files').delete().eq('id', item.id)
  if (error) throw new Error(error.message)
  // Chats that used this file link to the same copy, so it is only removed when no chat uses it.
  const key = String(item.storage_path || '').split('/').pop()
  if (!key) return
  const { data: used, error: usedError } = await supabase.from('messages').select('id').ilike('content', `%${key}%`).limit(1)
  if (usedError || (used && used.length)) return
  await supabase.storage.from(BUCKET).remove([item.storage_path])
}

function Thumb({ item, c, size }) {
  const box = { width: size, height: size, borderRadius: '10px', border: `1px solid ${c.border}`, objectFit: 'cover', display: 'block' }
  if (item.mime_type.startsWith('image/') && item.url) return <img src={item.url} alt={item.name} style={box} />
  return (
    <div style={{ ...box, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '0.6rem', color: c.subtext, padding: '4px', overflow: 'hidden', wordBreak: 'break-all', boxSizing: 'border-box' }}>
      {item.name}
    </div>
  )
}

// The latest saved files, shown right inside the + menu. One tap attaches.
export function RecentUploads({ c, onPick }) {
  const [items, setItems] = useState([])
  useEffect(() => { listUploads(4).then(setItems).catch(() => {}) }, [])
  if (!items.length) return null
  return (
    <div style={{ display: 'flex', gap: '0.4rem', padding: '0.3rem 0.3rem 0.5rem' }}>
      {items.map((item) => (
        <button key={item.id} type="button" onClick={() => onPick([item])} aria-label={`Attach ${item.name}`} style={{ padding: 0, border: 'none', background: 'none', cursor: 'pointer' }}>
          <Thumb item={item} c={c} size="44px" />
        </button>
      ))}
    </div>
  )
}

export function UploadsPicker({ c, onPick, onClose }) {
  const [items, setItems] = useState(null)
  const [chosen, setChosen] = useState([])
  const [error, setError] = useState('')

  useEffect(() => {
    listUploads().then(setItems).catch(() => { setItems([]); setError('Could not load your uploads.') })
  }, [])

  const toggle = (id) => setChosen((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))

  const remove = async (item) => {
    if (!(await askConfirm({ title: 'Remove this file?', message: `"${item.name}" will be removed from My Uploads.`, confirmText: 'Remove', danger: true }))) return
    try {
      await deleteUpload(item)
      setItems((prev) => prev.filter((x) => x.id !== item.id))
      setChosen((prev) => prev.filter((x) => x !== item.id))
    } catch (e) {
      setError('Could not remove that file.')
    }
  }

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 80, backgroundColor: c.bg, backgroundImage: c.bgGlow, color: c.text, overflowY: 'auto', padding: '1.2rem' }}>
      <div style={{ maxWidth: '640px', margin: '0 auto' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
          <span className="radius-display" style={{ fontWeight: 700, fontSize: '1.1rem' }}>My Uploads</span>
          <button type="button" onClick={onClose} style={{ ...styles.chipBtn, borderColor: c.border, color: c.text }}>Close</button>
        </div>
        {error && <p style={{ color: 'var(--warn, #fbbf24)', fontSize: '0.85rem' }}>{error}</p>}
        {items === null && <p style={{ color: c.subtext }}>Loading...</p>}
        {items && items.length === 0 && !error && (
          <p style={{ color: c.subtext, fontSize: '0.88rem', lineHeight: 1.6 }}>
            Nothing saved yet. Attach a photo or file, then tap <b>Save</b> under it to keep it here.
          </p>
        )}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(96px, 1fr))', gap: '0.7rem', paddingBottom: '5rem' }}>
          {(items || []).map((item) => (
            <div key={item.id} style={{ position: 'relative' }}>
              <button type="button" onClick={() => toggle(item.id)} aria-pressed={chosen.includes(item.id)}
                style={{ padding: '3px', width: '100%', background: 'none', cursor: 'pointer', borderRadius: '14px', border: `2px solid ${chosen.includes(item.id) ? c.accent : 'transparent'}` }}>
                <div style={{ aspectRatio: '1 / 1' }}><Thumb item={item} c={c} size="100%" /></div>
              </button>
              <button type="button" onClick={() => remove(item)} aria-label={`Remove ${item.name}`}
                style={{ position: 'absolute', top: 0, right: 0, width: '22px', height: '22px', borderRadius: '50%', border: 'none', backgroundColor: '#ef4444', color: '#fff', fontSize: '0.7rem', cursor: 'pointer' }}>✕</button>
            </div>
          ))}
        </div>
        {chosen.length > 0 && (
          <button type="button" onClick={() => onPick(items.filter((x) => chosen.includes(x.id)))}
            style={{ position: 'fixed', left: '1.2rem', right: '1.2rem', bottom: '1.2rem', maxWidth: '600px', margin: '0 auto', padding: '0.85rem', borderRadius: '14px', border: 'none', backgroundColor: c.accent, backgroundImage: c.accentGrad, color: c.accentText, fontWeight: 700, cursor: 'pointer' }}>
            Attach {chosen.length}
          </button>
        )}
      </div>
    </div>
  )
}
