import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { renderDiagram, prepareFreeSvg, inferType, DIAGRAM_TYPES, getCountryMapViewport, mapCountryStats } from './diagrams.js'
import { mapNameKey, countryMatches } from './mapRegions.js'
import { needsAdmin1 } from './diagramMaps.js'
import { renderGraph } from './graphs.js'
import { parseLoose } from './jsonLoose.js'
import { canonicalizeDrawings, normalizeSpec } from './drawingExtract.js'
import { CodeBlock } from './codeBlock.jsx'

// Fenced code blocks in a reply (```diagram, ```graph, ```svg) are drawn by
// these components instead of being shown as code.

export const DIAGRAM_FENCE_RE = /```(?:diagram|graph|svg)[^\n]*\n[\s\S]*?(?:```|$)/g


// Puts any drawing the AI wrote (fenced or not, pretty-printed or not) into one
// clean block that is always drawn. The same code runs on the server.
export function normalizeDrawings(text) {
  return canonicalizeDrawings(text)
}

// For copy / share / history: replace each drawing with a short note.
export function stripDiagrams(text, note = '[Diagram]') {
  return String(text || '').replace(DIAGRAM_FENCE_RE, note).replace(/\n{3,}/g, '\n\n')
}

function paletteFrom(c) {
  return { text: c.text, sub: c.subtext, accent: c.accent, bg: c.surfaceAlt, grid: c.border }
}

function looksIncomplete(kind, source) {
  const t = source.trim()
  if (kind === 'svg') return !/<\/svg>\s*$/i.test(t)
  return !t.endsWith('}')
}

// Downloads use a clean white page with dark ink, so the picture is easy to
// read, print or paste into an assignment whatever theme the app is in.
const EXPORT_PAL = { text: '#111827', sub: '#4b5563', accent: '#16a34a', bg: '#ffffff', grid: '#d1d5db' }

// The drawing as a standalone SVG file at a given pixel scale, on a white page.
function exportSvg(out, scale) {
  const w = Math.round(out.width * scale)
  const h = Math.round(out.height * scale)
  let s = String(out.svg)
  const root = /<svg[^>]*>/.exec(s)
  if (!root) throw new Error('no drawing')
  let tag = root[0].replace(/\swidth="[^"]*"/, '').replace(/\sheight="[^"]*"/, '').replace('<svg', `<svg width="${w}" height="${h}"`)
  if (!/\sxmlns=/.test(tag)) tag = tag.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"')
  s = s.replace(root[0], tag + '<rect width="100%" height="100%" fill="#ffffff"/>')
  return s
}

async function toImageBlob(out, format, scale) {
  const w = Math.round(out.width * scale)
  const h = Math.round(out.height * scale)
  const url = URL.createObjectURL(new Blob([exportSvg(out, scale)], { type: 'image/svg+xml;charset=utf-8' }))
  try {
    const img = await new Promise((resolve, reject) => {
      const im = new Image()
      im.onload = () => resolve(im)
      im.onerror = () => reject(new Error('image'))
      im.src = url
    })
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, w, h)
    ctx.drawImage(img, 0, 0, w, h)
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, format === 'jpg' ? 'image/jpeg' : 'image/png', 0.95))
    if (!blob) throw new Error('no image')
    return blob
  } finally {
    URL.revokeObjectURL(url)
  }
}

function saveBlob(blob, filename) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 4000)
}

function Frame({ c, children }) {
  return (
    <div data-noswipe="true" style={{ margin: '0.55rem 0 0.7rem', borderRadius: '14px', border: `1px solid ${c.border}`, backgroundColor: c.surfaceAlt, overflow: 'hidden' }}>
      {children}
    </div>
  )
}

function Note({ c, text }) {
  return <Frame c={c}><div style={{ padding: '0.9rem 1rem', fontSize: '0.84rem', color: c.subtext }}>{text}</div></Frame>
}

function Bar({ c, children, status }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', padding: '0.35rem 0.6rem 0.55rem', flexWrap: 'wrap' }}>
      {children}
      {status ? <span style={{ fontSize: '0.74rem', color: c.subtext }}>{status}</span> : null}
    </div>
  )
}

function SmallBtn({ c, onClick, active, children, label }) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      style={{ padding: '0.32rem 0.75rem', borderRadius: '16px', border: `1.5px solid ${active ? c.accent : c.border}`, backgroundColor: active ? c.accentSoft : 'transparent', color: c.text, fontSize: '0.76rem', fontWeight: 700, cursor: 'pointer', minWidth: '34px' }}
    >
      {children}
    </button>
  )
}

