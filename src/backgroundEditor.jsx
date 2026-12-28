import { useEffect, useRef, useState } from 'react'
import { zoomLimits, placeImage } from './background.js'

const SHADE = 'linear-gradient(rgba(5,7,12,.68), rgba(5,7,12,.78))'

// The picture behind the app: its own fixed layer, sized to the largest screen height,
// so it does not zoom again when a page is long or the keyboard opens.
export function BackgroundLayer({ image }) {
  return <div aria-hidden="true" className="radius-bg-layer" style={{ backgroundImage: `${SHADE}, url("${image}")` }} />
}

// Lets the student drag, zoom and check the picture before it is saved.
export function BackgroundEditor({ file, c, onCancel, onSave }) {
  const [src, setSrc] = useState('')
  const [size, setSize] = useState(null)
  const [view, setView] = useState({ zoom: 1, x: 0, y: 0 })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const image = useRef(null)
  const pointers = useRef(new Map())
  // The frame has the same shape as the app on this device.
  const [frame] = useState(() => {
    const sw = Math.min(window.innerWidth || 360, 640)
    const sh = window.innerHeight || 720
    const k = Math.min(1, (sh - 250) / sh, (sw - 32) / sw)
    return { w: Math.round(sw * Math.max(0.3, k)), h: Math.round(sh * Math.max(0.3, k)) }
  })

  useEffect(() => {
    const url = URL.createObjectURL(file)
    setSrc(url)
    return () => URL.revokeObjectURL(url)
  }, [file])

  const move = (change) => setView((v) => {
    if (!size) return v
    const { zoom, x, y } = placeImage(size.w, size.h, frame.w, frame.h, { ...v, ...change(v) })
    return { zoom, x, y }
  })

  function onPointerDown(e) {
    e.currentTarget.setPointerCapture?.(e.pointerId)
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
  }
  function onPointerMove(e) {
    const before = pointers.current.get(e.pointerId)
    if (!before) return
    const now = { x: e.clientX, y: e.clientY }
    const other = [...pointers.current].find(([id]) => id !== e.pointerId)?.[1]
    pointers.current.set(e.pointerId, now)
    if (other) {
      const was = Math.hypot(before.x - other.x, before.y - other.y)
      const is = Math.hypot(now.x - other.x, now.y - other.y)
      if (was > 0) move((v) => ({ zoom: v.zoom * (is / was) }))
    } else {
      move((v) => ({ x: v.x + now.x - before.x, y: v.y + now.y - before.y }))
    }
  }
  const release = (e) => pointers.current.delete(e.pointerId)

  const placed = size ? placeImage(size.w, size.h, frame.w, frame.h, view) : null
  const limits = size ? zoomLimits(size.w, size.h, frame.w, frame.h) : { min: 1, max: 4 }

  function save() {
    if (!placed || busy) return
    setBusy(true)
    const fail = () => { setError('Could not prepare this picture. Try another one.'); setBusy(false) }
    try {
      const out = document.createElement('canvas')
      const k = 1440 / Math.max(frame.w, frame.h)
      out.width = Math.round(frame.w * k)
      out.height = Math.round(frame.h * k)
      const ctx = out.getContext('2d')
      ctx.fillStyle = '#06070a'
      ctx.fillRect(0, 0, out.width, out.height)
      ctx.drawImage(image.current, placed.left * k, placed.top * k, placed.w * k, placed.h * k)
      out.toBlob((blob) => (blob ? onSave(blob) : fail()), 'image/jpeg', 0.9)
    } catch { fail() }
  }

  const button = { flex: 1, padding: '.7rem .4rem', borderRadius: 12, border: `1px solid ${c.border}`, background: 'transparent', color: '#fff', fontWeight: 700, cursor: 'pointer' }
  return (
    <div role="dialog" aria-modal="true" aria-label="Adjust background picture" style={{ position: 'fixed', inset: 0, zIndex: 200, background: '#06070a', color: '#fff', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '.7rem', padding: '.8rem', overflowY: 'auto' }}>
      <p style={{ margin: 0, fontSize: '.85rem' }}>Drag to move. Pinch or use the slider to zoom.</p>
      <div data-testid="bg-frame" onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={release} onPointerCancel={release} style={{ position: 'relative', width: frame.w, height: frame.h, flexShrink: 0, overflow: 'hidden', borderRadius: 16, border: `2px solid ${c.accent}`, background: '#06070a', touchAction: 'none', cursor: 'grab' }}>
        {src && <img ref={image} src={src} alt="Background preview" draggable={false} onLoad={(e) => setSize({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })} onError={() => setError('This picture could not be opened. Try another one.')} style={{ position: 'absolute', maxWidth: 'none', ...(placed ? { left: placed.left, top: placed.top, width: placed.w, height: placed.h } : { opacity: 0 }) }} />}
        {/* A lighter version of the shade the app puts over the picture. */}
        <div style={{ position: 'absolute', inset: 0, backgroundImage: SHADE, opacity: 0.6, pointerEvents: 'none' }} />
      </div>
      <input type="range" aria-label="Zoom" min={limits.min} max={limits.max} step="0.01" value={view.zoom} onChange={(e) => { const zoom = Number(e.target.value); move(() => ({ zoom })) }} style={{ width: frame.w, accentColor: c.accent }} />
      {error && <p role="alert" style={{ margin: 0, fontSize: '.8rem', color: '#fca5a5' }}>{error}</p>}
      <div style={{ display: 'flex', gap: '.5rem', width: '100%', maxWidth: 360 }}>
        <button type="button" style={button} onClick={() => setView({ zoom: 1, x: 0, y: 0 })}>Fill screen</button>
        <button type="button" style={button} onClick={() => setView({ zoom: limits.min, x: 0, y: 0 })}>Whole picture</button>
      </div>
      <div style={{ display: 'flex', gap: '.5rem', width: '100%', maxWidth: 360 }}>
        <button type="button" style={button} onClick={onCancel}>Cancel</button>
        <button type="button" disabled={!placed || busy} style={{ ...button, border: 'none', background: c.accent, color: c.accentText }} onClick={save}>{busy ? 'Saving...' : 'Save background'}</button>
      </div>
    </div>
  )
}