// "Download" opens a small choice of file types. getOut() draws the picture
// again in the printable colours and returns { svg, width, height }.
function DownloadControl({ c, name, getOut }) {
  const [open, setOpen] = useState(false)
  const [status, setStatus] = useState('')
  const timer = useRef(null)
  useEffect(() => () => clearTimeout(timer.current), [])
  const run = async (format) => {
    setStatus('Preparing...')
    try {
      const out = getOut()
      const file = `${name}-${new Date().toISOString().slice(0, 10)}.${format}`
      const blob = format === 'svg'
        ? new Blob([exportSvg(out, 1)], { type: 'image/svg+xml' })
        : await toImageBlob(out, format, Math.max(2, Math.min(4, 1800 / out.width)))
      saveBlob(blob, file)
      setStatus(`Downloaded ${format.toUpperCase()}`)
      setOpen(false)
    } catch (e) {
      setStatus('Please try again')
    }
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setStatus(''), 2500)
  }
  return (
    <>
      <SmallBtn c={c} active={open} label="Download this picture" onClick={() => setOpen((v) => !v)}>Download</SmallBtn>
      {open && ['png', 'jpg', 'svg'].map((f) => <SmallBtn key={f} c={c} label={`Download as ${f.toUpperCase()}`} onClick={() => run(f)}>{f.toUpperCase()}</SmallBtn>)}
      {status ? <span style={{ fontSize: '0.74rem', color: c.subtext }}>{status}</span> : null}
    </>
  )
}

function DiagramView({ out, c, name, print, getOut }) {
  return (
    <Frame c={c}>
      <div style={{ padding: '0.6rem 0.4rem 0' }} dangerouslySetInnerHTML={{ __html: out.svg }} />
      {!print && (
        <Bar c={c}>
          <DownloadControl c={c} name={name} getOut={getOut} />
        </Bar>
      )}
    </Frame>
  )
}

function GraphView({ spec, c, print }) {
  const pal = useMemo(() => paletteFrom(c), [c.text, c.subtext, c.accent, c.surfaceAlt, c.border])
  const [view, setView] = useState(null)
  const [explore, setExplore] = useState(false)
  const boxRef = useRef(null)
  const viewRef = useRef(null)
  const ptrs = useRef(new Map())
  const pinch = useRef(0)

  const out = useMemo(() => {
    try { return { ok: renderGraph(spec, pal, view) } } catch (e) { return { err: e.message } }
  }, [spec, pal, view])
  viewRef.current = out.ok ? out.ok.view : null
  const geom = out.ok

  const zoomAt = (factor, fx = 0.5, fy = 0.5) => {
    const v = viewRef.current
    if (!v) return
    const rx = v.xmax - v.xmin
    const ry = v.ymax - v.ymin
    const x0 = v.xmin + fx * rx
    const y0 = v.ymax - fy * ry
    const nrx = rx * factor
    const nry = ry * factor
    const ymax = y0 + fy * nry
    setView({ xmin: x0 - fx * nrx, xmax: x0 - fx * nrx + nrx, ymax, ymin: ymax - nry })
  }

  // Mouse wheel zoom needs a non-passive listener to stop the page scrolling.
  useEffect(() => {
    const el = boxRef.current
    if (!el || !explore) return undefined
    const onWheel = (e) => {
      e.preventDefault()
      const r = el.getBoundingClientRect()
      const g = viewRef.current && geom
      if (!g) return
      const sc = r.width / g.width
      const fx = Math.min(1, Math.max(0, ((e.clientX - r.left) / sc - g.plot.x) / g.plot.w))
      const fy = Math.min(1, Math.max(0, ((e.clientY - r.top) / sc - g.plot.y) / g.plot.h))
      zoomAt(Math.exp(e.deltaY * 0.0015), fx, fy)
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [explore, geom && geom.width])

  const onDown = (e) => {
    if (!explore) return
    ptrs.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    try { e.currentTarget.setPointerCapture(e.pointerId) } catch (err) { /* ignore */ }
    if (ptrs.current.size === 2) {
      const [a, b] = Array.from(ptrs.current.values())
      pinch.current = Math.hypot(a.x - b.x, a.y - b.y)
    }
  }
  const onMove = (e) => {
    if (!explore || !ptrs.current.has(e.pointerId) || !geom) return
    const prev = ptrs.current.get(e.pointerId)
    const r = boxRef.current.getBoundingClientRect()
    const sc = r.width / geom.width
    ptrs.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (ptrs.current.size >= 2) {
      const [a, b] = Array.from(ptrs.current.values())
      const dist = Math.hypot(a.x - b.x, a.y - b.y)
      if (pinch.current > 0 && dist > 0) {
        const mx = (a.x + b.x) / 2
        const my = (a.y + b.y) / 2
        const fx = Math.min(1, Math.max(0, ((mx - r.left) / sc - geom.plot.x) / geom.plot.w))
        const fy = Math.min(1, Math.max(0, ((my - r.top) / sc - geom.plot.y) / geom.plot.h))
        zoomAt(pinch.current / dist, fx, fy)
      }
      pinch.current = dist
      return
    }
    const v = viewRef.current
    const dx = ((e.clientX - prev.x) / sc / geom.plot.w) * (v.xmax - v.xmin)
    const dy = ((e.clientY - prev.y) / sc / geom.plot.h) * (v.ymax - v.ymin)
    setView({ xmin: v.xmin - dx, xmax: v.xmax - dx, ymin: v.ymin + dy, ymax: v.ymax + dy })
  }
  const onUp = (e) => {
    ptrs.current.delete(e.pointerId)
    pinch.current = 0
  }

  if (out.err) return null
  return (
    <Frame c={c}>
      <div
        ref={boxRef}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        style={{ padding: '0.6rem 0.4rem 0', touchAction: explore ? 'none' : 'auto', cursor: explore ? 'grab' : 'default', userSelect: 'none' }}
        dangerouslySetInnerHTML={{ __html: out.ok.svg }}
      />
      {out.ok.caption && <div style={{ padding: '0.15rem 0.8rem 0.55rem', fontSize: '0.74rem', lineHeight: 1.45, color: c.subtext }}>{out.ok.caption}</div>}
      {!print && <Bar c={c} status={explore ? 'Drag to move, pinch to zoom' : ''}>
        <SmallBtn c={c} active={explore} onClick={() => setExplore((v) => !v)}>{explore ? 'Done' : 'Explore'}</SmallBtn>
        {explore && <SmallBtn c={c} label="Zoom in" onClick={() => zoomAt(0.7)}>+</SmallBtn>}
        {explore && <SmallBtn c={c} label="Zoom out" onClick={() => zoomAt(1 / 0.7)}>{'\u2212'}</SmallBtn>}
        {explore && view && <SmallBtn c={c} onClick={() => setView(null)}>Reset</SmallBtn>}
        <DownloadControl c={c} name="radius-graph" getOut={() => renderGraph(spec, EXPORT_PAL, view)} />
      </Bar>}
      {out.ok.notes.length > 0 && <div style={{ padding: '0 0.8rem 0.6rem', fontSize: '0.74rem', color: c.subtext }}>Not drawn: {out.ok.notes.slice(0, 4).join(' ')}</div>}
    </Frame>
  )
}

// Reads and draws one block. partial: also repair a block that was cut off.
function build(kind, source, pal, partial, countryOutlines) {
  if (kind === 'svg') {
    try { return { svg: prepareFreeSvg(source, pal), free: true } } catch (e) { return { err: e.message || 'error' } }
  }
  try {
    const spec = normalizeSpec(parseLoose(source, partial ? { partial: true } : undefined))
    const isGraph = kind === 'graph' || inferType(spec) === 'graph' || (spec && !spec.type && spec.points && !spec.parts)
    if (isGraph) {
      renderGraph(spec, pal) // throws when there is nothing to plot
      return { graph: spec }
    }
    return { diagram: renderDiagram(spec, pal, { countryOutlines }), spec }
  } catch (e) {
    return { err: e.message || 'error' }
  }
}

// One drawing from a fenced block. kind: 'diagram' | 'graph' | 'svg' | 'json'
// The student never sees an error here: a drawing is either shown, or (while
// the reply is still arriving) a short "Drawing..." card, or nothing at all.
let admin1IndexPromise
const fetchJson = (url) => (typeof fetch === 'function'
  ? fetch(url)
  : Promise.reject(new Error('fetch unavailable')))
const loadAdmin1Index = () => {
  if (!admin1IndexPromise) admin1IndexPromise = fetchJson(`${import.meta.env.BASE_URL}admin1/index.json`).then((r) => {
    if (!r.ok) throw new Error('Admin-1 index unavailable')
    return r.json()
  }).catch((e) => { admin1IndexPromise = undefined; throw e })
  return admin1IndexPromise
}
// Country name/alias -> ISO code, built once from the admin-1 index; the
// same codes name the countries/, admin1/ and places/ chunks.
let codeByNamePromise
const loadCodeByName = () => {
  if (!codeByNamePromise) {
    codeByNamePromise = loadAdmin1Index().then((byCode) => {
      const map = new Map()
      for (const [code, info] of Object.entries(byCode)) map.set(mapNameKey(info.name), code)
      return map
    }).catch((e) => { codeByNamePromise = undefined; throw e })
  }
  return codeByNamePromise
}
const codeForCountry = (codeByName, country) => {
  for (const name of [country.name, ...(country.aliases || [])]) {
    const code = codeByName.get(mapNameKey(name))
    if (code) return code
  }
  return null
}
const admin1DataCache = new Map()
const countryOutlineCache = new Map()
const placesDataCache = new Map()
let capitalsPromise
const loadCapitals = () => {
  if (!capitalsPromise) capitalsPromise = fetchJson(`${import.meta.env.BASE_URL}places/capitals.json`).then((r) => {
    if (!r.ok) throw new Error('Capitals unavailable')
    return r.json()
  }).then((data) => data?.places || []).catch((e) => { capitalsPromise = undefined; throw e })
  return capitalsPromise
}
const fetchChunk = (cache, code, path) => {
  let request = cache.get(code)
  if (!request) {
    request = fetchJson(`${import.meta.env.BASE_URL}${path}/${code}.json`).then((r) => {
      if (!r.ok) throw new Error(`${path} unavailable for ${code}`)
      return r.json()
    }).catch((e) => { cache.delete(code); throw e })
    cache.set(code, request)
  }
  return request
}

function CountryMapView({ spec, c, print, countryOutlines }) {
  const pal = useMemo(() => paletteFrom(c), [c.text, c.subtext, c.accent, c.surfaceAlt, c.border])
  const [explore, setExplore] = useState(false)
  const [view, setView] = useState(null)
  const [mapRegions, setMapRegions] = useState([])
  const [hiOutlines, setHiOutlines] = useState(() => new Map())
  const [places, setPlaces] = useState([])
  const [detailStatus, setDetailStatus] = useState('')
  const boxRef = useRef(null)
  const viewRef = useRef(view)
  viewRef.current = view
  const pointers = useRef(new Map())
  const pinchDistance = useRef(0)
  const requested = useRef(new Set())
  const requestedHi = useRef(new Set())
  const requestedPlaces = useRef(new Set())
  const requestedCapitals = useRef(false)

  const out = useMemo(() => {
    try { return { ok: renderDiagram(spec, pal, { countryOutlines, mapView: view, mapRegions, hiOutlines, places }) } }
    catch (e) { return { err: e.message || 'Map could not be drawn.' } }
  }, [spec, pal, countryOutlines, view, mapRegions, hiOutlines, places])
  const viewport = useMemo(() => {
    try { return getCountryMapViewport(spec, countryOutlines, view) } catch (e) { return null }
  }, [spec, countryOutlines, view])

  // Countries whose detailed geometry is worth loading for this view: the
  // target and highlighted countries first, then every country whose
  // bounding box intersects the viewport (not just centroid-inside, which
  // missed large countries at the edge), ordered by how much of the
  // viewport they cover. This is what makes admin-1 states and towns
  // appear inside EVERY visible country when zooming — previously the
  // first few countries in list order filled the cap and the rest of the
  // continent stayed blank. Caps keep each zoom step to a handful of
  // small cached chunks; panning loads the next set.
  const countriesForDetail = (cap, includeVisible) => {
    if (!viewport || !Array.isArray(countryOutlines)) return []
    const selectedNames = Array.isArray(spec.highlight) ? spec.highlight : (Array.isArray(spec.countries) ? spec.countries : [])
    const selected = new Set(selectedNames.map(mapNameKey))
    const target = countryOutlines.find((country) => countryMatches(country, spec.country || spec.name))
    const isSelected = (country) => country === target
      || [country.name, ...(country.aliases || [])].some((n) => selected.has(mapNameKey(n)))
    const scored = []
    for (const country of countryOutlines) {
      const sel = isSelected(country)
      if (!sel && !includeVisible) continue
      const stats = mapCountryStats(country)
      const overlapW = Math.min(stats.east, viewport.east) - Math.max(stats.west, viewport.west)
      const overlapH = Math.min(stats.north, viewport.north) - Math.max(stats.south, viewport.south)
      const overlap = overlapW > 0 && overlapH > 0 ? overlapW * overlapH : 0
      if (!sel && overlap <= 0) continue
      const [lon, lat] = stats.centroid
      const centreDist = Math.hypot(lon - viewport.cx, lat - viewport.cy)
      scored.push({ country, sel, overlap, centreDist })
    }
    return scored
      .sort((a, b) => (Number(b.sel) - Number(a.sel)) || (b.overlap - a.overlap) || (a.centreDist - b.centreDist))
      .slice(0, cap)
      .map((entry) => entry.country)
  }

  // High-fidelity country boundaries (Natural Earth 1:10m outer rings in
  // public/countries/<CC>.json, generated at build time): loaded lazily
  // per country for the target/highlighted countries straight away, and
  // for visible countries once the student zooms in, so boundaries stay
  // accurate instead of straight-line simplified. The coarse bundled
  // outlines draw instantly and are replaced as chunks arrive; a failed
  // chunk simply leaves the coarse outline in place.
  useEffect(() => {
    if (!viewport || !Array.isArray(countryOutlines)) return undefined
    const scale = view?.scale || 1
    const visible = countriesForDetail(16, explore && scale >= 1.6)
    if (!visible.length) return undefined
    let live = true
    const load = async () => {
      const codeByName = await loadCodeByName()
      const jobs = visible.map((country) => {
        const code = codeForCountry(codeByName, country)
        if (!code || requestedHi.current.has(code)) return null
        requestedHi.current.add(code)
        return fetchChunk(countryOutlineCache, code, 'countries')
          .then((data) => ({ country, rings: data?.rings }))
          .catch(() => { requestedHi.current.delete(code); return null })
      }).filter(Boolean)
      if (!jobs.length) return
      const result = (await Promise.all(jobs)).filter((x) => Array.isArray(x?.rings) && x.rings.length)
      if (!live || !result.length) return
      setHiOutlines((prev) => {
        const next = new Map(prev)
        result.forEach(({ country, rings }) => next.set(mapNameKey(country.name), rings))
        return next
      })
    }
    load().catch(() => {})
    return () => { live = false }
  }, [explore, view?.scale, view?.cx, view?.cy, viewport, countryOutlines, spec])

  // Natural Earth admin-1 state/province geometry, lazily: immediately for
  // the target/highlighted countries when the spec asks for states, and
  // for every visible country (viewport-capped) once the student zooms in
  // Explore — states inside all countries on screen, not only highlighted
  // ones. Each country is a separate cached chunk.
  useEffect(() => {
    const scale = view?.scale || 1
    const wantStates = needsAdmin1(spec)
    if ((!wantStates && (!explore || scale < 1.8)) || !viewport || !Array.isArray(countryOutlines)) return undefined
    const visible = countriesForDetail(12, explore)
    if (!visible.length) return undefined
    let live = true
    const load = async () => {
      const codeByName = await loadCodeByName()
      const jobs = visible.map((country) => {
        const code = codeForCountry(codeByName, country)
        if (!code || requested.current.has(code)) return null
        requested.current.add(code)
        return fetchChunk(admin1DataCache, code, 'admin1')
          .then((collection) => ({ collection, country, code, name: country.name }))
          .catch(() => { requested.current.delete(code); return null })
      }).filter(Boolean)
      if (!jobs.length) return
      if (explore) setDetailStatus('Loading state and province boundaries…')
      const result = (await Promise.all(jobs)).filter((x) => x?.collection?.features?.length)
      if (!live) return
      if (!result.length) {
        if (explore) setDetailStatus('')
        return
      }
      setMapRegions((prev) => {
        const keyed = new Map(prev.map((r) => [`${r.countryCode}:${r.id}`, r]))
        result.forEach(({ collection, country, code, name }) => collection.features.forEach((feature, index) => {
          const id = feature.properties?.i || `${name}-${index}`
          keyed.set(`${code}:${id}`, {
            id,
            name: feature.properties?.n || feature.properties?.name || id,
            countryCode: code,
            countryName: name,
            countryNumeric: country.id,
            geometry: feature.geometry,
          })
        }))
        return [...keyed.values()]
      })
      if (explore) setDetailStatus('')
    }
    load().catch(() => { if (live && explore) setDetailStatus('Could not load detailed boundaries. Try zooming again.') })
    return () => { live = false }
  }, [explore, view?.scale, view?.cx, view?.cy, viewport, countryOutlines, spec])

  // Populated places (Natural Earth): one small capitals chunk labels
  // national capitals on every continent; per-country town chunks load
  // for the target/highlighted countries straight away and for visible
  // countries as the student zooms, so towns appear inside states.
  useEffect(() => {
    if (!viewport || !Array.isArray(countryOutlines)) return undefined
    const scale = view?.scale || 1
    let live = true
    const addPlaces = (incoming) => {
      if (!live || !incoming.length) return
      setPlaces((prev) => [...prev, ...incoming])
    }
    if (!requestedCapitals.current) {
      requestedCapitals.current = true
      loadCapitals().then(addPlaces).catch(() => { requestedCapitals.current = false })
    }
    const visible = countriesForDetail(10, explore && scale >= 1.4)
    if (visible.length) {
      const load = async () => {
        const codeByName = await loadCodeByName()
        const jobs = visible.map((country) => {
          const code = codeForCountry(codeByName, country)
          if (!code || requestedPlaces.current.has(code)) return null
          requestedPlaces.current.add(code)
          return fetchChunk(placesDataCache, code, 'places')
            .then((data) => data?.places || [])
            .catch(() => { requestedPlaces.current.delete(code); return [] })
        }).filter(Boolean)
        if (!jobs.length) return
        addPlaces((await Promise.all(jobs)).flat())
      }
      load().catch(() => {})
    }
    return () => { live = false }
  }, [explore, view?.scale, view?.cx, view?.cy, viewport, countryOutlines, spec])

  const zoomAt = (factor, fx = 0.5, fy = 0.5) => {
    const current = viewRef.current
    const old = getCountryMapViewport(spec, countryOutlines, current)
    const oldScale = old.scale
    const nextScale = Math.max(1, Math.min(64, oldScale / factor))
    const anchorLon = old.west + fx * (old.east - old.west)
    const anchorLat = old.north - fy * (old.north - old.south)
    const base = getCountryMapViewport(spec, countryOutlines, { scale: nextScale, cx: old.cx, cy: old.cy })
    const width = base.east - base.west
    const height = base.north - base.south
    setView({ scale: nextScale, cx: anchorLon - (fx - 0.5) * width, cy: anchorLat + (fy - 0.5) * height })
  }

  // Full-screen Explore with transform-only gestures: during a pan/pinch/
  // wheel the already-rendered SVG is moved with a CSS transform (GPU
  // composited, no React re-render, no SVG rebuild per pointer move — the
  // old inline explore re-rendered the whole map on every move and lagged).
  // When the gesture ends (or wheel pauses) the transform is committed to
  // a real map view once, which re-renders crisply at the new zoom and
  // triggers the viewport-based detail loading above.
  const innerRef = useRef(null)
  const closeRef = useRef(null)
  const gesture = useRef(null)
  const commitTimer = useRef(null)
  const rafPending = useRef(false)

  const applyTransform = () => {
    const el = innerRef.current
    const g = gesture.current
    if (!el || !g) return
    el.style.transformOrigin = `${g.ox}px ${g.oy}px`
    el.style.transform = `translate(${g.tx}px, ${g.ty}px) scale(${g.k})`
  }
  const scheduleTransform = () => {
    if (rafPending.current) return
    rafPending.current = true
    const run = () => { rafPending.current = false; applyTransform() }
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(run)
    else run()
  }
  const clearTransform = () => {
    const el = innerRef.current
    if (el) el.style.transform = ''
  }
  const beginGesture = (ox, oy) => {
    if (gesture.current) return gesture.current
    const rect = boxRef.current?.getBoundingClientRect()
    gesture.current = {
      tx: 0, ty: 0, k: 1, ox, oy,
      width: rect?.width || 1, height: rect?.height || 1,
      base: getCountryMapViewport(spec, countryOutlines, viewRef.current),
    }
    return gesture.current
  }
  const commitGesture = () => { 
    clearTimeout(commitTimer.current)
    const g = gesture.current
    gesture.current = null
    pinchDistance.current = 0
    if (!g || (g.k === 1 && g.tx === 0 && g.ty === 0)) { clearTransform(); return }
    const nextScale = Math.max(1, Math.min(64, g.base.scale * g.k))
    const k = nextScale / g.base.scale
    // The geo point now under the centre of the screen becomes the centre
    // of the committed view (invert translate+scale about the origin).
    const px = g.ox + (g.width / 2 - g.tx - g.ox) / k
    const py = g.oy + (g.height / 2 - g.ty - g.oy) / k
    const fx = px / g.width
    const fy = py / g.height
    const anchorLon = g.base.west + fx * (g.base.east - g.base.west)
    const anchorLat = g.base.north - fy * (g.base.north - g.base.south)
    // The geo point under the screen centre is the new view centre.
    setView({ scale: nextScale, cx: anchorLon, cy: anchorLat })
    // Transform is cleared by the view-change effect once the crisp
    // re-render lands, so there is no flash of the untransformed map.
  }
  useEffect(() => { clearTransform() }, [view])
  useEffect(() => () => clearTimeout(commitTimer.current), [])

  const closeExplore = () => {
    commitGesture()
    pointers.current.clear()
    setExplore(false)
  }

  // Esc closes, body scroll locks, and focus lands on Close while the
  // full-screen overlay is open.
  useEffect(() => {
    if (!explore) return undefined
    const onKey = (e) => { if (e.key === 'Escape') closeExplore() }
    document.addEventListener('keydown', onKey)
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    closeRef.current?.focus?.()
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = prevOverflow
    }
  }, [explore])

  // Mouse wheel zoom needs a non-passive listener to stop page scrolling;
  // it accumulates into the gesture transform and commits when it pauses.
  useEffect(() => {
    const el = boxRef.current
    if (!el || !explore) return undefined
    const onWheel = (e) => {
      e.preventDefault()
      const rect = el.getBoundingClientRect()
      const g = beginGesture(e.clientX - rect.left, e.clientY - rect.top)
      g.ox = e.clientX - rect.left
      g.oy = e.clientY - rect.top
      g.k = Math.max(0.2, Math.min(80, g.k * Math.exp(-e.deltaY * 0.0015)))
      scheduleTransform()
      clearTimeout(commitTimer.current)
      commitTimer.current = setTimeout(commitGesture, 160)
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [explore, spec, countryOutlines])

  const onPointerDown = (e) => {
    if (!explore || !boxRef.current) return
    const rect = boxRef.current.getBoundingClientRect()
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    try { e.currentTarget.setPointerCapture(e.pointerId) } catch (err) { /* ignore */ }
    beginGesture(e.clientX - rect.left, e.clientY - rect.top)
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()]
      pinchDistance.current = Math.hypot(a.x - b.x, a.y - b.y)
    }
  }
  const onPointerMove = (e) => {
    if (!explore || !pointers.current.has(e.pointerId) || !boxRef.current) return
    const prev = pointers.current.get(e.pointerId)
    const rect = boxRef.current.getBoundingClientRect()
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    const g = beginGesture(e.clientX - rect.left, e.clientY - rect.top)
    if (pointers.current.size >= 2) {
      const [a, b] = [...pointers.current.values()]
      const distance = Math.hypot(a.x - b.x, a.y - b.y)
      const midX = (a.x + b.x) / 2
      const midY = (a.y + b.y) / 2
      if (pinchDistance.current > 0 && distance > 0) {
        g.k = Math.max(0.2, Math.min(80, g.k * (distance / pinchDistance.current)))
      }
      g.ox = midX - rect.left
      g.oy = midY - rect.top
      pinchDistance.current = distance
    } else {
      g.tx += e.clientX - prev.x
      g.ty += e.clientY - prev.y
    }
    scheduleTransform()
  }
  const onPointerUp = (e) => { 
    pointers.current.delete(e.pointerId)
    if (pointers.current.size === 0) commitGesture()
    else pinchDistance.current = 0
  }
  const onDoubleClick = (e) => {
    if (!explore || !boxRef.current) return
    const rect = boxRef.current.getBoundingClientRect()
    const g = beginGesture(e.clientX - rect.left, e.clientY - rect.top)
    g.ox = e.clientX - rect.left
    g.oy = e.clientY - rect.top
    g.k *= 1.8
    applyTransform()
    commitGesture()
  }
  const getOut = () => renderDiagram(spec, EXPORT_PAL, { countryOutlines, mapView: view, mapRegions, hiOutlines, places })
  if (out.err) return <Note c={c} text={out.err} />
  const overlay = explore && !print ? createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Explore map full screen"
      style={{
        position: 'fixed', inset: 0, zIndex: 9999, display: 'flex', flexDirection: 'column',
        backgroundColor: c.bg || c.surfaceAlt, color: c.text,
        paddingTop: 'env(safe-area-inset-top)', paddingBottom: 'env(safe-area-inset-bottom)',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', padding: '0.6rem 0.7rem', flexWrap: 'wrap' }}>
        <button
          type="button"
          ref={closeRef}
          aria-label="Close full-screen map"
          onClick={closeExplore}
          style={{ padding: '0.4rem 0.9rem', borderRadius: '16px', border: `1.5px solid ${c.accent}`, backgroundColor: c.accentSoft, color: c.text, fontSize: '0.82rem', fontWeight: 700, cursor: 'pointer' }}
        >
          ✕ Close
        </button>
        <SmallBtn c={c} label="Zoom in" onClick={() => zoomAt(0.65)}>+</SmallBtn>
        <SmallBtn c={c} label="Zoom out" onClick={() => zoomAt(1 / 0.65)}>{'−'}</SmallBtn>
        {view && <SmallBtn c={c} onClick={() => { setView(null); setDetailStatus('') }}>Reset</SmallBtn>}
        <DownloadControl c={c} name="radius-map" getOut={getOut} />
        <span style={{ fontSize: '0.76rem', color: c.subtext }}>
          {detailStatus || 'Drag to move · pinch or scroll to zoom · double-tap to zoom in'}
        </span>
      </div>
      <div
        ref={boxRef}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onDoubleClick={onDoubleClick}
        style={{
          flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center',
          overflow: 'hidden', touchAction: 'none', cursor: 'grab', userSelect: 'none',
          WebkitUserSelect: 'none',
        }}
      >
        <div
          ref={innerRef}
          style={{
            width: 'min(100vw, calc((100dvh - 130px) * 1.27))',
            willChange: 'transform',
          }}
          dangerouslySetInnerHTML={{ __html: out.ok.svg }}
        />
      </div>
    </div>,
    document.body,
  ) : null
  return (
    <Frame c={c}>
      <div style={{ padding: '0.6rem 0.4rem 0' }} dangerouslySetInnerHTML={{ __html: out.ok.svg }} />
      {!print && <Bar c={c}>
        <SmallBtn c={c} active={explore} onClick={() => setExplore(true)}>Explore</SmallBtn>
        <DownloadControl c={c} name="radius-map" getOut={getOut} />
      </Bar>}
      {overlay}
    </Frame>
  )
}

export function DiagramBlock({ kind, source, c, print }) {
  const pal = useMemo(() => paletteFrom(c), [c.text, c.subtext, c.accent, c.surfaceAlt, c.border])
  const [countryOutlines, setCountryOutlines] = useState(null)
  const isCountryMap = useMemo(() => {
    try { return ['country_map', 'map'].includes(inferType(normalizeSpec(parseLoose(source)))) } catch (e) { return false }
  }, [source])
  useEffect(() => {
    if (!isCountryMap || countryOutlines) return undefined
    let live = true
    import('./countryOutlines.js').then((m) => { if (live) setCountryOutlines(m.default) }).catch(() => {})
    return () => { live = false }
  }, [isCountryMap, countryOutlines])
  const parsed = useMemo(() => build(kind, source, pal, false, countryOutlines), [kind, source, pal, countryOutlines])
  const incomplete = !!parsed.err && looksIncomplete(kind, source)

  // A block that stays unfinished (old chats, replies that were cut off) is
  // repaired after a few seconds instead of waiting forever.
  const [settled, setSettled] = useState(false)
  useEffect(() => {
    setSettled(false)
    if (!incomplete) return undefined
    const t = setTimeout(() => setSettled(true), 4000)
    return () => clearTimeout(t)
  }, [source, incomplete])
  const healed = useMemo(() => (settled && parsed.err && kind !== 'svg' ? build(kind, source, pal, true, countryOutlines) : null), [settled, parsed, kind, source, pal, countryOutlines])
  const shown = parsed.err ? (healed && !healed.err ? healed : null) : parsed

  if (isCountryMap && !countryOutlines) return <Note c={c} text="Loading map outline…" />
  if (!shown) {
    if (incomplete && !settled) return <Note c={c} text="Drawing..." />
    return null
  }
  if (shown.graph) return <GraphView spec={shown.graph} c={c} print={print} />
  if (shown.spec && ['country_map', 'map'].includes(inferType(shown.spec))) {
    return <CountryMapView spec={shown.spec} c={c} print={print} countryOutlines={countryOutlines} />
  }
  const out = shown.svg || shown.diagram
  const exportOut = () => (shown.free ? prepareFreeSvg(source, EXPORT_PAL) : renderDiagram(shown.spec, EXPORT_PAL, { countryOutlines }))
  return <DiagramView out={out} c={c} name={`radius-${kind === 'svg' ? 'drawing' : 'diagram'}`} print={print} getOut={exportOut} />
}

// True when a block of JSON is really a diagram or graph spec.
export function jsonIsDrawing(source) {
  try {
    const o = normalizeSpec(parseLoose(source))
    const t = inferType(o)
    return t === 'graph' || DIAGRAM_TYPES.includes(t)
  } catch (e) {
    return false
  }
}

// Languages the AI sometimes puts on a drawing block instead of "diagram".
const CODE_LANGS = new Set(['python', 'py', 'java', 'c', 'cpp', 'c++', 'csharp', 'cs', 'go', 'rust', 'php', 'ruby', 'sql', 'bash', 'sh', 'shell', 'html', 'css', 'xml', 'yaml', 'yml', 'matlab', 'r', 'kotlin', 'swift', 'latex', 'tex', 'markdown', 'md', 'ts', 'typescript', 'tsx', 'jsx', 'scala', 'dart', 'lua', 'perl'])
const PLAIN_LANGS = new Set(['', 'json', 'jsonc', 'json5', 'javascript', 'js', 'text', 'plaintext', 'txt'])
const DRAWING_START = /"(type|layout|parts|source|supports|loads|forces|curves|series|functions)"\s*:/

// A code block whose text is itself a drawing fence ("```diagram {...}"): the fence ended up
// inside another code block, so it would print as literal code. Returns { kind, body } or null.
const NESTED_DRAWING = /^\s*(?:`{3,}|~{3,})[ \t]*(diagram|graph)\b[^\n]*\n([\s\S]*?)(?:\n[ \t]*(?:`{3,}|~{3,})[ \t]*)?\s*$/i
function unwrapDrawing(raw) {
  const m = NESTED_DRAWING.exec(raw)
  if (!m || !m[2].trim().startsWith('{')) return null
  return { kind: m[1].toLowerCase(), body: m[2].trim() }
}

// react-markdown component overrides. Merge into the existing `components`.
// `copyLocked` (Phase C H2) disables each code block's Copy button while the
// reply it belongs to is still being checked.
export function diagramComponents(c, print = false, copyLocked = false) {
  const langOf = (cls) => {
    const m = /language-([\w-]+)/.exec(cls || '')
    return m ? m[1].toLowerCase() : ''
  }
  const textOf = (ch) => (Array.isArray(ch) ? ch.join('') : String(ch ?? ''))
  // Returns 'diagram' | 'graph' | 'svg' | 'json' when this code block is a drawing.
  const drawingKind = (lang, raw) => {
    const src = raw.trim()
    if (lang === 'diagram' || lang === 'graph' || lang === 'svg') return lang
    if ((PLAIN_LANGS.has(lang) || !CODE_LANGS.has(lang)) && src.startsWith('{') && (jsonIsDrawing(src) || (!src.endsWith('}') && DRAWING_START.test(src.slice(0, 300))))) return 'json'
    return null
  }
  return {
    pre: ({ node, children, ...rest }) => {
      const child = Array.isArray(children) ? children[0] : children
      const props = child && child.props ? child.props : {}
      const rawText = typeof props.children === 'string' ? props.children : textOf(props.children)
      if (drawingKind(langOf(props.className), rawText) || unwrapDrawing(rawText)) return <>{children}</>
      // On screen every code block gets its own header and one-tap Copy button.
      // The PDF / print version keeps the plain block (a button makes no sense on paper).
      if (!print) return <CodeBlock lang={langOf(props.className)} code={rawText.replace(/\n$/, '')} c={c} copyLocked={copyLocked} />
      return <pre {...rest} style={{ overflowX: 'auto', maxWidth: '100%' }}>{children}</pre>
    },
    code: ({ node, className, children, ...rest }) => {
      const lang = langOf(className)
      const src = textOf(children).replace(/\n$/, '')
      const kind = drawingKind(lang, src)
      if (kind) return <DiagramBlock kind={kind} source={src} c={c} print={print} />
      const nested = unwrapDrawing(src)
      if (nested) return <DiagramBlock kind={nested.kind} source={nested.body} c={c} print={print} />
      return <code className={className} {...rest}>{children}</code>
    },
  }
}


// A drawing from a fenced block as PNG bytes on a white page (used by the Word export).
export async function drawingToPng(kind, source) {
  const shown = build(kind, source, EXPORT_PAL, false)
  let out = null
  if (shown.err) {
    const healed = kind !== 'svg' ? build(kind, source, EXPORT_PAL, true) : null
    if (!healed || healed.err) return null
    out = healed.graph ? renderGraph(healed.graph, EXPORT_PAL) : healed.diagram
  } else if (shown.graph) out = renderGraph(shown.graph, EXPORT_PAL)
  else out = shown.svg || shown.diagram
  if (!out || !out.svg) return null
  const scale = Math.max(2, Math.min(4, 1800 / out.width))
  const blob = await toImageBlob(out, 'png', scale)
  return { data: new Uint8Array(await blob.arrayBuffer()), width: Math.round(out.width), height: Math.round(out.height) }
}
