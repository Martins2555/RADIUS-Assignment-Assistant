// RADIUS diagram engine.
// The AI only supplies a small JSON spec (numbers and labels). Everything is
// drawn here in code, so the geometry is always exact. Every renderer returns
// { svg, width, height }. Colours come from the palette passed in, so diagrams
// match the light and dark themes and export cleanly as images.
import { findMapRegion, countryMatches, mapNameKey } from './mapRegions.js'
import { choroplethValues, choroplethBins, choroplethBinIndex, highlightedStates, findNigeriaState, needsAdmin1, formatMapValue, historicalOverlay, hasHistoricalOverlay } from './diagramMaps.js'
import { crossSection, profilePoints, profileLayers, exaggerationFor, isRiverValleySpec, valleyFeaturesNamed } from './diagramProfile.js'
import { DIAGRAM_TYPES, inferDiagramType } from './diagramRegistry.js'
import { timeline, cycleDiagram, hierarchy, geometry, venn, punnett, histogram, populationPyramid, supplyDemand, ppc, parseShift } from './diagramPrimitives.js'
import { plantCell, animalCell, leafSection, titration, distillation, electrolysis } from './diagramTemplates.js'
import { prism, bohr, molecule, pendulum, lever, buoyancy, logicGate, computePrism, resolveElement, bohrShellsFor, fmtAngle } from './diagramScience.js'
import { diagramStyle } from './diagramStyle.js'

const FONT = "system-ui, -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif"

// Canonical type list lives in the diagram registry (src/diagramRegistry.js).
export { DIAGRAM_TYPES }

const num = (v, d = 0) => {
  const n = Number(v)
  return Number.isFinite(n) ? n : d
}
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))
const r1 = (n) => Math.round(n * 10) / 10
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

// Short numbers for labels: 3.3333 -> 3.33, 2 -> 2.
function fmt(v, digits = 3) {
  if (!Number.isFinite(v)) return '?'
  if (Math.abs(v) < 1e-9) return '0'
  return String(Number(v.toPrecision(digits)))
}

// Labels may use _ for a subscript and ^ for a superscript, e.g. "F_N" or "m^2".
function rich(label, size) {
  const s = String(label ?? '')
  const re = /([_^])(\{[^}]*\}|[A-Za-z0-9]+)/g
  let out = ''
  let last = 0
  let pending = 0
  let m
  const flush = (txt) => {
    if (!txt) return
    out += pending ? `<tspan dy="${r1(pending)}">${esc(txt)}</tspan>` : esc(txt)
    pending = 0
  }
  while ((m = re.exec(s))) {
    flush(s.slice(last, m.index))
    const body = m[2].replace(/^\{|\}$/g, '')
    const dy = m[1] === '_' ? size * 0.25 : -size * 0.4
    const dyNow = pending ? dy + pending : dy
    out += `<tspan dy="${r1(dyNow)}" font-size="${r1(size * 0.75)}">${esc(body)}</tspan>`
    pending = -dy
    last = m.index + m[0].length
  }
  flush(s.slice(last))
  return out
}

function T(x, y, label, { size = 13, anchor = 'middle', weight = 400, fill, italic, halo } = {}) {
  const attrs = `x="${r1(x)}" y="${r1(y)}" text-anchor="${anchor}" font-size="${size}" font-weight="${weight}"${italic ? ' font-style="italic"' : ''} font-family="${FONT}"`
  // Halo as a stroked copy underneath: paint-order is not honoured by
  // every SVG renderer, and a stroke over the fill would hide the text.
  const under = halo ? `<text ${attrs} stroke="${halo}" stroke-width="${r1(Math.min(3.6, size * 0.36))}" stroke-linejoin="round" fill="${halo}">${rich(label, size)}</text>` : ''
  return `${under}<text ${attrs} fill="${fill}">${rich(label, size)}</text>`
}

function line(x1, y1, x2, y2, stroke, w = 1.5, dash) {
  return `<line x1="${r1(x1)}" y1="${r1(y1)}" x2="${r1(x2)}" y2="${r1(y2)}" stroke="${stroke}" stroke-width="${w}" stroke-linecap="round"${dash ? ` stroke-dasharray="${dash}"` : ''}/>`
}

function arrow(x1, y1, x2, y2, color, w = 2.2, head = 9) {
  const a = Math.atan2(y2 - y1, x2 - x1)
  const bx = x2 - head * Math.cos(a)
  const by = y2 - head * Math.sin(a)
  const px = (head * 0.42) * Math.sin(a)
  const py = (head * 0.42) * Math.cos(a)
  return (
    line(x1, y1, bx, by, color, w) +
    `<polygon points="${r1(x2)},${r1(y2)} ${r1(bx + px)},${r1(by - py)} ${r1(bx - px)},${r1(by + py)}" fill="${color}"/>`
  )
}

function wrap(width, height, body) {
  return {
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${Math.round(height)}" width="100%" role="img" font-family="${FONT}">${body}</svg>`,
    width,
    height,
  }
}

// ---------------------------------------------------------------------------
// 1. Crystal plane in a unit cell (Miller indices)
// ---------------------------------------------------------------------------
function bar(n) {
  return n < 0 ? `${Math.abs(n)}\u0304` : String(n)
}

function planeEquation(h, k, l, d) {
  const terms = []
  ;[[h, 'x'], [k, 'y'], [l, 'z']].forEach(([co, v]) => {
    if (co === 0) return
    const a = Math.abs(co)
    const t = (a === 1 ? '' : String(a)) + v
    if (!terms.length) terms.push(co < 0 ? `\u2212${t}` : t)
    else terms.push(`${co < 0 ? '\u2212' : '+'} ${t}`)
  })
  return `${terms.join(' ')} = ${fmt(d)}`
}

function miller(spec, p) {
  const h = Math.round(num(spec.h))
  const k = Math.round(num(spec.k))
  const l = Math.round(num(spec.l))
  if (![h, k, l].every((n) => Math.abs(n) <= 6) || (h === 0 && k === 0 && l === 0)) {
    throw new Error('Miller indices must be whole numbers from -6 to 6, not all zero.')
  }
  const hasNeg = h < 0 || k < 0 || l < 0
  // A negative index means the origin moves to the far corner of that axis.
  const d = 1 + [h, k, l].filter((n) => n < 0).reduce((a, b) => a + b, 0)
  const g = (P) => h * P[0] + k * P[1] + l * P[2] - d

  const corners = []
  for (let x = 0; x <= 1; x++) for (let y = 0; y <= 1; y++) for (let z = 0; z <= 1; z++) corners.push([x, y, z])
  const pts = []
  const addPt = (P) => {
    if (!pts.some((Q) => Math.hypot(P[0] - Q[0], P[1] - Q[1], P[2] - Q[2]) < 1e-6)) pts.push(P)
  }
  corners.forEach((P) => { if (Math.abs(g(P)) < 1e-9) addPt(P) })
  corners.forEach((A) => corners.forEach((B) => {
    const diff = (A[0] !== B[0]) + (A[1] !== B[1]) + (A[2] !== B[2])
    if (diff !== 1 || A[0] + A[1] + A[2] > B[0] + B[1] + B[2]) return
    const ga = g(A)
    const gb = g(B)
    if (ga * gb < -1e-12) {
      const t = ga / (ga - gb)
      addPt([A[0] + t * (B[0] - A[0]), A[1] + t * (B[1] - A[1]), A[2] + t * (B[2] - A[2])])
    }
  }))
  if (pts.length < 3) throw new Error('That plane does not cut through the unit cell.')

  // Order the corners of the cut around the plane.
  const n = [h, k, l]
  const nl = Math.hypot(...n)
  const nn = n.map((v) => v / nl)
  const helper = Math.abs(nn[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0]
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
  let u = cross(nn, helper)
  const ul = Math.hypot(...u)
  u = u.map((v) => v / ul)
  const v2 = cross(nn, u)
  const cen = [0, 1, 2].map((i) => pts.reduce((s, P) => s + P[i], 0) / pts.length)
  pts.sort((A, B) => {
    const ang = (P) => {
      const r = [P[0] - cen[0], P[1] - cen[1], P[2] - cen[2]]
      return Math.atan2(r[0] * v2[0] + r[1] * v2[1] + r[2] * v2[2], r[0] * u[0] + r[1] * u[1] + r[2] * u[2])
    }
    return ang(A) - ang(B)
  })

  // Oblique projection: x comes toward the viewer (down-left), y goes right, z goes up.
  const O = [150, 234]
  const EX = [-70, 45]
  const EY = [130, 0]
  const EZ = [0, -130]
  const P = (x, y, z) => [O[0] + x * EX[0] + y * EY[0] + z * EZ[0], O[1] + x * EX[1] + y * EY[1] + z * EZ[1]]
  const poly = pts.map((q) => P(...q).map(r1).join(',')).join(' ')

  const solid = [
    [[1, 0, 0], [1, 1, 0]], [[1, 1, 0], [0, 1, 0]], [[1, 0, 0], [1, 0, 1]], [[1, 1, 0], [1, 1, 1]],
    [[0, 1, 0], [0, 1, 1]], [[1, 0, 1], [1, 1, 1]], [[1, 1, 1], [0, 1, 1]], [[1, 0, 1], [0, 0, 1]], [[0, 0, 1], [0, 1, 1]],
  ]
  const hidden = [[[0, 0, 0], [1, 0, 0]], [[0, 0, 0], [0, 1, 0]], [[0, 0, 0], [0, 0, 1]]]
  const seg = (a, b, stroke, w, dash) => line(...P(...a), ...P(...b), stroke, w, dash)

  const st = diagramStyle(p)
  let body = st.defs
  body += `<polygon points="${poly}" fill="${st.accentSoft}" fill-opacity="0.95"/>`
  hidden.forEach(([a, b]) => { body += seg(a, b, p.sub, 1.2, '5 4') })
  solid.forEach(([a, b]) => { body += seg(a, b, p.text, 1.6) })
  body += `<polygon points="${poly}" fill="none" stroke="${p.accent}" stroke-width="2.2" stroke-linejoin="round"/>`

  // Axes continue past the cell with arrowheads and labels.
  const tip = (a, b) => {
    const A = P(...a)
    const B = P(...b)
    return arrow(A[0], A[1], B[0], B[1], p.sub, 1.4, 7)
  }
  body += tip([1, 0, 0], [1.28, 0, 0]) + tip([0, 1, 0], [0, 1.28, 0]) + tip([0, 0, 1], [0, 0, 1.28])
  const xt = P(1.28, 0, 0)
  const yt = P(0, 1.28, 0)
  const zt = P(0, 0, 1.28)
  body += T(xt[0] - 9, xt[1] + 5, 'x', { size: 14, weight: 600, fill: p.text, italic: true })
  body += T(yt[0] + 10, yt[1] + 5, 'y', { size: 14, weight: 600, fill: p.text, italic: true })
  body += T(zt[0], zt[1] - 7, 'z', { size: 14, weight: 600, fill: p.text, italic: true })

  const o = P(0, 0, 0)
  body += `<circle cx="${o[0]}" cy="${o[1]}" r="3" fill="${p.sub}"/>`
  body += T(o[0] + 9, o[1] - 7, 'O', { size: 12, fill: p.sub })

  // Intercept dots and labels (only when no axis is shifted).
  const fr = (i) => (i === 1 ? '1' : `1/${i}`)
  if (!hasNeg) {
    if (h > 0) {
      const A = P(1 / h, 0, 0)
      body += line(A[0], A[1] + 5, A[0], 301, p.sub, 0.8, '3 3')
      body += `<circle cx="${r1(A[0])}" cy="${r1(A[1])}" r="5" fill="${st.sphere}" stroke="${p.accent}" stroke-width="0.9"/>`
      body += T(A[0], 316, `x = ${fr(h)}`, { size: 13, weight: 600, fill: p.accent, halo: p.bg })
    }
    if (k > 0) {
      const B = P(0, 1 / k, 0)
      body += `<circle cx="${r1(B[0])}" cy="${r1(B[1])}" r="5" fill="${st.sphere}" stroke="${p.accent}" stroke-width="0.9"/>`
      body += T(B[0] + 12, B[1] + 26, `y = ${fr(k)}`, { size: 13, weight: 600, fill: p.accent, anchor: 'start', halo: p.bg })
    }
    if (l > 0) {
      const C = P(0, 0, 1 / l)
      body += `<circle cx="${r1(C[0])}" cy="${r1(C[1])}" r="5" fill="${st.sphere}" stroke="${p.accent}" stroke-width="0.9"/>`
      body += line(C[0] - 6, C[1], C[0] - 34, C[1], p.sub, 0.8, '3 3')
      body += T(C[0] - 38, C[1] + 5, `z = ${fr(l)}`, { size: 13, weight: 600, fill: p.accent, anchor: 'end', halo: p.bg })
    }
  }

  const idx = `(${bar(h)} ${bar(k)} ${bar(l)})`
  body += T(190, 344, `Plane ${idx}:  ${planeEquation(h, k, l, d)}`, { size: 13, weight: 600, fill: p.text })
  let sub
  if (hasNeg) sub = 'Origin moved to the far corner of the axes with a negative index'
  else sub = 'Intercepts: ' + [[h, 'x'], [k, 'y'], [l, 'z']].map(([i, a]) => `${a} = ${i === 0 ? '\u221E' : fr(i)}`).join(',  ')
  body += T(190, 363, sub, { size: 12, fill: p.sub })

  body += `<rect x="64" y="378" width="16" height="10" rx="2" fill="${st.accentSoft}" fill-opacity="0.95" stroke="${p.accent}" stroke-width="1.4"/>`
  body += T(86, 387, `${idx} plane`, { size: 12, fill: p.sub, anchor: 'start' })
  body += line(190, 383, 214, 383, p.sub, 1.2, '5 4')
  body += T(220, 387, 'hidden edge', { size: 12, fill: p.sub, anchor: 'start' })
  return wrap(380, 400, body)
}

// ---------------------------------------------------------------------------
// 2. Free body diagram
// ---------------------------------------------------------------------------
function fbd(spec, p) {
  const W = 380
  const H = 340
  const incl = clamp(num(spec.incline, 0), 0, 75)
  const th = (incl * Math.PI) / 180
  const forces = (Array.isArray(spec.forces) ? spec.forces : []).slice(0, 8)
  const kind = String(spec.object || 'block').toLowerCase()
  const colors = [p.accent, '#e5645b', '#4aa3ff', '#e8a33d', '#a678f5', '#2fbf9b', '#f06fa8', '#8fbf3f']
  const st = diagramStyle(p)
  let body = st.defs
  let cx
  let cy

  if (incl < 1) {
    const gy = 218
    cx = 190
    cy = gy - 22
    body += line(40, gy, 340, gy, p.sub, 1.6)
    for (let x = 48; x < 340; x += 12) body += line(x, gy, x - 8, gy + 9, p.sub, 1)
    if (kind === 'particle' || kind === 'point') body += `<circle cx="${cx}" cy="${cy}" r="6" fill="${p.text}"/>`
    else if (kind === 'sphere' || kind === 'ball') body += `<circle cx="${cx}" cy="${gy - 22}" r="22" fill="${st.neutral}" fill-opacity="0.92" stroke="${p.text}" stroke-width="1.8" filter="${st.shadowSm}"/>`
    else body += `<rect x="${cx - 32}" y="${cy - 22}" width="64" height="44" rx="3" fill="${st.neutral}" fill-opacity="0.92" stroke="${p.text}" stroke-width="1.8" filter="${st.shadowSm}"/>`
  } else {
    const ax = 40
    const ay = 290
    const L = Math.min(300 / Math.cos(th), 190 / Math.sin(th), 330)
    const bx = ax + L * Math.cos(th)
    const ty = ay - L * Math.sin(th)
    body += `<polygon points="${ax},${ay} ${r1(bx)},${ay} ${r1(bx)},${r1(ty)}" fill="${st.neutral}" fill-opacity="0.45" stroke="${p.text}" stroke-width="1.8" stroke-linejoin="round"/>`
    const s = L * 0.55
    const hh = kind === 'particle' ? 0 : 22
    const sx = ax + s * Math.cos(th)
    const sy = ay - s * Math.sin(th)
    cx = sx - Math.sin(th) * hh
    cy = sy - Math.cos(th) * hh
    if (kind === 'particle' || kind === 'point') {
      body += `<circle cx="${r1(cx)}" cy="${r1(cy)}" r="6" fill="${p.text}"/>`
    } else if (kind === 'sphere' || kind === 'ball') {
      cx = sx - Math.sin(th) * 22
      cy = sy - Math.cos(th) * 22
      body += `<circle cx="${r1(cx)}" cy="${r1(cy)}" r="22" fill="${st.neutral}" fill-opacity="0.92" stroke="${p.text}" stroke-width="1.8" filter="${st.shadowSm}"/>`
    } else {
      body += `<rect x="${r1(cx - 32)}" y="${r1(cy - 22)}" width="64" height="44" rx="3" fill="${st.neutral}" fill-opacity="0.92" stroke="${p.text}" stroke-width="1.8" filter="${st.shadowSm}" transform="rotate(${r1(-incl)} ${r1(cx)} ${r1(cy)})"/>`
    }
    const r = 44
    body += `<path d="M ${r1(ax + r)} ${ay} A ${r} ${r} 0 0 0 ${r1(ax + r * Math.cos(th))} ${r1(ay - r * Math.sin(th))}" fill="none" stroke="${p.sub}" stroke-width="1.4"/>`
    body += T(ax + r + 10, ay - 8, `\u03B8 = ${fmt(incl)}\u00B0`, { size: 13, fill: p.text, anchor: 'start', weight: 600 })
  }

  const mags = forces.map((f) => Math.abs(num(f.mag, 0))).filter((m) => m > 0)
  const maxMag = mags.length ? Math.max(...mags) : 0
  forces.forEach((f, i) => {
    const ang = (num(f.angle, 0) * Math.PI) / 180
    const m = Math.abs(num(f.mag, 0))
    const len = maxMag > 0 && m > 0 ? 44 + 62 * (m / maxMag) : 78
    const dx = Math.cos(ang)
    const dy = -Math.sin(ang)
    const x2 = cx + dx * len
    const y2 = cy + dy * len
    const col = colors[i % colors.length]
    body += arrow(cx, cy, x2, y2, col, 2.6, 10)
    const lx = x2 + dx * 8
    const ly = y2 + dy * 8 + (Math.abs(dx) > 0.35 ? 4 : dy < 0 ? -3 : 13)
    body += T(lx, ly, f.label || `F${i + 1}`, { size: 13, weight: 600, fill: col, anchor: dx > 0.35 ? 'start' : dx < -0.35 ? 'end' : 'middle' })
  })
  body += `<circle cx="${r1(cx)}" cy="${r1(cy)}" r="3.2" fill="${p.text}"/>`
  if (spec.note) body += T(190, H - 12, spec.note, { size: 12, fill: p.sub })
  return wrap(W, H, body)
}

// ---------------------------------------------------------------------------
// 2b. Block on an incline: one exact right-angled slope, block sitting on it.
// The model supplies only angle/mass/mu; all geometry is computed here, so
// the angle arc, block position and rotation can never drift (a free-form
// sketch of this setup produced a double slope with invented dimensions).
// ---------------------------------------------------------------------------
function incline(spec, p) {
  const W = 380
  const H = 300
  const ang = clamp(num(spec.angle ?? spec.theta ?? spec.incline, 30), 5, 75)
  const th = (ang * Math.PI) / 180
  const mass = num(spec.mass ?? spec.m, NaN)
  const mu = num(spec.mu, NaN)
  const baseY = 252
  const ax = 46
  const run = Math.min(286, 186 / Math.tan(th))
  const rise = run * Math.tan(th)
  const bx = ax + run
  const by = baseY - rise
  const st = diagramStyle(p)
  let body = st.defs
  body += T(W / 2, 24, String(spec.title || 'Block on an incline'), { size: 15, weight: 700, fill: p.text })
  // Single right triangle: base, vertical side, slope.
  body += `<polygon points="${ax},${baseY} ${r1(bx)},${baseY} ${r1(bx)},${r1(by)}" fill="${st.neutral}" fill-opacity="0.45" stroke="${p.text}" stroke-width="2" stroke-linejoin="round"/>`
  // Ground hatching under the base.
  for (let x = ax + 6; x < bx; x += 14) body += line(x, baseY, x - 8, baseY + 9, p.sub, 1)
  // Right-angle marker at the foot of the vertical side.
  body += `<path d="M ${r1(bx - 16)} ${baseY} L ${r1(bx - 16)} ${baseY - 16} L ${r1(bx)} ${baseY - 16}" fill="none" stroke="${p.sub}" stroke-width="1.4"/>`
  // Angle arc at the base vertex, between the base and the slope.
  const r = 54
  body += `<path d="M ${r1(ax + r)} ${baseY} A ${r} ${r} 0 0 0 ${r1(ax + r * Math.cos(th))} ${r1(baseY - r * Math.sin(th))}" fill="none" stroke="${p.accent}" stroke-width="1.8"/>`
  const la = th / 2
  body += T(ax + (r + 22) * Math.cos(la), baseY - (r + 22) * Math.sin(la) + 5, `\u03B8 = ${fmt(ang)}\u00B0`, { size: 14, weight: 700, fill: p.accent })
  // Block: centre on the slope at 58% of its length, lifted half its height
  // along the slope normal, rotated to lie flat on the slope.
  const t = 0.58
  const sx = ax + run * t
  const sy = baseY - rise * t
  const bw = 64
  const bh = 40
  const cx = sx - Math.sin(th) * (bh / 2)
  const cy = sy - Math.cos(th) * (bh / 2)
  body += `<rect x="${r1(cx - bw / 2)}" y="${r1(cy - bh / 2)}" width="${bw}" height="${bh}" rx="4" fill="${st.accentSoft}" stroke="${p.accent}" stroke-width="2.2" filter="${st.shadowSm}" transform="rotate(${r1(-ang)} ${r1(cx)} ${r1(cy)})"/>`
  if (Number.isFinite(mass) && mass > 0) {
    const label = T(cx, cy + 5, `${fmt(mass)} kg`, { size: 14, weight: 700, fill: p.text })
    body += `<g transform="rotate(${r1(-ang)} ${r1(cx)} ${r1(cy)})">${label}</g>`
  }
  if (Number.isFinite(mu) && mu >= 0) {
    body += T(ax + run * 0.42, baseY + 30, `\u03BC = ${fmt(mu)}`, { size: 13, weight: 600, fill: p.sub })
  }
  return wrap(W, H, body)
}

// ---------------------------------------------------------------------------
// 3. Beam with supports and loads
// ---------------------------------------------------------------------------
function hatch(x, y, w, p, dir = 'down') {
  let s = ''
  for (let i = 0; i <= w; i += 8) s += line(x + i, y, x + i - 7, y + (dir === 'down' ? 8 : -8), p.sub, 1)
  return s
}

function beam(spec, p) {
  const W = 380
  const L = num(spec.length, 0)
  if (!(L > 0)) throw new Error('The beam needs a positive length.')
  const unit = spec.unit ? String(spec.unit) : 'm'
  const x0 = 50
  const x1 = 330
  const by = 142
  const sc = (x) => x0 + (clamp(num(x, 0), 0, L) / L) * (x1 - x0)
  const supports = (Array.isArray(spec.supports) ? spec.supports : []).slice(0, 4)
  const loads = (Array.isArray(spec.loads) ? spec.loads : []).slice(0, 8)
  const st = diagramStyle(p)
  let body = st.defs

  supports.forEach((s) => {
    const x = sc(s.at)
    const kind = String(s.kind || s.type || 'pin').toLowerCase()
    if (kind === 'fixed') {
      const right = num(s.at, 0) > L / 2
      const wx = right ? x : x - 12
      body += `<rect x="${wx}" y="${by - 34}" width="12" height="76" fill="${st.neutral}" fill-opacity="0.75" stroke="${p.text}" stroke-width="1.6"/>`
      for (let yy = by - 30; yy < by + 40; yy += 10) {
        body += line(right ? wx + 12 : wx, yy, right ? wx + 22 : wx - 10, yy + 9, p.sub, 1)
      }
    } else if (kind === 'roller') {
      body += `<polygon points="${r1(x)},${by + 4} ${r1(x - 13)},${by + 26} ${r1(x + 13)},${by + 26}" fill="${st.accentSoft}" stroke="${p.text}" stroke-width="1.6" stroke-linejoin="round"/>`
      body += `<circle cx="${r1(x - 6)}" cy="${by + 31}" r="4.5" fill="none" stroke="${p.text}" stroke-width="1.4"/><circle cx="${r1(x + 6)}" cy="${by + 31}" r="4.5" fill="none" stroke="${p.text}" stroke-width="1.4"/>`
      body += line(x - 20, by + 36, x + 20, by + 36, p.text, 1.6)
      body += hatch(x - 20, by + 36, 40, p)
    } else {
      body += `<polygon points="${r1(x)},${by + 4} ${r1(x - 14)},${by + 28} ${r1(x + 14)},${by + 28}" fill="${st.accentSoft}" stroke="${p.text}" stroke-width="1.6" stroke-linejoin="round"/>`
      body += line(x - 22, by + 28, x + 22, by + 28, p.text, 1.6)
      body += hatch(x - 22, by + 28, 44, p)
    }
    if (s.label) body += T(x, by + 62, s.label, { size: 13, weight: 600, fill: p.accent })
  })

  loads.forEach((ld) => {
    const kind = String(ld.kind || ld.type || 'point').toLowerCase()
    if (kind === 'udl') {
      const a = sc(ld.from ?? 0)
      const b = sc(ld.to ?? L)
      const top = by - 46
      body += line(a, top, b, top, p.accent, 1.8)
      const n = Math.max(2, Math.round((b - a) / 18))
      for (let i = 0; i <= n; i++) {
        const x = a + ((b - a) * i) / n
        body += arrow(x, top, x, by - 5, p.accent, 1.6, 7)
      }
      if (ld.label) body += T((a + b) / 2, top - 9, ld.label, { size: 13, weight: 600, fill: p.accent })
    } else if (kind === 'moment') {
      const x = sc(ld.at)
      const r = 20
      const cyy = by - 38
      const cw = String(ld.dir || 'cw').toLowerCase() !== 'ccw'
      // Three-quarter circle with the gap at the bottom, arrowhead at the end.
      const a0 = (cw ? 135 : 45) * (Math.PI / 180)
      const a1 = (cw ? 45 : 135) * (Math.PI / 180)
      const pt = (a) => [x + r * Math.cos(a), cyy - r * Math.sin(a) * -1]
      const sP = pt(a0)
      const eP = pt(a1)
      body += `<path d="M ${r1(sP[0])} ${r1(sP[1])} A ${r} ${r} 0 1 ${cw ? 1 : 0} ${r1(eP[0])} ${r1(eP[1])}" fill="none" stroke="${p.accent}" stroke-width="2.2" stroke-linecap="round"/>`
      const tx = cw ? -Math.sin(a1) * -1 : Math.sin(a1) * -1
      const ty = cw ? Math.cos(a1) : -Math.cos(a1)
      body += arrow(eP[0] - tx * 6, eP[1] - ty * 6, eP[0] + tx * 2, eP[1] + ty * 2, p.accent, 2.2, 9)
      body += line(x, cyy + r, x, by - 4, p.sub, 0.8, '3 3')
      if (ld.label) body += T(x, cyy - r - 9, ld.label, { size: 13, weight: 600, fill: p.accent })
    } else {
      const x = sc(ld.at)
      const up = String(ld.dir || 'down').toLowerCase() === 'up'
      if (up) {
        body += arrow(x, by + 68, x, by + 6, p.accent, 2.4, 10)
        if (ld.label) body += T(x, by + 86, ld.label, { size: 13, weight: 600, fill: p.accent })
      } else {
        body += arrow(x, by - 62, x, by - 4, p.accent, 2.4, 10)
        if (ld.label) body += T(x, by - 70, ld.label, { size: 13, weight: 600, fill: p.accent })
      }
    }
  })

  body += `<rect x="${x0}" y="${by - 4}" width="${x1 - x0}" height="8" rx="1.5" fill="${st.neutral}" stroke="${p.text}" stroke-width="1" filter="${st.shadowSm}"/><rect x="${x0 + 2}" y="${by - 3}" width="${x1 - x0 - 4}" height="2.4" rx="1.2" fill="#ffffff" fill-opacity="0.5"/>`

  // Dimension lines between every support and load position.
  const keys = new Set([0, L])
  supports.forEach((s) => keys.add(clamp(num(s.at, 0), 0, L)))
  loads.forEach((ld) => {
    if (String(ld.kind || ld.type || 'point').toLowerCase() === 'udl') {
      keys.add(clamp(num(ld.from, 0), 0, L))
      keys.add(clamp(num(ld.to, L), 0, L))
    } else keys.add(clamp(num(ld.at, 0), 0, L))
  })
  const ks = Array.from(keys).sort((a, b) => a - b)
  const dy = 232
  body += line(x0, dy, x1, dy, p.sub, 1)
  ks.forEach((k) => {
    body += line(sc(k), dy - 6, sc(k), dy + 6, p.sub, 1.2)
    body += line(sc(k), by + 10, sc(k), dy - 6, p.sub, 0.6, '2 4')
  })
  for (let i = 0; i < ks.length - 1; i++) {
    const a = sc(ks[i])
    const b = sc(ks[i + 1])
    if (b - a >= 26) body += T((a + b) / 2, dy + 19, `${fmt(ks[i + 1] - ks[i])} ${unit}`, { size: 12, fill: p.sub })
  }
  let H = 270
  if (ks.length > 2) {
    const dy2 = 262
    body += line(x0, dy2, x1, dy2, p.sub, 1)
    body += line(x0, dy2 - 6, x0, dy2 + 6, p.sub, 1.2) + line(x1, dy2 - 6, x1, dy2 + 6, p.sub, 1.2)
    body += T(190, dy2 + 19, `${fmt(L)} ${unit}`, { size: 12, weight: 600, fill: p.text })
    H = 300
  }
  return wrap(W, H, body)
}

// ---------------------------------------------------------------------------
// 4. Circuit
// ---------------------------------------------------------------------------
function symbol(kind, p) {
  const s = p.text
  const w = 1.8
  switch (kind) {
    case 'capacitor':
      return `<path d="M-28 0 H-4 M4 0 H28" stroke="${s}" stroke-width="${w}" fill="none"/><path d="M-4 -14 V14 M4 -14 V14" stroke="${s}" stroke-width="2.6" fill="none"/>`
    case 'inductor':
      return `<path d="M-28 0 H-20 a5 5 0 0 1 10 0 a5 5 0 0 1 10 0 a5 5 0 0 1 10 0 a5 5 0 0 1 10 0 H28" stroke="${s}" stroke-width="${w}" fill="none"/>`
    case 'lamp':
      return `<path d="M-28 0 H-11 M11 0 H28" stroke="${s}" stroke-width="${w}" fill="none"/><circle r="11" fill="none" stroke="${s}" stroke-width="${w}"/><path d="M-7.8 -7.8 L7.8 7.8 M-7.8 7.8 L7.8 -7.8" stroke="${s}" stroke-width="1.6"/>`
    case 'switch':
      return `<path d="M-28 0 H-12 M12 0 H28" stroke="${s}" stroke-width="${w}" fill="none"/><path d="M-12 0 L11 -14" stroke="${s}" stroke-width="${w}" fill="none"/><circle cx="-12" r="2.6" fill="${s}"/><circle cx="12" r="2.6" fill="${s}"/>`
    case 'battery':
      return `<path d="M-28 0 H-3 M3 0 H28" stroke="${s}" stroke-width="${w}" fill="none"/><path d="M-3 -15 V15" stroke="${s}" stroke-width="2.8"/><path d="M3 -8 V8" stroke="${s}" stroke-width="2.8"/>`
    case 'ac':
      return `<path d="M-28 0 H-13 M13 0 H28" stroke="${s}" stroke-width="${w}" fill="none"/><circle r="13" fill="none" stroke="${s}" stroke-width="${w}"/><path d="M-8 0 q4 -8 8 0 t8 0" stroke="${s}" stroke-width="1.6" fill="none"/>`
    default:
      return `<path d="M-28 0 H-21 L-16 -9 L-8 9 L0 -9 L8 9 L15 -9 L21 0 H28" stroke="${s}" stroke-width="${w}" fill="none" stroke-linejoin="round"/>`
  }
}

function place(kind, cx, cy, vertical, p) {
  return `<g transform="translate(${r1(cx)} ${r1(cy)})${vertical ? ' rotate(90)' : ''}">${symbol(kind, p)}</g>`
}

function labelLines(x, y, label, p, { anchor = 'middle', size = 12.5 } = {}) {
  const s = String(label ?? '')
  const parts = s.includes(' = ') ? [s.split(' = ')[0], s.split(' = ').slice(1).join(' = ')] : [s]
  return parts.map((t, i) => T(x, y + i * 15, t, { size, anchor, weight: i === 0 && parts.length > 1 ? 600 : 400, fill: p.text })).join('')
}

function circuit(spec, p) {
  const W = 380
  const parts = (Array.isArray(spec.parts) ? spec.parts : Array.isArray(spec.components) ? spec.components : []).slice(0, 6)
  if (!parts.length) throw new Error('The circuit needs at least one part.')
  const src = spec.source || { kind: 'battery' }
  const srcKind = String(src.kind || 'battery').toLowerCase() === 'ac' ? 'ac' : 'battery'
  const layout = String(spec.layout || 'series').toLowerCase()
  const kindOf = (c) => String(c.kind || c.type || 'resistor').toLowerCase()
  const dot = (x, y) => `<circle cx="${r1(x)}" cy="${r1(y)}" r="3.2" fill="${p.text}"/>`
  const wire = (pts) => `<polyline points="${pts.map((q) => q.map(r1).join(',')).join(' ')}" fill="none" stroke="${p.text}" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"/>`
  const L = 50
  const R = 330
  const top = 74
  const st = diagramStyle(p)
  let body = st.defs
  let H

  if (layout === 'parallel') {
    const n = parts.length
    const bot = 214
    const mid = (top + bot) / 2
    const xs = parts.map((_, i) => L + (230 * (i + 1)) / n + 20)
    const last = xs[n - 1]
    body += wire([[L, mid + 28], [L, bot], [last, bot]]) + wire([[L, mid - 28], [L, top], [last, top]])
    body += place(srcKind, L, mid, true, p)
    body += T(L + 24, mid + 4, src.label || '', { size: 12.5, anchor: 'start', weight: 600, fill: p.text })
    parts.forEach((c, i) => {
      const x = xs[i]
      body += wire([[x, top], [x, mid - 28]]) + wire([[x, mid + 28], [x, bot]])
      body += place(kindOf(c), x, mid, true, p)
      body += labelLines(x + 16, mid - 4, c.label || '', p, { anchor: 'start', size: 12 })
      if (i < n - 1) body += dot(x, top) + dot(x, bot)
      else body += dot(x, top) + dot(x, bot)
    })
    H = bot + 40
  } else {
    const maxBranches = Math.max(1, ...parts.map((c) => (Array.isArray(c.parallel) ? c.parallel.length : 1)))
    const bot = Math.max(214, top + (maxBranches - 1) * 54 + 52)
    const mid = (top + bot) / 2
    const n = parts.length
    // Left side: source. Right side and bottom: plain wire.
    body += wire([[L, mid - 28], [L, top], [R, top], [R, bot], [L, bot], [L, mid + 28]])
    body += place(srcKind, L, mid, true, p)
    body += T(L + 24, mid + 4, src.label || '', { size: 12.5, anchor: 'start', weight: 600, fill: p.text })
    parts.forEach((c, i) => {
      const cx = L + (280 * (i + 1)) / (n + 1)
      if (Array.isArray(c.parallel) && c.parallel.length) {
        const br = c.parallel.slice(0, 4)
        const lx = cx - 44
        const rx = cx + 44
        const lastY = top + (br.length - 1) * 54
        body += wire([[lx, top], [lx, lastY]]) + wire([[rx, top], [rx, lastY]])
        br.forEach((b, j) => {
          const y = top + j * 54
          body += wire([[lx, y], [cx - 28, y]]) + wire([[cx + 28, y], [rx, y]])
          body += place(kindOf(b), cx, y, false, p)
          body += j === 0 ? labelLines(cx, y - 24 - (String(b.label || '').includes(' = ') ? 15 : 0), b.label || '', p) : labelLines(cx, y + 26, b.label || '', p)
          if (j > 0) body += dot(lx, y) + dot(rx, y)
        })
        body += dot(lx, top) + dot(rx, top)
      } else {
        body += place(kindOf(c), cx, top, false, p)
        body += labelLines(cx, top - 24 - (String(c.label || '').includes(' = ') ? 15 : 0), c.label || '', p)
      }
    })
    H = bot + 40
  }
  return wrap(W, H, body)
}

// ---------------------------------------------------------------------------
// 5. Thin lens ray diagram
// ---------------------------------------------------------------------------
function lens(spec, p) {
  const f = num(spec.f, 0)
  const u = num(spec.u, 0)
  const h = num(spec.h, 3)
  const hGiven = spec.h !== undefined && spec.h !== null && spec.h !== ''
  if (!f || !(u > 0)) throw new Error('A lens diagram needs a focal length f and an object distance u > 0.')
  const unit = spec.unit ? String(spec.unit) : 'cm'
  const W = 380
  const H = 330
  const lx = 190
  const ay = 150
  const atFocus = Math.abs(1 / f - 1 / u) < 1e-9
  const v = atFocus ? Infinity : 1 / (1 / f - 1 / u)
  const hi = atFocus ? 0 : (-h * v) / u
  const extent = Math.max(u, atFocus ? 0 : Math.min(Math.abs(v), 4 * Math.abs(f) + u), 2.2 * Math.abs(f)) * 1.1
  const sx = 160 / extent
  const hmax = Math.max(Math.abs(h), atFocus ? 0 : Math.min(Math.abs(hi), 3 * Math.abs(h)))
  const sy = 68 / (hmax || 1)
  const X = (x) => lx + x * sx
  const Y = (y) => ay - y * sy
  const real = !atFocus && v > 0
  const st = diagramStyle(p)
  let body = st.defs
  const clipR = 362
  const clipL = 18
  // Extends a ray (point + direction in data units) to the image edge.
  const extend = (x0, y0, dx, dy) => {
    let t = (clipR - X(x0)) / (dx * sx)
    if (Math.abs(dy) > 1e-9) {
      const lim = dy > 0 ? (ay - 22) / sy : (ay - 236) / sy
      const t2 = (lim - y0) / dy
      if (t2 > 0 && t2 < t) t = t2
    }
    return [x0 + dx * t, y0 + dy * t]
  }

  body += line(clipL, ay, clipR, ay, p.sub, 1.2)
  // Lens
  const lh = Math.min(100, Math.max(Math.abs(h) * sy, Math.abs(hi) * sy) + 24)
  const bulge = f > 0 ? 12 : 4
  body += `<path d="M ${lx} ${ay - lh} Q ${lx + bulge} ${ay} ${lx} ${ay + lh} Q ${lx - bulge} ${ay} ${lx} ${ay - lh} Z" fill="${st.glass}" stroke="${p.accent}" stroke-opacity="0.55" stroke-width="1.2" filter="${st.shadowSm}"/>`
  body += line(lx, ay - lh, lx, ay + lh, p.text, 2.2)
  if (f > 0) {
    body += `<polygon points="${lx},${ay - lh - 2} ${lx - 6},${ay - lh + 10} ${lx + 6},${ay - lh + 10}" fill="${p.text}"/><polygon points="${lx},${ay + lh + 2} ${lx - 6},${ay + lh - 10} ${lx + 6},${ay + lh - 10}" fill="${p.text}"/>`
  } else {
    body += `<polygon points="${lx},${ay - lh + 10} ${lx - 6},${ay - lh - 2} ${lx + 6},${ay - lh - 2}" fill="${p.text}"/><polygon points="${lx},${ay + lh - 10} ${lx - 6},${ay + lh + 2} ${lx + 6},${ay + lh + 2}" fill="${p.text}"/>`
  }
  // Focal points
  ;[[-f, 'F'], [f, 'F\u2032']].forEach(([x, t]) => {
    body += `<circle cx="${r1(X(x))}" cy="${ay}" r="3.2" fill="${p.sub}"/>`
    body += T(X(x), ay + 18, t, { size: 12, fill: p.sub })
  })

  const rayCol = p.accent
  const virtCol = p.accent
  // Object
  body += arrow(X(-u), ay, X(-u), Y(h), p.text, 2.6, 9)
  body += T(X(-u), h >= 0 ? Y(h) - 8 : Y(h) + 16, 'Object', { size: 12, fill: p.text, weight: 600 })

  // Ray 1: parallel to the axis, then through (or away from) the far focus.
  const s = Math.sign(f)
  const d1 = [s * f, -s * h]
  const end1 = extend(0, h, d1[0], d1[1])
  body += line(X(-u), Y(h), lx, Y(h), rayCol, 1.8)
  body += line(lx, Y(h), X(end1[0]), Y(end1[1]), rayCol, 1.8)
  // Ray 2: straight through the centre of the lens.
  const d2 = [u, -h]
  const end2 = extend(0, 0, d2[0], d2[1])
  body += line(X(-u), Y(h), X(end2[0]), Y(end2[1]), rayCol, 1.8)

  if (!atFocus) {
    if (v < 0) {
      // Virtual image: dotted back-extensions meet on the object side.
      body += line(lx, Y(h), X(v), Y(hi), virtCol, 1.4, '5 4')
      body += arrow(X(v), ay, X(v), Y(hi), virtCol, 2.2, 9)
    } else {
      body += arrow(X(v), ay, X(v), Y(hi), virtCol, 2.6, 9)
    }
    if (v < 0) body += T(X(v), ay + 34, 'Virtual image', { size: 12, fill: p.accent, weight: 600 })
    else body += T(X(v), ay - 9, 'Image', { size: 12, fill: p.accent, weight: 600 })
  } else {
    body += T(280, 40, 'Object at F: rays leave parallel, image at infinity', { size: 12, fill: p.accent })
  }

  const m = atFocus ? null : -v / u
  body += T(190, 262, `f = ${fmt(f)} ${unit} (${f > 0 ? 'converging' : 'diverging'})   u = ${fmt(u)} ${unit}`, { size: 13, weight: 600, fill: p.text })
  if (!atFocus) {
    body += T(190, 282, `v = ${fmt(v)} ${unit}   m = ${fmt(m)}${hGiven ? `   h\u2032 = ${fmt(hi)} ${unit}` : ''}`, { size: 13, weight: 600, fill: p.accent })
    const nature = `${real ? 'Real' : 'Virtual'}, ${hi < 0 ? 'inverted' : 'upright'}, ${Math.abs(m) > 1.0001 ? 'magnified' : Math.abs(m) < 0.9999 ? 'diminished' : 'same size'}`
    body += T(190, 302, nature, { size: 12, fill: p.sub })
  }
  return wrap(W, H, body)
}

// ---------------------------------------------------------------------------
// 6. Waves: transverse (crest, trough, amplitude, wavelength), longitudinal
//    (compressions and rarefactions) and standing waves (nodes and antinodes).
//    Every curve is computed point by point, so it is a true smooth sine curve,
//    and every label sits on the exact point it names.
// ---------------------------------------------------------------------------
function wave(spec, p) {
  const kindRaw = String(spec.kind || spec.wave || spec.waveType || 'transverse').toLowerCase()
  const kind = /long|compress|sound/.test(kindRaw) ? 'longitudinal' : /stand|station/.test(kindRaw) ? 'standing' : 'transverse'
  const unit = spec.unit ? String(spec.unit) : ''
  const hasA = spec.amplitude !== undefined && spec.amplitude !== null && spec.amplitude !== '' && Number.isFinite(Number(spec.amplitude))
  const hasL = spec.wavelength !== undefined && spec.wavelength !== null && spec.wavelength !== '' && Number.isFinite(Number(spec.wavelength))
  const aTxt = hasA ? `Amplitude (A = ${fmt(Number(spec.amplitude))}${unit ? ' ' + unit : ''})` : 'Amplitude (A)'
  const lTxt = hasL ? `Wavelength (\u03BB = ${fmt(Number(spec.wavelength))}${unit ? ' ' + unit : ''})` : 'Wavelength (\u03BB)'
  const show = Array.isArray(spec.show) ? spec.show.map((s) => String(s).toLowerCase()) : null
  const want = (name) => !show || show.some((s) => s.includes(name))
  const W = 380
  const left = 52
  const L = 300 // length of the wave in drawing units
  const title = spec.title ? String(spec.title) : ''
  const titleH = title ? 24 : 0
  const st = diagramStyle(p)
  let body = st.defs
  if (title) body += T(W / 2, 18, title, { size: 14, weight: 700, fill: p.text })

  if (kind === 'transverse') {
    const cycles = clamp(Math.round(num(spec.cycles, 2)), 2, 4)
    const A = 56
    const lam = L / cycles
    const y0 = titleH + 76 + A
    const H = y0 + A + 64
    // equilibrium (rest) line
    if (want('equilibrium') || want('rest')) {
      body += line(left - 6, y0, left + L + 10, y0, p.sub, 1.3, '6 4')
      body += T(left + 2, y0 + 15, 'Equilibrium', { size: 12, fill: p.sub, anchor: 'start', halo: p.bg })
    }
    // the curve: y = A sin(2 pi x / lambda), computed every pixel
    let d = ''
    for (let i = 0; i <= L; i++) {
      const x = left + i
      const y = y0 - A * Math.sin((2 * Math.PI * i) / lam)
      d += `${i ? 'L' : 'M'}${r1(x)} ${r1(y)}`
    }
    body += `<path d="${d}" fill="none" stroke="${p.accent}" stroke-width="2.8" stroke-linejoin="round" stroke-linecap="round"/>`
    const crest1 = left + lam / 4
    const crest2 = left + (5 * lam) / 4
    const trough1 = left + (3 * lam) / 4
    // crest and trough
    if (want('crest')) {
      body += `<circle cx="${r1(crest1)}" cy="${r1(y0 - A)}" r="4.6" fill="${st.sphere}" stroke="${p.accent}" stroke-width="1.5"/>`
      body += T(crest1, y0 - A - 9, 'Crest', { size: 12.5, weight: 700, fill: p.text })
    }
    if (want('trough')) {
      body += `<circle cx="${r1(trough1)}" cy="${r1(y0 + A)}" r="4.6" fill="${st.sphere}" stroke="${p.accent}" stroke-width="1.5"/>`
      body += T(trough1, y0 + A + 19, 'Trough', { size: 12.5, weight: 700, fill: p.text })
    }
    // amplitude: from the rest line to the crest level, at the left edge
    if (want('amplitude')) {
      const ax = left - 16
      body += line(ax, y0 - A, crest1 - 5, y0 - A, p.sub, 1, '3 3')
      body += arrow(ax, y0 - A / 2 + 0.01, ax, y0 - A, p.text, 1.6, 7)
      body += arrow(ax, y0 - A / 2 - 0.01, ax, y0, p.text, 1.6, 7)
      body += `<g transform="rotate(-90 ${ax - 9} ${r1(y0 - A / 2)})">${T(ax - 9, y0 - A / 2 + 4, aTxt, { size: 11.5, weight: 600, fill: p.text })}</g>`
    }
    // wavelength: crest to the next crest
    if (want('wavelength') && crest2 <= left + L + 1) {
      const wy = y0 - A - 34
      body += line(crest1, y0 - A - 27, crest1, wy - 5, p.sub, 1, '3 3')
      body += line(crest2, y0 - A - 4, crest2, wy - 5, p.sub, 1, '3 3')
      body += arrow(crest1 + (crest2 - crest1) / 2 + 0.01, wy, crest2, wy, p.text, 1.6, 7)
      body += arrow(crest1 + (crest2 - crest1) / 2 - 0.01, wy, crest1, wy, p.text, 1.6, 7)
      body += T((crest1 + crest2) / 2, wy - 7, lTxt, { size: 12, weight: 600, fill: p.text })
    }
    // direction of travel
    if (want('direction')) {
      const dy = H - 18
      body += arrow(left + L / 2 - 50, dy, left + L / 2 + 50, dy, p.sub, 2, 9)
      body += T(left + L / 2, dy - 7, 'Direction of wave travel', { size: 12, fill: p.sub })
    }
    return wrap(W, H, body)
  }

  if (kind === 'longitudinal') {
    const cycles = clamp(Math.round(num(spec.cycles, 3)), 2, 4)
    const lam = L / cycles
    const y0 = titleH + 90
    const half = 26
    const H = y0 + half + 78
    const a = lam * 0.12 // displacement amplitude of the particles (0.12 of a wavelength keeps the lines apart)
    const N = 70
    // particles: u is the rest position, the real position is u + a sin(2 pi u / lambda)
    for (let i = 0; i <= N; i++) {
      const u = (i / N) * L
      const x = left + u + a * Math.sin((2 * Math.PI * u) / lam)
      body += line(x, y0 - half, x, y0 + half, p.accent, 1.6)
    }
    // dense places (compressions) are at u = lambda/2, 3 lambda/2 ...; thin places (rarefactions) at u = lambda, 2 lambda ...
    const comp = []
    const rare = []
    for (let k = 0; k < cycles; k++) comp.push(left + (k + 0.5) * lam)
    for (let k = 1; k <= cycles; k++) if (k * lam < L - 6) rare.push(left + k * lam)
    if (want('compression')) comp.forEach((cx, i) => { if (i < 2 || comp.length <= 3) body += T(cx, y0 - half - 8, 'Compression', { size: 11.5, weight: 700, fill: p.text }) })
    if (want('rarefaction')) rare.forEach((rx, i) => { if (i < 2) body += T(rx, y0 + half + 17, 'Rarefaction', { size: 11.5, weight: 700, fill: p.text }) })
    if (want('wavelength') && comp.length >= 2) {
      const wy = y0 - half - 30
      const c1 = comp[0]
      const c2 = comp[1]
      body += line(c1, y0 - half - 20, c1, wy - 4, p.sub, 1, '3 3')
      body += line(c2, y0 - half - 20, c2, wy - 4, p.sub, 1, '3 3')
      body += arrow((c1 + c2) / 2 + 0.01, wy, c2, wy, p.text, 1.6, 7)
      body += arrow((c1 + c2) / 2 - 0.01, wy, c1, wy, p.text, 1.6, 7)
      body += T((c1 + c2) / 2, wy - 7, lTxt, { size: 12, weight: 600, fill: p.text })
    }
    if (want('direction')) {
      const dy = H - 34
      body += arrow(left + L / 2 - 50, dy, left + L / 2 + 50, dy, p.sub, 2, 9)
      body += T(left + L / 2, dy - 7, 'Direction of wave travel', { size: 12, fill: p.sub })
      body += T(left + L / 2, dy + 17, 'Particles vibrate back and forth, parallel to this', { size: 12, fill: p.sub })
    }
    return wrap(W, H, body)
  }

  // standing wave: nodes (no movement) and antinodes (largest movement)
  const loops = clamp(Math.round(num(spec.loops, num(spec.cycles, 3))), 2, 6)
  const A = 52
  const y0 = titleH + 74 + A
  const H = y0 + A + 62
  const lenLoop = L / loops
  let dUp = ''
  let dDown = ''
  for (let i = 0; i <= L; i++) {
    const s = Math.sin((Math.PI * loops * i) / L)
    dUp += `${i ? 'L' : 'M'}${r1(left + i)} ${r1(y0 - A * s)}`
    dDown += `${i ? 'L' : 'M'}${r1(left + i)} ${r1(y0 + A * s)}`
  }
  body += line(left - 6, y0, left + L + 6, y0, p.sub, 1.2, '6 4')
  body += `<path d="${dUp}" fill="none" stroke="${p.accent}" stroke-width="2.8" stroke-linejoin="round" stroke-linecap="round"/>`
  body += `<path d="${dDown}" fill="none" stroke="${p.accent}" stroke-width="2" stroke-dasharray="6 4" stroke-linejoin="round" stroke-linecap="round" opacity="0.75"/>`
  for (let k = 0; k <= loops; k++) {
    const nx = left + k * lenLoop
    body += `<circle cx="${r1(nx)}" cy="${r1(y0)}" r="3.8" fill="${p.bg}" stroke="${p.text}" stroke-width="1.8"/>`
  }
  if (want('node')) body += T(left - 9, y0 + 4, 'Node', { size: 12, weight: 700, fill: p.text, anchor: 'end', halo: p.bg })
  const antiX = left + 0.5 * lenLoop
  if (want('antinode')) {
    body += `<circle cx="${r1(antiX)}" cy="${r1(y0 - A)}" r="4.6" fill="${st.sphere}" stroke="${p.accent}" stroke-width="1.5"/>`
    body += T(antiX, y0 - A - 9, 'Antinode', { size: 12, weight: 700, fill: p.text })
  }
  if (want('wavelength') && loops >= 2) {
    const wy = y0 - A - 34
    const x1 = left
    const x2 = left + 2 * lenLoop
    body += line(x1, y0 - 6, x1, wy - 5, p.sub, 1, '3 3')
    body += line(x2, y0 - 6, x2, wy - 5, p.sub, 1, '3 3')
    body += arrow((x1 + x2) / 2 + 0.01, wy, x2, wy, p.text, 1.6, 7)
    body += arrow((x1 + x2) / 2 - 0.01, wy, x1, wy, p.text, 1.6, 7)
    body += T((x1 + x2) / 2, wy - 7, hasL ? lTxt : 'Wavelength (\u03BB = 2 loops)', { size: 12, weight: 600, fill: p.text })
  }
  body += T(left + L / 2, H - 14, 'Solid and dashed: the two extreme positions', { size: 12, fill: p.sub })
  return wrap(W, H, body)
}

// ---------------------------------------------------------------------------
// 7. Projectile motion: exact path, maximum height, range and time of flight
// ---------------------------------------------------------------------------
function projectile(spec, p) {
  const v0 = num(spec.v0, 0)
  const ang = clamp(num(spec.angle, 45), -80, 89)
  const g = num(spec.g, 9.8) || 9.8
  const h0 = Math.max(0, num(spec.h0, 0))
  const unit = spec.unit ? String(spec.unit) : 'm'
  if (!(v0 > 0)) throw new Error('A projectile diagram needs a launch speed v0 greater than 0.')
  const th = (ang * Math.PI) / 180
  const vx = v0 * Math.cos(th)
  const vy = v0 * Math.sin(th)
  const disc = vy * vy + 2 * g * h0
  if (disc < 0) throw new Error('This projectile never reaches the ground.')
  const Tf = (vy + Math.sqrt(disc)) / g
  if (!(Tf > 0)) throw new Error('This projectile never leaves the ground.')
  const R = vx * Tf
  const tp = vy > 0 ? vy / g : 0
  const Hm = h0 + (vy > 0 ? (vy * vy) / (2 * g) : 0)
  const W = 380
  const left = 66
  const pw = 274
  const titleH = spec.title ? 24 : 0
  const s = Math.min(pw / R, 140 / Math.max(Hm, 1e-9))
  const top = titleH + 50
  const groundY = top + Hm * s + 8
  const H = Math.round(groundY + 82)
  const st = diagramStyle(p)
  let body = st.defs
  if (spec.title) body += T(W / 2, 18, String(spec.title), { size: 14, weight: 700, fill: p.text })
  body += line(left - 14, groundY, left + R * s + 18, groundY, p.sub, 1.6)
  const ly = groundY - h0 * s
  if (h0 > 0) {
    body += line(left, ly, left, groundY, p.sub, 1.2, '4 3')
    body += T(left - 6, groundY - ly < 26 ? groundY + 17 : (ly + groundY) / 2 + 4, `h_0 = ${fmt(h0)} ${unit}`, { size: 11.5, fill: p.sub, anchor: 'end', halo: p.bg })
  }
  let d = ''
  const N = 180
  for (let i = 0; i <= N; i++) {
    const t = (Tf * i) / N
    const x = left + vx * t * s
    const y = groundY - (h0 + vy * t - 0.5 * g * t * t) * s
    d += `${i ? 'L' : 'M'}${r1(x)} ${r1(y)}`
  }
  body += `<path d="${d}L${r1(left + R * s)} ${r1(groundY)}L${left} ${r1(groundY)}Z" fill="${st.accentSoft}" fill-opacity="0.55" stroke="none"/>`
  body += `<path d="${d}" fill="none" stroke="${p.accent}" stroke-width="2.8" stroke-linejoin="round" stroke-linecap="round"/>`
  body += `<circle cx="${left}" cy="${r1(ly)}" r="7" fill="${st.sphere}" stroke="${p.accent}" stroke-width="1.2" filter="${st.shadowSm}"/>`
  // launch velocity and angle
  const vl = 48
  const tx = left + vl * Math.cos(th)
  const ty = ly - vl * Math.sin(th)
  body += arrow(left, ly, tx, ty, p.text, 2.2, 9)
  body += T(tx - 4, ty - 8, `v_0 = ${fmt(v0)} ${unit}/s`, { size: 12, weight: 600, fill: p.text, anchor: 'end', halo: p.bg })
  if (Math.abs(ang) > 0.5) {
    let a = ''
    for (let i = 0; i <= 30; i++) {
      const aa = (th * i) / 30
      a += `${i ? 'L' : 'M'}${r1(left + 28 * Math.cos(aa))} ${r1(ly - 28 * Math.sin(aa))}`
    }
    body += `<path d="${a}" fill="none" stroke="${p.sub}" stroke-width="1.4"/>`
    body += T(left + 36, ly - (th > 0 ? 6 : -14), `\u03B8 = ${fmt(ang)}\u00B0`, { size: 11.5, fill: p.sub, anchor: 'start', halo: p.bg })
  }
  // maximum height
  if (vy > 0) {
    const mxp = left + vx * tp * s
    const myp = groundY - Hm * s
    body += line(mxp, myp, mxp, groundY, p.sub, 1.2, '4 3')
    body += `<circle cx="${r1(mxp)}" cy="${r1(myp)}" r="4.6" fill="${st.sphere}" stroke="${p.accent}" stroke-width="1.5"/>`
    body += T(mxp, myp - 11, `H = ${fmt(Hm, 4)} ${unit}`, { size: 12, weight: 700, fill: p.text, halo: p.bg })
  }
  // landing point and range
  const lx = left + R * s
  body += `<circle cx="${r1(lx)}" cy="${r1(groundY)}" r="4.6" fill="${st.sphere}" stroke="${p.accent}" stroke-width="1.5"/>`
  const ry = groundY + 22
  body += line(left, groundY + 4, left, ry + 5, p.sub, 1, '3 3')
  body += line(lx, groundY + 4, lx, ry + 5, p.sub, 1, '3 3')
  body += arrow((left + lx) / 2 + 0.01, ry, lx, ry, p.text, 1.6, 7)
  body += arrow((left + lx) / 2 - 0.01, ry, left, ry, p.text, 1.6, 7)
  body += T((left + lx) / 2, ry + 16, `Range R = ${fmt(R, 4)} ${unit}`, { size: 12, weight: 600, fill: p.text })
  body += T(W / 2, H - 10, `Time of flight T = ${fmt(Tf, 4)} s   (g = ${fmt(g)} ${unit}/s^2)`, { size: 12, fill: p.sub })
  return wrap(W, H, body)
}

// ---------------------------------------------------------------------------
// 8. Spherical mirror ray diagram (concave f > 0, convex f < 0)
// ---------------------------------------------------------------------------
function mirror(spec, p) {
  let f = num(spec.f, 0)
  const u = num(spec.u, 0)
  const h = num(spec.h, 3)
  const hGiven = spec.h !== undefined && spec.h !== null && spec.h !== ''
  if (/convex|diverg/.test(String(spec.kind || spec.mirror || spec.type || '')) && f > 0) f = -f
  if (!f || !(u > 0)) throw new Error('A mirror diagram needs a focal length f and an object distance u greater than 0.')
  const unit = spec.unit ? String(spec.unit) : 'cm'
  const W = 380
  const H = 330
  const mx = 250
  const ay = 150
  const atFocus = Math.abs(1 / f - 1 / u) < 1e-9
  const v = atFocus ? Infinity : 1 / (1 / f - 1 / u) // distance in front of the mirror (negative = behind it)
  const hi = atFocus ? 0 : (-h * v) / u
  const front = Math.max(u, !atFocus && v > 0 ? Math.min(v, 5 * Math.abs(f) + u) : 0, 2 * Math.abs(f)) * 1.1
  const behind = !atFocus && v < 0 ? Math.min(-v, 4 * Math.abs(f)) * 1.05 : f < 0 ? Math.abs(f) * 2.2 : 0
  const sx = Math.min(215 / front, behind > 0 ? 100 / behind : Infinity)
  const hmax = Math.max(Math.abs(h), atFocus ? 0 : Math.min(Math.abs(hi), 3 * Math.abs(h)))
  const sy = 62 / (hmax || 1)
  const X = (dd) => mx - dd * sx
  const Y = (yy) => ay - yy * sy
  const yLim = 122 / sy
  const real = !atFocus && v > 0
  const bulgePx = f > 0 ? 15 : -15
  // x on the page where a ray at height py meets the curved mirror
  const hitX = (py) => mx + bulgePx * Math.max(0, 1 - ((py - ay) / 82) * ((py - ay) / 82))
  const XD = (dd, py) => (dd === 0 ? hitX(py) : X(dd))
  const st = diagramStyle(p)
  let body = st.defs
  body += line(X(front), ay, mx + Math.max(behind, 40) * sx > 366 ? 366 : mx + Math.max(behind, 40) * sx, ay, p.sub, 1.2)
  // the mirror: a smooth curve with hatching behind it
  const bulge = f > 0 ? 15 : -15
  let md = `M${mx} ${ay - 82} Q${mx + 2 * bulge} ${ay} ${mx} ${ay + 82}`
  body += `<path d="${md}" fill="none" stroke="${p.text}" stroke-width="3" stroke-linecap="round"/>`
  for (let i = -7; i <= 7; i++) {
    const tt = (i / 7.5 + 1) / 2
    const bx = (1 - tt) * (1 - tt) * mx + 2 * (1 - tt) * tt * (mx + 2 * bulge) + tt * tt * mx
    const by = (1 - tt) * (1 - tt) * (ay - 82) + 2 * (1 - tt) * tt * ay + tt * tt * (ay + 82)
    body += line(bx, by, bx + 9, by + 7, p.sub, 1)
  }
  // focal point and centre of curvature
  ;[[f, 'F'], [2 * f, 'C']].forEach(([dd, nm]) => {
    const px = X(dd)
    if (px < 14 || px > 366) return
    body += `<circle cx="${r1(px)}" cy="${ay}" r="3" fill="${p.sub}"/>`
    body += T(px, ay + 17, nm, { size: 12, weight: 600, fill: p.sub, halo: p.bg })
  })
  // object
  body += arrow(X(u), ay, X(u), Y(h), p.text, 2.6, 9)
  body += T(X(u), ay + 32, 'Object', { size: 11.5, fill: p.text })
  // rays: a straight line y = y0 + m d, drawn only where it stays on the page
  const clip = (y0, m, a, b) => {
    let lo = Math.min(a, b)
    let hi2 = Math.max(a, b)
    if (Math.abs(m) < 1e-12) return Math.abs(y0) <= yLim ? [lo, hi2] : null
    const d1 = (-yLim - y0) / m
    const d2 = (yLim - y0) / m
    lo = Math.max(lo, Math.min(d1, d2))
    hi2 = Math.min(hi2, Math.max(d1, d2))
    return lo < hi2 ? [lo, hi2] : null
  }
  const draw = (y0, m, a, b, color, dash) => {
    const c = clip(y0, m, a, b)
    if (!c) return ''
    return line(XD(c[0], Y(y0 + m * c[0])), Y(y0 + m * c[0]), XD(c[1], Y(y0 + m * c[1])), Y(y0 + m * c[1]), color, 1.8, dash)
  }
  const reach = front * 0.98
  const back = !atFocus && v < 0 ? v : f < 0 ? f : 0
  const rays = []
  rays.push({ inc: [[u, h], [0, h]], y0: h, m: -h / f }) // parallel ray, reflected through F
  if (!atFocus) rays.push({ inc: [[u, h], [0, (h * -f) / (u - f)]], y0: (h * -f) / (u - f), m: 0 }) // ray through F, reflected parallel
  rays.push({ inc: [[u, h], [0, 0]], y0: 0, m: -h / u }) // ray to the pole
  rays.forEach((r) => {
    body += line(X(r.inc[0][0]), Y(r.inc[0][1]), hitX(Y(r.inc[1][1])), Y(r.inc[1][1]), p.text, 1.8)
    body += draw(r.y0, r.m, 0, reach, p.accent)
    if (back < 0) body += draw(r.y0, r.m, back, 0, p.accent, '5 4')
  })
  // image
  if (!atFocus && Math.abs(hi) > 1e-9 && Math.abs(v) < 1e5) {
    const ix = X(v)
    if (ix > 8 && ix < 372) {
      if (real) body += arrow(ix, ay, ix, Y(hi), p.accent, 2.6, 9)
      else {
        body += line(ix, ay, ix, Y(hi) + (hi > 0 ? 7 : -7), p.accent, 2.6, '5 3')
        body += arrow(ix, Y(hi) + (hi > 0 ? 8 : -8), ix, Y(hi), p.accent, 2.6, 9)
      }
      body += T(Math.min(ix, 346), hi > 0 ? Y(hi) - 8 : Y(hi) + 16, 'Image', { size: 11.5, weight: 600, fill: p.accent, halo: p.bg })
    }
  } else if (atFocus) body += T(150, 40, 'Object at F: reflected rays are parallel, image at infinity', { size: 12, fill: p.accent })
  body += T(190, 262, `f = ${fmt(f)} ${unit} (${f > 0 ? 'concave' : 'convex'})   u = ${fmt(u)} ${unit}`, { size: 13, weight: 600, fill: p.text })
  if (!atFocus) {
    const m = -v / u
    body += T(190, 282, `v = ${fmt(v)} ${unit}   m = ${fmt(m)}${hGiven ? `   h\u2032 = ${fmt(hi)} ${unit}` : ''}`, { size: 13, weight: 600, fill: p.accent })
    body += T(190, 302, `${real ? 'Real' : 'Virtual'}, ${hi < 0 ? 'inverted' : 'upright'}, ${Math.abs(m) > 1.0001 ? 'magnified' : Math.abs(m) < 0.9999 ? 'diminished' : 'same size'}`, { size: 12, fill: p.sub })
  }
  return wrap(W, H, body)
}

// ---------------------------------------------------------------------------
// 9. Sketch: a general drawing from simple parts (smooth curves, arrows, arcs,
//    shapes, dimension lines, labels). Works for any subject. Every curve is
//    smoothed in code, so a curved line is always a clean, continuous curve.
// ---------------------------------------------------------------------------
function smoothPath(pts, closed) {
  const n = pts.length
  if (n < 2) return ''
  if (n === 2) return `M${r1(pts[0][0])} ${r1(pts[0][1])}L${r1(pts[1][0])} ${r1(pts[1][1])}`
  const at = (i) => (closed ? pts[((i % n) + n) % n] : pts[clamp(i, 0, n - 1)])
  let d = `M${r1(pts[0][0])} ${r1(pts[0][1])}`
  const segs = closed ? n : n - 1
  for (let i = 0; i < segs; i++) {
    const p0 = at(i - 1)
    const p1 = at(i)
    const p2 = at(i + 1)
    const p3 = at(i + 2)
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6]
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6]
    d += `C${r1(c1[0])} ${r1(c1[1])} ${r1(c2[0])} ${r1(c2[1])} ${r1(p2[0])} ${r1(p2[1])}`
  }
  return d + (closed ? 'Z' : '')
}

function sketch(spec, p) {
  const W = 380
  const H = clamp(Math.round(num(spec.height, 300)), 120, 460)
  const items = Array.isArray(spec.items) ? spec.items.slice(0, 160) : []
  const col = (c, dflt) => {
    const k = String(c || dflt || 'text').toLowerCase()
    return k === 'accent' ? p.accent : k === 'muted' || k === 'sub' || k === 'grey' || k === 'gray' ? p.sub : k === 'none' ? 'none' : p.text
  }
  const pt = (a) => (Array.isArray(a) && a.length >= 2 && Number.isFinite(Number(a[0])) && Number.isFinite(Number(a[1])) ? [clamp(Number(a[0]), -30, W + 30), clamp(Number(a[1]), -30, H + 30)] : null)
  const pts = (a) => (Array.isArray(a) ? a.map(pt).filter(Boolean).slice(0, 80) : [])
  const wd = (it, d) => clamp(num(it.w, d), 0.5, 6)
  const dash = (it) => (it.dashed ? ' stroke-dasharray="6 4"' : '')
  const st = diagramStyle(p)
  let body = st.defs
  let drawn = 0
  if (spec.title) body += T(W / 2, 18, String(spec.title), { size: 14, weight: 700, fill: p.text })
  items.forEach((it) => {
    if (!it || typeof it !== 'object') return
    const k = String(it.k || it.kind || it.type || '').toLowerCase()
    const c = col(it.color, 'text')
    const fill = col(it.fill, 'none')
    const fo = it.fill && it.fill !== 'none' && it.opacity === undefined ? ' fill-opacity="0.85"' : it.opacity !== undefined ? ` fill-opacity="${clamp(num(it.opacity, 1), 0, 1)}"` : ''
    if (k === 'curve' || k === 'spline') {
      const a = pts(it.pts || it.points)
      if (a.length < 2) return
      const closed = !!it.closed
      body += `<path d="${smoothPath(a, closed)}" fill="${closed ? fill : 'none'}"${closed ? fo : ''} stroke="${c}" stroke-width="${wd(it, 2.4)}" stroke-linejoin="round" stroke-linecap="round"${dash(it)}/>`
      const ar = String(it.arrow || '')
      if (!closed && (ar === 'end' || ar === 'both')) {
        const e = a[a.length - 1]
        const b = a[a.length - 2]
        const L = Math.hypot(e[0] - b[0], e[1] - b[1]) || 1
        body += arrow(e[0] - ((e[0] - b[0]) / L) * 3, e[1] - ((e[1] - b[1]) / L) * 3, e[0], e[1], c, wd(it, 2.4), 9)
      }
      if (!closed && (ar === 'start' || ar === 'both')) {
        const e = a[0]
        const b = a[1]
        const L = Math.hypot(e[0] - b[0], e[1] - b[1]) || 1
        body += arrow(e[0] - ((e[0] - b[0]) / L) * 3, e[1] - ((e[1] - b[1]) / L) * 3, e[0], e[1], c, wd(it, 2.4), 9)
      }
    } else if (k === 'line' || k === 'arrow') {
      const a = pt(it.from)
      const b = pt(it.to)
      if (!a || !b) return
      const ar = String(it.arrow || (k === 'arrow' ? 'end' : ''))
      if (ar === 'end' || ar === 'both') body += arrow(a[0], a[1], b[0], b[1], c, wd(it, 2.2), 9)
      else body += line(a[0], a[1], b[0], b[1], c, wd(it, 2), it.dashed ? '6 4' : undefined)
      if (ar === 'start' || ar === 'both') body += arrow(b[0], b[1], a[0], a[1], c, wd(it, 2.2), 9)
    } else if (k === 'poly' || k === 'polygon' || k === 'polyline') {
      const a = pts(it.pts || it.points)
      if (a.length < 2) return
      const closed = it.closed !== false && k !== 'polyline'
      body += `<path d="M${a.map((q) => `${r1(q[0])} ${r1(q[1])}`).join('L')}${closed ? 'Z' : ''}" fill="${closed ? fill : 'none'}"${closed ? fo : ''} stroke="${c}" stroke-width="${wd(it, 2)}" stroke-linejoin="round"${dash(it)}/>`
    } else if (k === 'circle') {
      const a = pt(it.c || it.at)
      const r = clamp(num(it.r, 20), 1, 300)
      if (!a) return
      body += `<circle cx="${r1(a[0])}" cy="${r1(a[1])}" r="${r1(r)}" fill="${fill}"${fo} stroke="${c}" stroke-width="${wd(it, 2)}"${dash(it)}/>`
    } else if (k === 'ellipse') {
      const a = pt(it.c || it.at)
      if (!a) return
      const rot = num(it.rot, 0)
      body += `<ellipse cx="${r1(a[0])}" cy="${r1(a[1])}" rx="${r1(clamp(num(it.rx, 30), 1, 300))}" ry="${r1(clamp(num(it.ry, 18), 1, 300))}"${rot ? ` transform="rotate(${r1(rot)} ${r1(a[0])} ${r1(a[1])})"` : ''} fill="${fill}"${fo} stroke="${c}" stroke-width="${wd(it, 2)}"${dash(it)}/>`
    } else if (k === 'rect') {
      const x = clamp(num(it.x, 0), -30, W + 30)
      const y = clamp(num(it.y, 0), -30, H + 30)
      body += `<rect x="${r1(x)}" y="${r1(y)}" width="${r1(clamp(num(it.w, 40), 1, W + 60))}" height="${r1(clamp(num(it.h, 30), 1, H + 60))}" rx="${r1(clamp(num(it.r, 0), 0, 60))}" fill="${fill}"${fo} stroke="${c}" stroke-width="${wd(it, 2)}"${dash(it)}/>`
    } else if (k === 'arc') {
      const a = pt(it.c || it.at)
      if (!a) return
      const r = clamp(num(it.r, 24), 2, 300)
      const a0 = num(it.from, 0)
      const a1 = num(it.to, 90)
      let d = ''
      const steps = 60
      for (let i = 0; i <= steps; i++) {
        const aa = ((a0 + ((a1 - a0) * i) / steps) * Math.PI) / 180
        d += `${i ? 'L' : 'M'}${r1(a[0] + r * Math.cos(aa))} ${r1(a[1] - r * Math.sin(aa))}`
      }
      body += `<path d="${d}" fill="none" stroke="${c}" stroke-width="${wd(it, 1.8)}" stroke-linecap="round"${dash(it)}/>`
      if (it.arrow) {
        const aa = (a1 * Math.PI) / 180
        const dir = a1 >= a0 ? 1 : -1
        const ex = a[0] + r * Math.cos(aa)
        const ey = a[1] - r * Math.sin(aa)
        body += arrow(ex + dir * Math.sin(aa) * 4, ey + dir * Math.cos(aa) * 4, ex, ey, c, wd(it, 1.8), 8)
      }
    } else if (k === 'dim' || k === 'dimension') {
      const a = pt(it.from)
      const b = pt(it.to)
      if (!a || !b) return
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
      const off = clamp(num(it.offset, 0), -80, 80)
      const nx = (-(b[1] - a[1]) / L) * off
      const ny = ((b[0] - a[0]) / L) * off
      const a2 = [a[0] + nx, a[1] + ny]
      const b2 = [b[0] + nx, b[1] + ny]
      if (off) {
        body += line(a[0], a[1], a2[0], a2[1], p.sub, 1, '3 3')
        body += line(b[0], b[1], b2[0], b2[1], p.sub, 1, '3 3')
      }
      const mid = [(a2[0] + b2[0]) / 2, (a2[1] + b2[1]) / 2]
      body += arrow(mid[0] + 0.01 * (b2[0] - a2[0]) / L, mid[1] + 0.01 * (b2[1] - a2[1]) / L, b2[0], b2[1], c, 1.6, 7)
      body += arrow(mid[0] - 0.01 * (b2[0] - a2[0]) / L, mid[1] - 0.01 * (b2[1] - a2[1]) / L, a2[0], a2[1], c, 1.6, 7)
      if (it.label) body += T(mid[0], mid[1] - 6, String(it.label), { size: num(it.size, 12), weight: 600, fill: c, halo: p.bg })
    } else if (k === 'text' || k === 'label') {
      const a = pt(it.at || it.pos)
      if (!a || it.text === undefined) return
      const anchor = ['start', 'middle', 'end'].includes(String(it.anchor)) ? String(it.anchor) : 'middle'
      const t = T(a[0], a[1], String(it.text).slice(0, 80), { size: clamp(num(it.size, 12), 9, 24), anchor, weight: it.bold ? 700 : 400, fill: col(it.color, 'text'), italic: !!it.italic, halo: p.bg })
      const rot = num(it.rot, 0)
      body += rot ? `<g transform="rotate(${r1(-rot)} ${r1(a[0])} ${r1(a[1])})">${t}</g>` : t
    } else return
    drawn++
  })
  if (!drawn) throw new Error('The sketch has nothing to draw. Give it items such as curves, lines, circles and text.')
  return wrap(W, H, body)
}

// ---------------------------------------------------------------------------
// 10. Flowchart: boxes are placed top to bottom, arrows and loops are routed here
// ---------------------------------------------------------------------------
function wrapWords(text, max) {
  const words = String(text ?? '').trim().split(/\s+/).filter(Boolean)
  const lines = []
  let cur = ''
  words.forEach((w) => {
    if (cur && (cur + ' ' + w).length > max) { lines.push(cur); cur = w } else cur = cur ? cur + ' ' + w : w
  })
  if (cur) lines.push(cur)
  return lines.slice(0, 4)
}

function flow(spec, p) {
  const raw = Array.isArray(spec.nodes) ? spec.nodes.slice(0, 16) : []
  if (raw.length < 2) throw new Error('A flowchart needs at least 2 steps in "nodes".')
  const W = 380
  const cx = 150
  const titleH = spec.title ? 26 : 0
  const nodes = raw.map((n, i) => {
    const o = typeof n === 'string' ? { text: n } : n || {}
    let kind = String(o.kind || o.shape || '').toLowerCase()
    if (!['start', 'end', 'process', 'decision', 'io'].includes(kind)) kind = i === 0 ? 'start' : i === raw.length - 1 ? 'end' : /\?\s*$/.test(String(o.text || '')) ? 'decision' : 'process'
    const lines = wrapWords(o.text ?? o.label ?? '', kind === 'decision' ? 15 : 22)
    const hgt = kind === 'decision' ? Math.max(64, 40 + lines.length * 15) : Math.max(38, 18 + lines.length * 15)
    const wid = kind === 'decision' ? 176 : kind === 'io' ? 170 : kind === 'process' ? 156 : 130
    return { id: o.id !== undefined ? String(o.id) : String(i + 1), kind, lines, h: hgt, w: wid }
  })
  const idx = (ref) => {
    const byId = nodes.findIndex((n) => n.id === String(ref))
    if (byId >= 0) return byId
    const k = Number(ref)
    return Number.isInteger(k) && k >= 1 && k <= nodes.length ? k - 1 : -1
  }
  let edges = []
  if (Array.isArray(spec.edges) && spec.edges.length) {
    spec.edges.slice(0, 30).forEach((e) => {
      const a = idx(e && e.from)
      const b = idx(e && e.to)
      if (a >= 0 && b >= 0 && a !== b) edges.push({ a, b, label: e.label ? String(e.label).slice(0, 12) : '' })
    })
  }
  if (!edges.length) for (let i = 0; i < nodes.length - 1; i++) edges.push({ a: i, b: i + 1, label: nodes[i].kind === 'decision' ? 'Yes' : '' })
  let y = titleH + 14
  nodes.forEach((n) => { n.y = y + n.h / 2; y += n.h + 34 })
  const H = y - 34 + 24
  const st = diagramStyle(p)
  let body = st.defs
  if (spec.title) body += T(W / 2, 18, String(spec.title), { size: 14, weight: 700, fill: p.text })
  nodes.forEach((n) => {
    const x = cx - n.w / 2
    const yy = n.y - n.h / 2
    const boxFill = n.kind === 'decision' || n.kind === 'start' || n.kind === 'end' ? st.accentSoft : n.kind === 'io' ? st.glass : st.neutral
    const common = `fill="${boxFill}"${n.kind === 'process' ? ' fill-opacity="0.55"' : ''} stroke="${n.kind === 'decision' ? p.accent : p.text}" stroke-width="2" filter="${st.shadowSm}"`
    if (n.kind === 'decision') body += `<polygon points="${cx},${r1(yy)} ${r1(cx + n.w / 2)},${r1(n.y)} ${cx},${r1(yy + n.h)} ${r1(cx - n.w / 2)},${r1(n.y)}" ${common} stroke-linejoin="round"/>`
    else if (n.kind === 'io') body += `<polygon points="${r1(x + 14)},${r1(yy)} ${r1(x + n.w)},${r1(yy)} ${r1(x + n.w - 14)},${r1(yy + n.h)} ${r1(x)},${r1(yy + n.h)}" ${common} stroke-linejoin="round"/>`
    else body += `<rect x="${r1(x)}" y="${r1(yy)}" width="${n.w}" height="${n.h}" rx="${n.kind === 'process' ? 5 : n.h / 2}" ${common}/>`
    n.lines.forEach((ln, i) => { body += T(cx, n.y - ((n.lines.length - 1) * 15) / 2 + i * 15 + 4.5, ln, { size: 12.5, weight: n.kind === 'start' || n.kind === 'end' ? 700 : 500, fill: p.text }) })
  })
  const maxHalf = Math.max(...nodes.map((n) => n.w / 2))
  let lane = 0
  edges.forEach((e) => {
    const A = nodes[e.a]
    const B = nodes[e.b]
    if (e.b === e.a + 1) {
      body += arrow(cx, A.y + A.h / 2, cx, B.y - B.h / 2, p.text, 1.8, 8)
      if (e.label) body += T(cx + 8, (A.y + A.h / 2 + B.y - B.h / 2) / 2 + 4, e.label, { size: 11.5, weight: 700, fill: p.accent, anchor: 'start', halo: p.bg })
    } else {
      const lx = cx + maxHalf + 18 + lane * 16
      lane++
      const sx0 = cx + A.w / 2
      const ex = cx + B.w / 2
      body += `<path d="M${r1(sx0)} ${r1(A.y)} H${r1(lx)} V${r1(B.y)} H${r1(ex + 8)}" fill="none" stroke="${p.text}" stroke-width="1.8" stroke-linejoin="round"/>`
      body += arrow(ex + 12, B.y, ex, B.y, p.text, 1.8, 8)
      if (e.label) body += T(sx0 + 6, A.y - 6, e.label, { size: 11.5, weight: 700, fill: p.accent, anchor: 'start', halo: p.bg })
    }
  })
  return wrap(W, H, body)
}

// General labelled node-and-link diagram for concept maps, computer/network
// architecture, data flow, and study relationships. Coordinates are normalized
// to 0..100; absent coordinates are laid out automatically in a stable grid.
function networkDiagram(spec, p) {
  const raw = Array.isArray(spec.nodes) ? spec.nodes.slice(0, 24) : []
  if (raw.length < 2) throw new Error('A network or concept map needs at least 2 nodes.')
  const W = 380
  const H = 300
  const margin = 46
  const nodes = raw.map((n, i) => {
    const o = typeof n === 'string' ? { label: n } : n || {}
    const col = i % 4
    const row = Math.floor(i / 4)
    const x = Number.isFinite(Number(o.x)) ? clamp(Number(o.x), 0, 100) : 12 + col * 25
    const y = Number.isFinite(Number(o.y)) ? clamp(Number(o.y), 0, 100) : (raw.length <= 4 ? 50 : 18 + row * 30)
    return {
      id: o.id !== undefined ? String(o.id) : String(i + 1),
      label: String(o.label ?? o.text ?? `Node ${i + 1}`).slice(0, 100),
      kind: String(o.kind || 'process').toLowerCase(),
      x: margin + (x / 100) * (W - margin * 2),
      y: 48 + (y / 100) * (H - 82),
    }
  })
  const find = (ref) => {
    const byId = nodes.findIndex((n) => n.id === String(ref))
    if (byId >= 0) return byId
    const ix = Number(ref)
    return Number.isInteger(ix) && ix >= 1 && ix <= nodes.length ? ix - 1 : -1
  }
  const edges = (Array.isArray(spec.edges) ? spec.edges : []).slice(0, 40)
    .map((e) => ({ a: find(e?.from), b: find(e?.to), label: String(e?.label || '').slice(0, 24), directed: e?.directed !== false }))
    .filter((e) => e.a >= 0 && e.b >= 0 && e.a !== e.b)
  const colors = [p.accent, '#4aa3ff', '#e5645b', '#e8a33d', '#a678f5']
  const nodeStyles = colors.map((c) => diagramStyle(p).sphereFor(c))
  const shape = (n) => /database|storage|data/.test(n.kind) ? 'database' : /decision|diamond/.test(n.kind) ? 'diamond' : /start|end|terminal/.test(n.kind) ? 'round' : 'box'
  const st = diagramStyle(p)
  let body = st.defs
  body += `<defs>${nodeStyles.map((n) => n.def).join('')}</defs>`
  if (spec.title) body += T(W / 2, 20, String(spec.title).slice(0, 80), { size: 14, weight: 700, fill: p.text })
  edges.forEach((e) => {
    const a = nodes[e.a]
    const b = nodes[e.b]
    const dx = b.x - a.x
    const dy = b.y - a.y
    const d = Math.hypot(dx, dy) || 1
    const ux = dx / d
    const uy = dy / d
    const sx = a.x + ux * 42
    const sy = a.y + uy * 20
    const ex = b.x - ux * 44
    const ey = b.y - uy * 22
    body += e.directed ? arrow(sx, sy, ex, ey, p.sub, 1.5, 7) : line(sx, sy, ex, ey, p.sub, 1.5)
    if (e.label) body += T((sx + ex) / 2, (sy + ey) / 2 - 5, e.label, { size: 10.5, fill: p.sub, halo: p.bg })
  })
  nodes.forEach((n, i) => {
    const labelLines = wrapWords(n.label, 16).slice(0, 3)
    const w = 84
    const h = Math.max(38, labelLines.length * 14 + 16)
    const fill = colors[i % colors.length]
    const nodeFill = nodeStyles[i % nodeStyles.length].fill
    const k = shape(n)
    if (k === 'diamond') body += `<polygon points="${n.x},${n.y - h / 2} ${n.x + w / 2},${n.y} ${n.x},${n.y + h / 2} ${n.x - w / 2},${n.y}" fill="${nodeFill}" fill-opacity="0.88" stroke="${fill}" stroke-width="2" filter="${st.shadowSm}"/>`
    else if (k === 'database') body += `<path d="M${n.x - w / 2} ${n.y - h / 2 + 6}a${w / 2} 6 0 1 0 ${w} 0v${h - 12}a${w / 2} 6 0 1 1 -${w} 0z" fill="${nodeFill}" fill-opacity="0.88" stroke="${fill}" stroke-width="2" filter="${st.shadowSm}"/><ellipse cx="${n.x}" cy="${n.y - h / 2 + 6}" rx="${w / 2}" ry="6" fill="${nodeFill}" stroke="${fill}" stroke-width="2"/>`
    else body += `<rect x="${n.x - w / 2}" y="${n.y - h / 2}" width="${w}" height="${h}" rx="${k === 'round' ? h / 2 : 8}" fill="${nodeFill}" fill-opacity="0.88" stroke="${fill}" stroke-width="2" filter="${st.shadowSm}"/>`
    labelLines.forEach((txt, j) => { body += T(n.x, n.y - ((labelLines.length - 1) * 14) / 2 + j * 14 + 4, txt, { size: 10.5, weight: 700, fill: '#111827' }) })
  })
  return wrap(W, H, body)
}

// Draw country boundaries from the bundled, simplified Natural Earth dataset,
// rather than asking the language model to invent geographic outlines.
export function mapCountryCentroid(country) {
  // Longitudes are unwrapped relative to each ring's first point, so a
  // country crossing the antimeridian (Fiji, Russia) gets a sane centroid
  // instead of one averaged across the whole map (Fiji used to land in
  // Africa and draw a line across it). The largest ring by bounding-box
  // area wins, not merely the one with the most points.
  let best = null
  for (const ring of country.rings || []) {
    if (!Array.isArray(ring) || ring.length < 3) continue
    const ref = ring[0][0]
    const pts = ring.slice(0, -1).map(([lon, lat]) => [lon + 360 * Math.round((ref - lon) / 360), lat])
    if (!pts.length) continue
    const lons = pts.map((q) => q[0])
    const lats = pts.map((q) => q[1])
    const area = (Math.max(...lons) - Math.min(...lons)) * (Math.max(...lats) - Math.min(...lats))
    if (!best || area > best.area) best = { area, pts }
  }
  if (!best) return [NaN, NaN]
  const lon = best.pts.reduce((sum, q) => sum + q[0], 0) / best.pts.length
  const lat = best.pts.reduce((sum, q) => sum + q[1], 0) / best.pts.length
  return [((lon + 540) % 360) - 180, lat]
}

// One SVG path for a country's rings (even-odd fill, so enclave holes
// stay unfilled). Segments break at the antimeridian instead of streaking
// across the map, rings outside the viewport are culled, and points
// closer than ~0.75px on screen are decimated — so high-fidelity
// boundaries cost nothing at world zoom and emerge as the student zooms.
function ringPath(rings, project, view) {
  let d = ''
  for (const ring of rings || []) {
    if (!Array.isArray(ring) || ring.length < 4) continue
    let west = Infinity
    let east = -Infinity
    let south = Infinity
    let north = -Infinity
    for (const [lon, lat] of ring) {
      if (lon < west) west = lon
      if (lon > east) east = lon
      if (lat < south) south = lat
      if (lat > north) north = lat
    }
    if (east < view.west || west > view.east || north < view.south || south > view.north) continue
    let started = false
    let lastX = 0
    let lastY = 0
    let prevLon = null
    for (let i = 0; i < ring.length; i++) {
      const [lon, lat] = ring[i]
      const [x, y] = project([lon, lat])
      const jump = prevLon !== null && Math.abs(lon - prevLon) > 180
      prevLon = lon
      if (!started || jump) {
        d += `M ${r1(x)} ${r1(y)}`
        started = true
        lastX = x
        lastY = y
        continue
      }
      const isLast = i === ring.length - 1
      if (!isLast && Math.hypot(x - lastX, y - lastY) < 0.75) continue
      d += `L ${r1(x)} ${r1(y)}`
      lastX = x
      lastY = y
    }
    if (started) d += 'Z'
  }
  return d
}

function mapBase(spec, outlines) {
  const query = String(spec.country || spec.name || '').trim()
  if (!query) throw new Error('Map needs a country or region name.')
  if (!Array.isArray(outlines)) throw new Error('Map data is still loading.')
  const region = findMapRegion(query)
  const country = outlines.find((c) => countryMatches(c, query))
  if (!region && !country) throw new Error(`No outline is available for "${query}".`)
  if (region && !outlines.some((c) => {
    const [lon, lat] = mapCountryCentroid(c)
    const [west, east, south, north] = region.bounds
    return lon >= west && lon <= east && lat >= south && lat <= north
  })) throw new Error(`No outlines are available for ${region.name}.`)
  const highlights = Array.isArray(spec.highlight) ? spec.highlight : (Array.isArray(spec.countries) ? spec.countries : [])
  const highlighted = new Set(highlights.map((name) => outlines.find((c) => countryMatches(c, name))).filter(Boolean))
  const all = region ? [] : country.rings.flat()
  let west = region ? region.bounds[0] : Math.min(...all.map((q) => q[0]))
  let east = region ? region.bounds[1] : Math.max(...all.map((q) => q[0]))
  let south = region ? region.bounds[2] : Math.min(...all.map((q) => q[1]))
  let north = region ? region.bounds[3] : Math.max(...all.map((q) => q[1]))
  // Expand the shorter dimension so zooming keeps the same map projection and
  // does not stretch the geography when the SVG is fitted to its viewBox.
  const aspect = 336 / 208
  const width = Math.max(0.1, east - west)
  const height = Math.max(0.1, north - south)
  const cx = (west + east) / 2
  const cy = (south + north) / 2
  if (width / height > aspect) { const fittedH = width / aspect; south = cy - fittedH / 2; north = cy + fittedH / 2 }
  else { const fittedW = height * aspect; west = cx - fittedW / 2; east = cx + fittedW / 2 }
  // Countries to draw: the region's countries, or for a single-country map
  // the target plus its neighbours (centroid within the fitted extent
  // padded by 40%), so zooming/panning reveals labelled context around the
  // target instead of blank ocean. Neighbours draw in neutral land colour.
  const pad = region ? 0.12 : 0.4
  const padW = (east - west) * pad
  const padH = (north - south) * pad
  const countries = outlines.filter((c) => {
    if (c === country) return true
    const [lon, lat] = mapCountryCentroid(c)
    return lon >= west - padW && lon <= east + padW && lat >= south - padH && lat <= north + padH
  })
  return { query, region, country, countries, highlighted, west, east, south, north, cx, cy }
}

export function getCountryMapViewport(spec, outlines, view = null) {
  const base = mapBase(spec, outlines)
  const scale = Math.min(64, Math.max(1, Number(view?.scale) || 1))
  const cx = Number.isFinite(view?.cx) ? view.cx : base.cx
  const cy = Number.isFinite(view?.cy) ? view.cy : base.cy
  const halfW = (base.east - base.west) / (2 * scale)
  const halfH = (base.north - base.south) / (2 * scale)
  return { west: cx - halfW, east: cx + halfW, south: cy - halfH, north: cy + halfH, cx, cy, scale }
}

let mapClipSequence = 0

// Cached per-country centroid + largest-ring bbox, so label placement and
// viewport loading never recompute ring geometry on every pan/zoom frame.
const countryStatsCache = new WeakMap()
export function mapCountryStats(country) {
  let stats = countryStatsCache.get(country)
  if (stats) return stats
  let best = null
  for (const ring of country.rings || []) {
    if (!Array.isArray(ring) || ring.length < 3) continue
    let west = Infinity
    let east = -Infinity
    let south = Infinity
    let north = -Infinity
    for (const [lon, lat] of ring) {
      west = Math.min(west, lon); east = Math.max(east, lon)
      south = Math.min(south, lat); north = Math.max(north, lat)
    }
    // Antimeridian rings span ~360 degrees; their bbox is useless for
    // area/labelling, so cap the width at the ring's real extent guess.
    const width = Math.min(east - west, 60)
    const area = width * (north - south)
    if (!best || area > best.area) best = { area, west, east, south, north }
  }
  stats = { centroid: mapCountryCentroid(country), ...(best || { area: 0, west: 0, east: 0, south: 0, north: 0 }) }
  countryStatsCache.set(country, stats)
  return stats
}

// Area-weighted centroid + bbox of a GeoJSON Polygon/MultiPolygon outer rings.
const geometryStatsCache = new WeakMap()
function geometryStats(geom) {
  if (geom && typeof geom === 'object' && geometryStatsCache.has(geom)) return geometryStatsCache.get(geom)
  const stats = computeGeometryStats(geom)
  if (geom && typeof geom === 'object') geometryStatsCache.set(geom, stats)
  return stats
}
function computeGeometryStats(geom) {
  const polygons = geom?.type === 'Polygon' ? [geom.coordinates] : (geom?.type === 'MultiPolygon' ? geom.coordinates : [])
  let best = null
  for (const polygon of polygons) {
    const ring = polygon?.[0]
    if (!Array.isArray(ring) || ring.length < 3) continue
    let area2 = 0
    let cx = 0
    let cy = 0
    let west = Infinity
    let east = -Infinity
    let south = Infinity
    let north = -Infinity
    for (let i = 0; i < ring.length; i++) {
      const [x1, y1] = ring[i]
      const [x2, y2] = ring[(i + 1) % ring.length]
      const cross = x1 * y2 - x2 * y1
      area2 += cross
      cx += (x1 + x2) * cross
      cy += (y1 + y2) * cross
      west = Math.min(west, x1); east = Math.max(east, x1)
      south = Math.min(south, y1); north = Math.max(north, y1)
    }
    const area = Math.abs(area2 / 2)
    const centroid = Math.abs(area2) > 1e-12
      ? [cx / (3 * area2), cy / (3 * area2)]
      : [(west + east) / 2, (south + north) / 2]
    if (!best || area > best.area) best = { area, centroid, west, east, south, north, polygons }
  }
  return best
}

// Sequential choropleth fills: accent at rising opacity (darker = higher).
// Missing data is a flat neutral grey, never a bin colour.
const CHORO_OPACITY = [0.16, 0.34, 0.52, 0.72, 0.92]
function choroFill(p, binIdx, binCount) {
  if (binIdx < 0) return { fill: p.sub, opacity: 0.1 }
  const idx = binCount <= 1 ? 2 : Math.round(binIdx * (CHORO_OPACITY.length - 1) / (binCount - 1))
  return { fill: p.accent, opacity: CHORO_OPACITY[idx] }
}

// Populated places (Natural Earth, lazy chunks — see DiagramBlock):
// arrays [name, lon, lat, minZoom, capitalTier, pop, country?] from the
// static chunks, or plain objects in tests. capitalTier 2 = national
// capital, 1 = state/province capital, 0 = town. Deduped by name+position
// (a capital arrives in both capitals.json and its country chunk).
export function normalizeMapPlaces(raw) {
  const seen = new Set()
  const out = []
  for (const item of Array.isArray(raw) ? raw : []) {
    const place = Array.isArray(item)
      ? { name: item[0], lon: item[1], lat: item[2], minZoom: item[3], tier: item[4], pop: item[5], country: item[6] }
      : item
    const name = String(place?.name || '').trim().slice(0, 40)
    const lon = Number(place?.lon)
    const lat = Number(place?.lat)
    if (!name || !Number.isFinite(lon) || !Number.isFinite(lat)) continue
    const key = `${mapNameKey(name)}|${lon.toFixed(2)}|${lat.toFixed(2)}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push({
      name, lon, lat,
      minZoom: Number.isFinite(Number(place.minZoom)) ? Number(place.minZoom) : 7,
      tier: [0, 1, 2].includes(place.tier) ? place.tier : 0,
      pop: Number(place.pop) || 0,
      country: place.country || '',
    })
  }
  return out
}

// Map title that never truncates: shrink a little, then wrap to two (or
// three) lines. Returns the lines, font size and the plot top that leaves
// room for them, so "Africa — Mali, Mauritania, Senegal, Guinea
// highlighted" is fully readable instead of clipped at both ends.
function mapTitleLayout(title) {
  const text = String(title || '').trim()
  if (text.length <= 42) return { lines: [text], size: 14, top: 42 }
  if (text.length <= 50) return { lines: [text], size: 12, top: 42 }
  const two = wrapWords(text, 46)
  if (two.length <= 2) return { lines: two, size: 12.5, top: 56 }
  return { lines: wrapWords(text, 54).slice(0, 3), size: 11.5, top: 68 }
}

function countryMap(spec, p, outlines, context = {}) {
  const st = diagramStyle(p)
  const base = mapBase(spec, outlines)
  const view = getCountryMapViewport(spec, outlines, context.mapView)
  const { region, country, countries, highlighted } = base
  const W = 380
  const H = 300
  const left = 22
  const plotW = 336
  const highlightTitle = [...highlighted].map((c) => c.name).join(', ')
  const title = spec.title || (region ? `${region.name}${highlighted.size ? ` — ${highlightTitle} highlighted` : ' — schematic map'}` : `${country.name} — schematic map`)
  const titleLayout = mapTitleLayout(title)
  const top = titleLayout.top
  const plotH = 250 - top
  const project = ([lon, lat]) => [left + (lon - view.west) / (view.east - view.west) * plotW, top + (view.north - lat) / (view.north - view.south) * plotH]
  const pxPerDeg = plotW / Math.max(0.01, view.east - view.west)
  // Context countries are neighbours outside the named region (or around a
  // single-country target): drawn and labelled, but never counted as
  // choropleth "no data" and never accent-filled.
  const isContext = (c) => {
    if (!region) return c !== country
    const [lon, lat] = mapCountryStats(c).centroid
    const [west, east, south, north] = region.bounds
    return !(lon >= west && lon <= east && lat >= south && lat <= north)
  }
  const clipId = `radius-map-clip-${++mapClipSequence}`

  // Choropleth: values come only from the spec; code bins + legends them.
  const choro = choroplethValues(spec)
  const binning = choro.values.size ? choroplethBins([...choro.values.values()].map((v) => v.value)) : null
  const valueFor = (name) => {
    const state = findNigeriaState(name)
    return choro.values.get(mapNameKey(state ? state.name : name)) || null
  }
  const statesMode = needsAdmin1(spec)
  const hlStates = new Set(highlightedStates(spec).map(mapNameKey))
  // Admin-1 detail whenever it has been loaded (loading is viewport-based
  // in DiagramBlock): boundaries for every visible country, not only the
  // highlighted one. Labels are progressive by on-screen size below.
  const details = Array.isArray(context.mapRegions) ? context.mapRegions : []
  const places = normalizeMapPlaces(context.places)
  const overlay = historicalOverlay(spec)
  const hasOverlay = overlay.routes.length || overlay.regions.length || overlay.arrows.length

  // Unified label declutter: every label (overlay, pin, highlighted,
  // country, capital, state/province, town) competes in one greedy pass,
  // highest priority first, so labels never overlap each other. Each
  // candidate tries several offsets; a dropped label simply appears at a
  // deeper zoom when there is room.
  const labelQueue = []
  const queueLabel = (item) => { if (item.text) labelQueue.push(item) }
  const renderLabels = () => {
    const placed = []
    const collides = (r) => placed.some((q) => r.x < q.x + q.w + 1 && r.x + r.w + 1 > q.x && r.y < q.y + q.h + 1 && r.y + r.h + 1 > q.y)
    const sorted = [...labelQueue].sort((a, b) => (a.priority - b.priority) || ((b.score || 0) - (a.score || 0)))
    // Spiral of label-centre offsets around the anchor, nearest first, so
    // a label slides to the nearest free space instead of being dropped
    // because its few hand-picked spots were taken. Spread is wider for
    // high-priority labels (overlay, pins, capitals, countries).
    const offsetsFor = (item) => {
      const spread = item.spread || (item.priority === 0 ? 52 : item.priority <= 2 ? 46 : 36)
      const offsets = []
      for (const dy of [0, -13, 13, -26, 26, -39, 39]) {
        for (const dx of [0, 16, -16, 32, -32, 48, -48]) {
          if (Math.hypot(dx, dy) <= spread) offsets.push([dx, dy])
        }
      }
      return offsets.sort((a, b) => (Math.hypot(a[0], a[1]) + (a[1] < 0 ? 2 : 0)) - (Math.hypot(b[0], b[1]) + (b[1] < 0 ? 2 : 0)))
    }
    let svg = ''
    for (const item of sorted) {
      if (placed.length >= 72) break
      const texts = [item.text, ...(item.alt && item.alt !== item.text ? [item.alt] : [])]
      let done = false
      for (const text of texts) {
        if (done) break
        const w = text.length * item.size * 0.62 + 4
        const h = item.size + 3
        for (const [dx, dy] of offsetsFor(item)) {
          const cx = item.x + dx
          const ly = item.y + dy
          const rect = { x: cx - w / 2, y: ly - item.size, w, h }
          if (rect.x < left + 1 || rect.x + w > left + plotW - 1 || rect.y < top + 1 || rect.y + h > top + plotH - 1) continue
          if (collides(rect)) continue
          placed.push(rect)
          if (item.dot) svg += item.dot
          if ((item.leader || item.dot) && Math.hypot(dx, dy) > 14) {
            svg += line(item.x, item.y - 3, cx, ly - 3, p.sub, 0.7)
          }
          svg += T(cx, ly, text, { size: item.size, weight: item.weight || 600, fill: item.fill || p.text, halo: item.halo })
          done = true
          break
        }
      }
      if (!done && item.dotAlways) svg += item.dot
    }
    return svg
  }

  // Country-level choropleth (continent/region maps) fills countries; a
  // single-country choropleth fills its states once admin-1 data arrives.
  const countryChoro = !!binning && (!!region || !statesMode)

  // High-fidelity country boundaries (Natural Earth 1:10m outer rings,
  // lazy per-country chunks) replace the coarse bundled outlines for the
  // target / highlighted / zoomed-visible countries once they arrive.
  const hiOutlines = context.hiOutlines
  const hiRingsFor = (c) => {
    if (!hiOutlines) return null
    const keys = [mapNameKey(c.name), ...(c.aliases || []).map(mapNameKey), String(c.id), c.name]
    for (const key of keys) {
      const rings = hiOutlines instanceof Map ? hiOutlines.get(key) : hiOutlines[key]
      if (Array.isArray(rings) && rings.length) return rings
    }
    return null
  }

  let shapes = ''
  let missingCount = 0
  for (const c of countries) {
    const entry = countryChoro ? valueFor(c.name) || (c.aliases || []).map(valueFor).find(Boolean) : null
    const contextCountry = isContext(c)
    if (countryChoro && !entry && !contextCountry) missingCount++
    const selected = highlighted.has(c) || (!region && c === country)
    const d = ringPath(hiRingsFor(c) || c.rings, project, view)
    if (!d) continue
    if (countryChoro && !contextCountry) {
      const f = entry ? choroFill(p, choroplethBinIndex(entry.value, binning.bins), binning.bins.length) : choroFill(p, -1, 0)
      shapes += `<path d="${d}" fill-rule="evenodd" fill="${f.fill}" fill-opacity="${f.opacity}" stroke="${p.sub}" stroke-opacity="0.7" stroke-width="0.6" stroke-linejoin="round"/>`
    } else if (statesMode && details.length && selected) {
      // State fills carry the meaning; the country outline is just a border
      // so highlighted/choropleth states are not washed out underneath.
      shapes += `<path d="${d}" fill-rule="evenodd" fill="${st.land}" fill-opacity="0.5" stroke="${p.accent}" stroke-opacity="0.95" stroke-width="1.35" stroke-linejoin="round"/>`
    } else {
      shapes += `<path d="${d}" fill-rule="evenodd" fill="${selected ? st.accentSoft : st.land}" fill-opacity="${selected ? '0.98' : '0.92'}" stroke="${selected ? p.accent : p.sub}" stroke-opacity="${selected ? '0.95' : '0.55'}" stroke-width="${selected ? '1.35' : '0.55'}" stroke-linejoin="round"/>`
    }
  }

  // Admin-1 states/provinces for EVERY loaded country. In states mode the
  // target country's states are the map: highlighted states in accent,
  // choropleth bins by value, the rest neutral. Otherwise (Explore zoom,
  // region maps) they are outline detail with progressive labels: a
  // state/province name appears when its on-screen size can carry it, in
  // every country, not only the highlighted one.
  const detailByKey = new Map()
  const admin1Names = new Set()
  for (const detail of details) {
    const selectedCountry = region
      ? [...highlighted].some((c) => String(c.id) === String(detail.countryNumeric) || countryMatches(c, detail.countryName))
      : countryMatches(country, detail.countryName)
    const stats = geometryStats(detail.geometry)
    if (!stats) continue
    const state = findNigeriaState(detail.name)
    const displayName = state ? state.name : detail.name
    detailByKey.set(mapNameKey(displayName), { detail, stats, displayName })
    const isHl = hlStates.has(mapNameKey(displayName))
    const entry = binning && statesMode && selectedCountry ? valueFor(displayName) : null
    if (binning && statesMode && selectedCountry && !entry) missingCount++
    for (const polygon of stats.polygons) {
      const ring = polygon?.[0]
      if (!Array.isArray(ring) || ring.length < 3) continue
      const d = ringPath([ring], project, view)
      if (!d) continue
      if (statesMode && selectedCountry) {
        let fill
        let opacity
        if (binning) {
          const f = entry ? choroFill(p, choroplethBinIndex(entry.value, binning.bins), binning.bins.length) : choroFill(p, -1, 0)
          fill = f.fill; opacity = f.opacity
        } else if (isHl) { fill = p.accent; opacity = 0.82 }
        else { fill = p.sub; opacity = 0.07 }
        shapes += `<path d="${d}" fill="${fill}" fill-opacity="${opacity}" stroke="${isHl ? p.accent : p.sub}" stroke-opacity="${isHl ? '1' : '0.65'}" stroke-width="${isHl ? '1.4' : '0.6'}" stroke-linejoin="round"/>`
      } else {
        shapes += `<path d="${d}" fill="none" stroke="${selectedCountry ? p.accent : p.sub}" stroke-opacity="${selectedCountry ? '0.85' : '0.66'}" stroke-width="${selectedCountry ? '0.72' : '0.48'}" stroke-linejoin="round"/>`
      }
    }
    if (spec.labels === false) continue
    const [cx, cy] = project(stats.centroid)
    const bboxW = Math.abs(stats.east - stats.west) * pxPerDeg
    const bboxH = Math.abs(stats.north - stats.south) * pxPerDeg
    if (cx < left - 30 || cx > left + plotW + 30 || cy < top - 20 || cy > top + plotH + 20) continue
    const statesOverview = statesMode && selectedCountry
    const size = isHl ? 9.5 : view.scale >= 4 ? 9.5 : 8.5
    const showValue = entry && choro.values.size <= 15
    const full = showValue ? `${displayName} ${formatMapValue(entry.value)}` : displayName
    const fullW = full.length * size * 0.62
    // Progressive reveal: full name when it fits (or in states mode, where
    // labels are the point), abbreviation for small Nigerian states, and
    // nothing yet for tiny provinces — they label themselves on zoom.
    let text = null
    let alt = null
    if (statesOverview || isHl || entry || bboxW >= fullW + 6 || (view.scale >= 3 && bboxW >= 24 && bboxH >= 14)) {
      text = full
      alt = state?.abbr || null
    } else if (state?.abbr && bboxW >= 16 && bboxH >= 12) {
      text = state.abbr
    } else if (bboxW >= 36 && bboxH >= 20) {
      text = full
    }
    if (!text) continue
    if (bboxH < 11 && !statesOverview && !isHl) continue
    admin1Names.add(mapNameKey(displayName))
    const darkFill = isHl || (entry && binning && choroFill(p, choroplethBinIndex(entry.value, binning.bins), binning.bins.length).opacity > 0.6)
    queueLabel({
      text, alt, x: cx, y: cy + size * 0.35, size,
      weight: isHl ? 700 : 600,
      fill: darkFill ? p.bg : p.text,
      halo: darkFill ? undefined : p.bg,
      priority: isHl || entry ? 1 : statesOverview ? 3 : 4,
      score: (selectedCountry ? 1000 : 0) + Math.min(900, stats.area * pxPerDeg * pxPerDeg / 40),
      leader: isHl || !!entry,
    })
  }

  // Historical schematic overlay: approximate routes / regions / arrows
  // over the real boundaries. Its labels enter the same declutter queue at
  // the highest priority, with halo + offset tries, so they never sit on
  // top of each other at overview zoom.
  if (hasOverlay) {
    const hatchId = `${clipId}-hatch`
    shapes += `<defs><pattern id="${hatchId}" width="9" height="9" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="9" height="9" fill="${p.accent}" fill-opacity="0.13"/><line x1="0" y1="0" x2="0" y2="9" stroke="${p.accent}" stroke-opacity="0.4" stroke-width="2"/></pattern></defs>`
    const smooth = (pts) => {
      if (pts.length < 3) return pts.map(([x, y], i) => `${i ? 'L' : 'M'} ${r1(x)} ${r1(y)}`).join(' ')
      let d = `M ${r1(pts[0][0])} ${r1(pts[0][1])}`
      for (let i = 1; i < pts.length - 1; i++) {
        const mx = (pts[i][0] + pts[i + 1][0]) / 2
        const my = (pts[i][1] + pts[i + 1][1]) / 2
        d += ` Q ${r1(pts[i][0])} ${r1(pts[i][1])} ${r1(mx)} ${r1(my)}`
      }
      return d + ` L ${r1(pts[pts.length - 1][0])} ${r1(pts[pts.length - 1][1])}`
    }
    const head = (x, y, angle, colour) => {
      const size = 10
      const bx = x - size * Math.cos(angle)
      const by = y - size * Math.sin(angle)
      const px = size * 0.42 * Math.sin(angle)
      const py = size * 0.42 * Math.cos(angle)
      return `<polygon points="${r1(x)},${r1(y)} ${r1(bx + px)},${r1(by - py)} ${r1(bx - px)},${r1(by + py)}" fill="${colour}" stroke="${p.bg}" stroke-width="1.2" stroke-linejoin="round"/>`
    }
    const overlayLabel = (x, y, label, score = 0) => {
      if (!label) return
      queueLabel({
        text: label, x, y, size: 10.5, weight: 700, fill: p.text, halo: p.bg,
        priority: 0, score,
      })
    }
    for (const regionShape of overlay.regions) {
      const pts = regionShape.polygon.map(project)
      const d = pts.map(([x, y], i) => `${i ? 'L' : 'M'} ${r1(x)} ${r1(y)}`).join(' ') + ' Z'
      shapes += `<path d="${d}" fill="url(#${hatchId})" stroke="${p.accent}" stroke-width="1.8" stroke-dasharray="7 4" stroke-linejoin="round"/>`
      const [cx, cy] = regionShape.labelAt
        ? project(regionShape.labelAt)
        : [pts.reduce((sum, q) => sum + q[0], 0) / pts.length,
          pts.reduce((sum, q) => sum + q[1], 0) / pts.length]
      overlayLabel(cx, cy, regionShape.label, 100)
    }
    for (const route of overlay.routes) {
      const pts = route.points.map(project)
      const d = smooth(pts)
      shapes += `<path d="${d}" fill="none" stroke="${p.bg}" stroke-opacity="0.85" stroke-width="5.5" stroke-linecap="round" stroke-linejoin="round"/>`
      shapes += `<path d="${d}" fill="none" stroke="${p.accent}" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"${route.dashed ? ' stroke-dasharray="8 5"' : ''}/>`
      shapes += `<circle cx="${r1(pts[0][0])}" cy="${r1(pts[0][1])}" r="3.6" fill="${p.bg}" stroke="${p.accent}" stroke-width="2.2"/>`
      if (route.arrow) {
        const [x2, y2] = pts[pts.length - 1]
        const [x1, y1] = pts[pts.length - 2]
        shapes += head(x2, y2, Math.atan2(y2 - y1, x2 - x1), p.accent)
      }
      const mid = pts[Math.floor(pts.length / 2)]
      const prev = pts[Math.max(0, Math.floor(pts.length / 2) - 1)]
      const angle = Math.atan2(mid[1] - prev[1], mid[0] - prev[0])
      overlayLabel(mid[0] - Math.sin(angle) * 14, mid[1] + Math.cos(angle) * 14 - 4, route.label, 50)
    }
    for (const move of overlay.arrows) {
      const [x1, y1] = project(move.from)
      const [x2, y2] = project(move.to)
      const mx = (x1 + x2) / 2
      const my = (y1 + y2) / 2
      const dx = x2 - x1
      const dy = y2 - y1
      const len = Math.hypot(dx, dy) || 1
      const bend = Math.min(34, len * 0.22)
      const cx = mx - (dy / len) * bend
      const cy = my + (dx / len) * bend
      const d = `M ${r1(x1)} ${r1(y1)} Q ${r1(cx)} ${r1(cy)} ${r1(x2)} ${r1(y2)}`
      shapes += `<path d="${d}" fill="none" stroke="${p.bg}" stroke-opacity="0.85" stroke-width="6" stroke-linecap="round"/>`
      shapes += `<path d="${d}" fill="none" stroke="${p.accent}" stroke-width="3.2" stroke-linecap="round"/>`
      shapes += head(x2, y2, Math.atan2(y2 - cy, x2 - cx), p.accent)
      overlayLabel((mx + cx) / 2, (my + cy) / 2 - 6, move.label, 40)
    }
  }

  // Country names across every continent in view, progressive by size:
  // highlighted/target first, then large countries, then smaller ones as
  // zoom gives them room. In states mode the target's own name is skipped
  // (its states are labelled) and neighbours yield to state labels; under
  // a historical overlay country names yield to the overlay.
  if (spec.labels !== false) {
    for (const c of countries) {
      const stats = mapCountryStats(c)
      const [cx, cy] = project(stats.centroid)
      if (cx < left - 10 || cx > left + plotW + 10 || cy < top - 6 || cy > top + plotH + 6) continue
      const isTarget = !region && c === country
      const isHl = highlighted.has(c)
      if (statesMode && isTarget) continue
      const bboxW = Math.min(Math.abs(stats.east - stats.west), 70) * pxPerDeg
      const bboxH = Math.abs(stats.north - stats.south) * pxPerDeg
      const entry = countryChoro && !isContext(c) ? valueFor(c.name) || (c.aliases || []).map(valueFor).find(Boolean) : null
      const showValue = entry && choro.values.size <= 15
      const shortName = { 'United States of America': 'United States', 'Russian Federation': 'Russia', 'Democratic Republic of the Congo': 'DR Congo', 'United Republic of Tanzania': 'Tanzania', 'Republic of the Congo': 'Congo', 'Central African Republic': 'Central African Rep.', 'Bosnia and Herzegovina': 'Bosnia & Herz.', 'Dominican Republic': 'Dominican Rep.' }[c.name] || c.name
      const text = showValue ? `${shortName} ${formatMapValue(entry.value)}` : shortName
      const size = isHl || isTarget ? 10 : bboxW > 90 ? 9.5 : 8.5
      const textW = text.length * size * 0.62
      if (!isHl && !isTarget && !entry && (bboxW < Math.max(24, textW * 0.62) || bboxH < 13)) continue
      queueLabel({
        text, x: cx, y: cy + size * 0.35, size,
        weight: isHl || isTarget ? 700 : 600,
        fill: p.text, halo: p.bg,
        priority: isHl || isTarget || entry ? 1 : hasOverlay ? 6 : statesMode ? 6 : 3,
        score: Math.min(2000, bboxW * bboxH / 30),
      })
    }
  }

  // Populated places: national capitals first, then state/province
  // capitals, then major towns, revealed progressively by zoom using
  // Natural Earth's own min_zoom guidance calibrated to screen scale.
  // Zooming into Nigeria (or anywhere) fills in towns inside the states;
  // a world map labels capitals on every continent as it zooms.
  if (spec.labels !== false && places.length && !hasOverlay) {
    const effZoom = Math.log2(Math.max(0.2, pxPerDeg))
    const sortedPlaces = [...places].sort((a, b) => (b.tier - a.tier) || (a.minZoom - b.minZoom) || (b.pop - a.pop))
    let queued = 0
    for (const place of sortedPlaces) {
      if (queued >= 140) break
      if (place.lon < view.west || place.lon > view.east || place.lat < view.south || place.lat > view.north) continue
      const threshold = effZoom + (place.tier === 2 ? 2.9 : place.tier === 1 ? 1.9 : 1.3)
      if (place.minZoom > threshold) continue
      if (statesMode && view.scale < 2 && place.tier < 2) continue
      const [x, y] = project([place.lon, place.lat])
      const size = place.tier === 2 ? 9.5 : 8.5
      const dot = `<circle cx="${r1(x)}" cy="${r1(y)}" r="${place.tier === 2 ? 3.1 : 2.3}" fill="${place.tier === 2 ? p.accent : p.text}" stroke="${p.bg}" stroke-width="1.4"/>`
      // A town sharing its state's name (Lagos, Kano...) needs no second
      // label at overview; the dot still marks the city.
      const duplicateState = admin1Names.has(mapNameKey(place.name)) && view.scale < 4
      if (duplicateState) {
        if (place.tier >= 1) shapes += dot
        continue
      }
      queued++
      queueLabel({
        text: place.name, x, y: y + 3, size,
        weight: place.tier === 2 ? 700 : 600,
        fill: p.text, halo: p.bg,
        priority: statesMode && place.tier === 2 ? 2 : statesMode ? 7 : place.tier === 2 ? 2 : place.tier === 1 ? 4 : 6,
        score: place.tier * 500 + Math.log10(Math.max(10, place.pop)) * 40 - place.minZoom * 10,
        dot, dotAlways: place.tier === 2,
      })
    }
  }

  // Pins: explicit lon/lat, or by state/region name (pin at its centroid).
  const locations = Array.isArray(spec.locations) ? spec.locations.slice(0, 20) : []
  for (const loc of locations) {
    let lon = Number(loc?.lon)
    let lat = Number(loc?.lat)
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) {
      const stateName = loc?.state || loc?.region
      const hit = stateName ? detailByKey.get(mapNameKey(findNigeriaState(stateName)?.name || stateName)) : null
      if (!hit) continue
      ;[lon, lat] = hit.stats.centroid
    }
    if (lon < view.west || lon > view.east || lat < view.south || lat > view.north) continue
    const [x, y] = project([lon, lat])
    const label = String(loc.label || loc.name || loc.state || '').slice(0, 40)
    shapes += `<circle cx="${r1(x)}" cy="${r1(y)}" r="4.6" fill="${st.sphere}" stroke="${p.bg}" stroke-width="2"/>`
    if (label) {
      queueLabel({
        text: label, x, y: y - 7, size: 11, weight: 700, fill: p.text, halo: p.bg,
        priority: hasOverlay ? 0 : 1, score: hasOverlay ? 60 : 500,
      })
    }
  }
  shapes += renderLabels()
  let body = st.defs + titleLayout.lines.map((ln, i) => T(W / 2, 22 + i * (titleLayout.size + 3) - (titleLayout.lines.length - 1) * 4, ln, { size: titleLayout.size, weight: 700, fill: p.text })).join('')
  body += `<defs><clipPath id="${clipId}"><rect x="${left}" y="${top}" width="${plotW}" height="${plotH}"/></clipPath></defs><rect x="${left}" y="${top}" width="${plotW}" height="${plotH}" rx="6" fill="${st.ocean}"/><g clip-path="url(#${clipId})">${shapes}</g><rect x="${left}" y="${top}" width="${plotW}" height="${plotH}" rx="6" fill="none" stroke="${p.sub}" stroke-opacity="0.45" stroke-width="1"/>`

  // Choropleth legend: one swatch per bin plus a neutral "No data" swatch
  // when some regions have no value. Values are never invented to fill gaps.
  if (binning) {
    const items = binning.bins.map((b, i) => ({ ...choroFill(p, i, binning.bins.length), label: b.label }))
    if (missingCount > 0) items.push({ ...choroFill(p, -1, 0), label: 'No data' })
    const legendTitle = [choro.label, choro.unit ? `(${choro.unit})` : ''].filter(Boolean).join(' ')
    const y = top + plotH + 14
    if (legendTitle) body += T(left, y + 4, legendTitle, { size: 9.5, weight: 700, anchor: 'start', fill: p.text })
    const startX = legendTitle ? left + legendTitle.length * 5.6 + 10 : left
    const slot = Math.min(64, (left + plotW - startX) / items.length)
    items.forEach((item, i) => {
      const x = startX + i * slot
      body += `<rect x="${r1(x)}" y="${y - 6}" width="13" height="10" fill="${item.fill}" fill-opacity="${item.opacity}" stroke="${p.sub}" stroke-opacity="0.7" stroke-width="0.6"/>`
      body += T(x + 16, y + 4, item.label, { size: 8.5, anchor: 'start', fill: p.text })
    })
  }
  const attribution = places.length
    ? 'Natural Earth (public domain) boundaries & places'
    : 'Natural Earth (public domain) boundaries'
  const overlayNote = hasOverlay ? ' • historical overlay schematic' : ''
  body += T(W / 2, H - 12, `Schematic map • ${attribution}${overlayNote}`, { size: 9, fill: p.sub })
  return wrap(W, H, body)
}

// ---------------------------------------------------------------------------
// 11. Shear force and bending moment diagrams. The reactions, the shear force,
//     the bending moment and the maximum moment are all calculated exactly here,
//     so the drawing is always right. Sagging bending moment is drawn upward.
// ---------------------------------------------------------------------------
function sfd(spec, p) {
  const L = num(spec.length, 0)
  if (!(L > 0)) throw new Error('The beam needs a positive length.')
  const unit = spec.unit ? String(spec.unit) : 'm'
  const fu = spec.forceUnit ? String(spec.forceUnit) : 'kN'
  const mu = `${fu}${unit}`
  const EPS = 1e-9
  // loads: P positive = downward, w positive = downward, m positive = clockwise
  const loads = []
  ;(Array.isArray(spec.loads) ? spec.loads : []).slice(0, 10).forEach((ld) => {
    if (!ld || typeof ld !== 'object') return
    const kind = String(ld.kind || ld.type || 'point').toLowerCase()
    const val = num(ld.value ?? ld.magnitude ?? ld.w ?? ld.P ?? ld.load, NaN)
    if (!Number.isFinite(val)) return
    if (kind === 'moment') loads.push({ k: 'm', x: clamp(num(ld.at, 0), 0, L), m: val * (String(ld.dir || 'cw').toLowerCase() === 'ccw' ? -1 : 1) })
    else {
      const sg = String(ld.dir || 'down').toLowerCase() === 'up' ? -1 : 1
      if (kind === 'udl' || kind === 'distributed') {
        const a = clamp(num(ld.from, 0), 0, L)
        const b = clamp(num(ld.to, L), 0, L)
        if (b > a) loads.push({ k: 'u', a, b, w: val * sg })
      } else loads.push({ k: 'p', x: clamp(num(ld.at, 0), 0, L), P: val * sg })
    }
  })
  if (!loads.length) throw new Error('The diagram needs loads with numbers, for example {"kind":"point","at":2,"value":20}.')
  // supports
  const sup = (Array.isArray(spec.supports) ? spec.supports : []).slice(0, 3).filter((s) => s && typeof s === 'object')
  const typeWord = String(spec.beamType || spec.support || '').toLowerCase()
  let a = 0
  let b = L
  let fixed = null
  if (sup.length >= 2) {
    const xs = sup.map((s) => clamp(num(s.at, 0), 0, L)).sort((m, n) => m - n)
    a = xs[0]
    b = xs[xs.length - 1]
    if (b - a < EPS) { a = 0; b = L }
  } else if (sup.length === 1 && /fixed|built|cantilever/.test(String(sup[0].kind || sup[0].type || 'fixed').toLowerCase())) fixed = num(sup[0].at, 0) > L / 2 ? 'right' : 'left'
  else if (/cantilever|fixed/.test(typeWord)) fixed = /right/.test(typeWord) ? 'right' : 'left'

  const lt = (pos, x, side) => pos < x - EPS || (Math.abs(pos - x) <= EPS && side === 'R')
  // model for a beam whose loads are given from the left (fixed end, if any, at x = 0)
  const model = (ls, isFixed) => {
    const totalLoad = ls.reduce((s, q) => s + (q.k === 'p' ? q.P : q.k === 'u' ? q.w * (q.b - q.a) : 0), 0)
    const udlPart = (q, x) => (x > q.a ? Math.min(x, q.b) - q.a : 0)
    const rest = (x, side, Ra, Rb, M0) => {
      // shear and moment at x from everything to the left, with the given reactions
      let V = 0
      let M = M0
      if (lt(isFixed ? 0 : a, x, side)) V += Ra
      if (!isFixed && lt(b, x, side)) V += Rb
      if (x > (isFixed ? 0 : a) - EPS) M += Ra * (x - (isFixed ? 0 : a))
      if (!isFixed && x >= b) M += Rb * (x - b)
      ls.forEach((q) => {
        if (q.k === 'p') {
          if (lt(q.x, x, side)) V -= q.P
          if (x > q.x) M -= q.P * (x - q.x)
        } else if (q.k === 'u') {
          const len = udlPart(q, x)
          V -= q.w * len
          if (len > 0) M -= q.w * len * (x - (q.a + len / 2))
        } else if (lt(q.x, x, side)) M += q.m
      })
      return { V, M }
    }
    if (isFixed) {
      const Ra = totalLoad
      const M0 = -rest(L, 'R', Ra, 0, 0).M
      return { Ra, Rb: 0, M0, f: (x, side) => rest(x, side, Ra, 0, M0) }
    }
    const sumM = ls.reduce((s, q) => s + (q.k === 'p' ? q.P * (q.x - a) : q.k === 'u' ? q.w * (q.b - q.a) * ((q.a + q.b) / 2 - a) : q.m), 0)
    const Rb = sumM / (b - a)
    const Ra = totalLoad - Rb
    return { Ra, Rb, M0: 0, f: (x, side) => rest(x, side, Ra, Rb, 0) }
  }
  let mdl
  let VM
  if (fixed === 'right') {
    const mir = loads.map((q) => (q.k === 'p' ? { ...q, x: L - q.x } : q.k === 'u' ? { ...q, a: L - q.b, b: L - q.a } : { ...q, x: L - q.x, m: -q.m }))
    mdl = model(mir, true)
    VM = (x, side) => {
      const r = mdl.f(L - x, side === 'R' ? 'L' : 'R')
      return { V: -r.V, M: r.M }
    }
  } else {
    mdl = model(loads, fixed === 'left')
    VM = mdl.f
  }
  // breakpoints and sample points
  const bpSet = new Set([0, L])
  if (!fixed) { bpSet.add(a); bpSet.add(b) }
  loads.forEach((q) => { if (q.k === 'u') { bpSet.add(q.a); bpSet.add(q.b) } else bpSet.add(q.x) })
  const bps = [...bpSet].map((v) => Math.round(v * 1e9) / 1e9).sort((m, n) => m - n).filter((v, i, arr) => i === 0 || v - arr[i - 1] > 1e-9)
  const samples = []
  const NS = 180
  for (let i = 0; i < bps.length; i++) {
    if (i > 0) {
      const x0 = bps[i - 1]
      const x1 = bps[i]
      const n = Math.max(1, Math.round(NS * ((x1 - x0) / L)))
      for (let k = 1; k < n; k++) {
        const x = x0 + ((x1 - x0) * k) / n
        samples.push({ x, ...VM(x, 'R') })
      }
    }
    const xl = VM(bps[i], 'L')
    const xr = VM(bps[i], 'R')
    if (i > 0) samples.push({ x: bps[i], ...xl })
    samples.push({ x: bps[i], ...xr })
  }
  samples.sort((m, n) => m.x - n.x || 0)
  // extremes of the bending moment: ends of each piece and the points where the shear is zero
  const cands = []
  bps.forEach((x) => { cands.push({ x, M: VM(x, 'L').M }); cands.push({ x, M: VM(x, 'R').M }) })
  const zeros = []
  for (let i = 1; i < bps.length; i++) {
    const V1 = VM(bps[i - 1], 'R').V
    const V2 = VM(bps[i], 'L').V
    if (V1 * V2 < 0) {
      const xz = bps[i - 1] + ((bps[i] - bps[i - 1]) * V1) / (V1 - V2)
      zeros.push(xz)
      cands.push({ x: xz, M: VM(xz, 'R').M })
    }
  }
  const mMax = cands.reduce((s, c) => (c.M > s.M ? c : s), { M: -Infinity, x: 0 })
  const mMin = cands.reduce((s, c) => (c.M < s.M ? c : s), { M: Infinity, x: 0 })
  const maxV = Math.max(...samples.map((s) => Math.abs(s.V)), 1e-9)
  const posV = Math.max(0, ...samples.map((s) => s.V))
  const negV = Math.max(0, ...samples.map((s) => -s.V))
  const posM = Math.max(0, ...samples.map((s) => s.M))
  const negM = Math.max(0, ...samples.map((s) => -s.M))
  if (maxV < 1e-9 && posM < 1e-9 && negM < 1e-9) throw new Error('These loads give no shear force or bending moment.')

  // ---- drawing ----
  const W = 380
  const x0 = 56
  const x1 = 326
  const X = (x) => x0 + (x / L) * (x1 - x0)
  const titleH = spec.title ? 24 : 0
  const yBeam = titleH + 76
  const sTop = yBeam + 76
  const sH = 128
  const bTop = sTop + sH + 12
  const bH = 140
  const H = Math.round(bTop + bH + 40)
  const st = diagramStyle(p)
  let body = st.defs
  if (spec.title) body += T(W / 2, 18, String(spec.title), { size: 14, weight: 700, fill: p.text })
  // guides down through both plots
  bps.forEach((x) => { body += line(X(x), yBeam + 68, X(x), bTop + bH + 4, p.sub, 0.8, '2 4') })
  // the beam
  body += `<rect x="${x0}" y="${yBeam - 3}" width="${x1 - x0}" height="6" rx="1.5" fill="${st.neutral}" stroke="${p.text}" stroke-width="0.9"/>`
  const sups = fixed ? [{ kind: 'fixed', x: fixed === 'right' ? L : 0 }] : [{ kind: String((sup[0] && (sup[0].kind || sup[0].type)) || 'pin').toLowerCase(), x: a, label: sup[0] && sup[0].label }, { kind: String((sup[sup.length - 1] && sup.length > 1 && (sup[sup.length - 1].kind || sup[sup.length - 1].type)) || 'roller').toLowerCase(), x: b, label: sup.length > 1 ? sup[sup.length - 1].label : undefined }]
  sups.forEach((s, i) => {
    const px = X(s.x)
    if (s.kind === 'fixed') {
      const right = s.x > L / 2
      const wx = right ? px : px - 10
      body += `<rect x="${r1(wx)}" y="${yBeam - 26}" width="10" height="56" fill="${st.neutral}" fill-opacity="0.75" stroke="${p.text}" stroke-width="1.5"/>`
      for (let yy = yBeam - 22; yy < yBeam + 26; yy += 9) body += line(right ? wx + 10 : wx, yy, right ? wx + 18 : wx - 8, yy + 8, p.sub, 1)
    } else if (s.kind === 'roller' || (i === 1 && s.kind !== 'pin')) {
      body += `<polygon points="${r1(px)},${yBeam + 3} ${r1(px - 11)},${yBeam + 21} ${r1(px + 11)},${yBeam + 21}" fill="${st.accentSoft}" stroke="${p.text}" stroke-width="1.5" stroke-linejoin="round"/>`
      body += `<circle cx="${r1(px - 5)}" cy="${yBeam + 25}" r="3.6" fill="none" stroke="${p.text}" stroke-width="1.3"/><circle cx="${r1(px + 5)}" cy="${yBeam + 25}" r="3.6" fill="none" stroke="${p.text}" stroke-width="1.3"/>`
      body += line(px - 16, yBeam + 29, px + 16, yBeam + 29, p.text, 1.5)
    } else {
      body += `<polygon points="${r1(px)},${yBeam + 3} ${r1(px - 11)},${yBeam + 22} ${r1(px + 11)},${yBeam + 22}" fill="${st.accentSoft}" stroke="${p.text}" stroke-width="1.5" stroke-linejoin="round"/>`
      body += line(px - 17, yBeam + 22, px + 17, yBeam + 22, p.text, 1.5)
    }
    if (s.label) body += T(px, yBeam + 46, String(s.label), { size: 13, weight: 700, fill: p.accent, halo: p.bg })
  })
  // reactions
  const rName = (i) => (sups[i] && sups[i].label ? `R_${sups[i].label}` : i === 0 ? 'R_1' : 'R_2')
  if (fixed) body += T(X(fixed === 'right' ? L : 0) + (fixed === 'right' ? -4 : 4), yBeam + 50, `R = ${fmt(Math.abs(mdl.Ra), 4)} ${fu}, M = ${fmt(Math.abs(mdl.M0), 4)} ${mu}`, { size: 11.5, weight: 600, fill: p.accent, halo: p.bg, anchor: fixed === 'right' ? 'end' : 'start' })
  else {
    body += T(X(a), yBeam + 62, `${rName(0)} = ${fmt(mdl.Ra, 4)} ${fu}`, { size: 11.5, weight: 600, fill: p.accent, halo: p.bg, anchor: a < L / 2 ? 'start' : 'end' })
    body += T(X(b), yBeam + 62, `${rName(1)} = ${fmt(mdl.Rb, 4)} ${fu}`, { size: 11.5, weight: 600, fill: p.accent, halo: p.bg, anchor: b > L / 2 ? 'end' : 'start' })
  }
  // loads
  loads.forEach((q) => {
    if (q.k === 'p') {
      const down = q.P >= 0
      const px = X(q.x)
      if (down) body += arrow(px, yBeam - 46, px, yBeam - 4, p.accent, 2, 8)
      else body += arrow(px, yBeam + 46, px, yBeam + 4, p.accent, 2, 8)
      body += T(px, down ? yBeam - 52 : yBeam + 58, `${fmt(Math.abs(q.P), 4)} ${fu}`, { size: 11.5, weight: 700, fill: p.accent, halo: p.bg })
    } else if (q.k === 'u') {
      const xa = X(q.a)
      const xb = X(q.b)
      const top = yBeam - 30
      body += line(xa, top, xb, top, p.accent, 1.6)
      const n = Math.max(2, Math.round((xb - xa) / 17))
      for (let i = 0; i <= n; i++) {
        const xx = xa + ((xb - xa) * i) / n
        body += q.w >= 0 ? arrow(xx, top, xx, yBeam - 4, p.accent, 1.4, 6) : arrow(xx, yBeam + 30, xx, yBeam + 4, p.accent, 1.4, 6)
      }
      body += T((xa + xb) / 2, top - 8, `${fmt(Math.abs(q.w), 4)} ${fu}/${unit}`, { size: 11.5, weight: 700, fill: p.accent, halo: p.bg })
    } else {
      const px = X(q.x)
      body += T(px, yBeam - 30, `${q.m >= 0 ? '\u21BB' : '\u21BA'} ${fmt(Math.abs(q.m), 4)} ${mu}`, { size: 12, weight: 700, fill: p.accent, halo: p.bg })
    }
  })
  // a plot panel: the zero line is placed so the positive and negative parts both fit
  const panel = (title, top, h, pos, neg, vals) => {
    const y0p = top + 34
    const y1p = top + h - (neg > 1e-9 ? 22 : 8)
    const ih = y1p - y0p
    const total = Math.max(pos + neg, 1e-9)
    const zero = neg < 1e-9 ? y1p : pos < 1e-9 ? y0p : y0p + (ih * pos) / total
    const sc = ih / (neg < 1e-9 ? Math.max(pos, 1e-9) : pos < 1e-9 ? Math.max(neg, 1e-9) : total)
    const Y = (v) => zero - v * sc
    body += T(x0 + 8, top + 12, title, { size: 12.5, weight: 700, fill: p.text, anchor: 'start', halo: p.bg })
    let d = `M${r1(X(vals[0].x))} ${r1(zero)}`
    vals.forEach((q) => { d += `L${r1(X(q.x))} ${r1(Y(q.y))}` })
    d += `L${r1(X(vals[vals.length - 1].x))} ${r1(zero)}Z`
    body += `<path d="${d}" fill="${st.accentSoft}" fill-opacity="0.95" stroke="none"/>`
    body += line(x0 - 8, zero, x1 + 8, zero, p.sub, 1.3)
    let dl = `M${r1(X(vals[0].x))} ${r1(zero)}`
    vals.forEach((q) => { dl += `L${r1(X(q.x))} ${r1(Y(q.y))}` })
    dl += `L${r1(X(vals[vals.length - 1].x))} ${r1(zero)}`
    body += `<path d="${dl}" fill="none" stroke="${p.accent}" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round"/>`
    return { zero, Y }
  }
  const lab = (x, y, v, anchor, dy, bold) => T(x, y + dy, `${v > 0 ? '+' : v < 0 ? '\u2212' : ''}${fmt(Math.abs(v), 4)}`, { size: 11, weight: bold ? 700 : 600, fill: p.text, anchor, halo: p.bg })
  // shear force diagram
  const S = panel(`Shear force diagram (${fu})`, sTop, sH, posV, negV, samples.map((s) => ({ x: s.x, y: s.V })))
  const shown = new Set()
  bps.forEach((x, i) => {
    const vl = VM(x, 'L').V
    const vr = VM(x, 'R').V
    const jump = Math.abs(vl - vr) > 1e-9
    const put = (v, anchor, which) => {
      const key = `${r1(X(x))}|${fmt(v, 4)}|${which}`
      if (shown.has(key)) return
      shown.add(key)
      if (Math.abs(v) < 1e-9) return
      body += lab(X(x) + (anchor === 'start' ? 3 : anchor === 'end' ? -3 : 0), S.Y(v), v, anchor, v > 0 ? -5 : 13)
    }
    if (i === 0) put(vr, 'start', 'r')
    else if (i === bps.length - 1) put(vl, 'end', 'l')
    else if (jump) { put(vl, 'end', 'l'); put(vr, 'start', 'r') }
  })
  zeros.forEach((xz) => {
    body += `<circle cx="${r1(X(xz))}" cy="${r1(S.zero)}" r="3.3" fill="${p.bg}" stroke="${p.text}" stroke-width="1.5"/>`
    // put the label on the empty side of the zero line, to the left of the crossing
    const before = VM(xz - 1e-6, 'L').V
    body += T(X(xz) - 5, S.zero + (before > 0 ? 15 : -8), `V = 0 at x = ${fmt(xz, 4)} ${unit}`, { size: 11, weight: 700, fill: p.text, anchor: 'end', halo: p.bg })
  })
  // bending moment diagram
  const B = panel(`Bending moment diagram (${mu})`, bTop, bH, posM, negM, samples.map((s) => ({ x: s.x, y: s.M })))
  const shownM = new Set()
  const mark = (x, m, bold) => {
    const key = `${r1(X(x))}|${fmt(m, 4)}`
    if (shownM.has(key) || Math.abs(m) < 1e-9) return
    shownM.add(key)
    body += `<circle cx="${r1(X(x))}" cy="${r1(B.Y(m))}" r="3.4" fill="${p.accent}" stroke="${p.bg}" stroke-width="1.4"/>`
    const nearRight = X(x) > x1 - 50
    const nearLeft = X(x) < x0 + 50
    body += lab(X(x) + (nearRight ? -5 : nearLeft ? 5 : 0), B.Y(m), m, nearRight ? 'end' : nearLeft ? 'start' : 'middle', m > 0 ? -9 : 17, bold)
  }
  if (mMax.M > 1e-9) mark(mMax.x, mMax.M, true)
  if (mMin.M < -1e-9) mark(mMin.x, mMin.M, true)
  const nearExtreme = (x, m) => (Math.abs(m - mMax.M) <= 0.03 * Math.abs(mMax.M) && Math.abs(x - mMax.x) < 0.15 * L) || (Math.abs(m - mMin.M) <= 0.03 * Math.abs(mMin.M) && Math.abs(x - mMin.x) < 0.15 * L)
  bps.forEach((x) => { const m = VM(x, 'R').M; if (Math.abs(m) > 1e-9 && !nearExtreme(x, m)) mark(x, m, false) })
  // distances along the beam
  bps.forEach((x) => { body += T(X(x), bTop + bH + 18, fmt(x, 4), { size: 10.5, fill: p.sub, halo: p.bg }) })
  body += T(x1 + 6, bTop + bH + 18, `(${unit})`, { size: 10.5, fill: p.sub, anchor: 'start' })
  if (mMax.M > 1e-9) body += T(W / 2, H - 6, `Maximum bending moment = ${fmt(mMax.M, 4)} ${mu} at x = ${fmt(mMax.x, 4)} ${unit}`, { size: 12, weight: 700, fill: p.accent })
  else if (mMin.M < -1e-9) body += T(W / 2, H - 6, `Maximum bending moment = ${fmt(mMin.M, 4)} ${mu} (hogging) at x = ${fmt(mMin.x, 4)} ${unit}`, { size: 12, weight: 700, fill: p.accent })
  return wrap(W, H, body)
}

// ---------------------------------------------------------------------------
// Entry points
// ---------------------------------------------------------------------------
// The AI sometimes leaves out "type". Work it out from the other keys.

// ---------------------------------------------------------------------------
// 12. Stress-strain curve (concept diagram): ductile, brittle and "proof stress" materials.
//     Every point is placed in code, so the labels always sit on the curve they name.
// ---------------------------------------------------------------------------
function stressStrain(spec, p) {
  const kindRaw = String(spec.kind || spec.material || 'ductile').toLowerCase()
  const kind = /brit|glass|cast|ceram|concrete/.test(kindRaw) ? 'brittle' : /proof|offset|alumin|copper|no.?yield|smooth/.test(kindRaw) ? 'proof' : 'ductile'
  const unit = spec.unit ? String(spec.unit) : 'MPa'
  const val = (...keys) => {
    for (const k of keys) {
      const v = Number(spec[k])
      if (spec[k] !== undefined && spec[k] !== null && spec[k] !== '' && Number.isFinite(v)) return ` (${fmt(v)} ${unit})`
    }
    return ''
  }
  const W = 380
  const dy = spec.title ? 30 : 10
  const ox = 56
  const oy = 250 + dy
  const GREEN = '#22a979'
  const ORANGE = '#e0703c'
  const DOT = '#4aa3ff'
  const P = (q) => [q[0], q[1] + dy]
  const dot = (q) => `<circle cx="${r1(q[0])}" cy="${r1(q[1])}" r="3.8" fill="${DOT}" stroke="${p.bg}" stroke-width="1.5"/>`
  const mark = (q, letter, mx, my, anchor = 'middle') => dot(q) + T(q[0] + mx, q[1] + my, letter, { size: 13, weight: 700, anchor, fill: p.text, halo: p.bg })
  const cross = (q) => line(q[0] - 5, q[1] - 5, q[0] + 5, q[1] + 5, p.text, 2) + line(q[0] - 5, q[1] + 5, q[0] + 5, q[1] - 5, p.text, 2)
  const stroke = (d, col) => `<path d="${d}" fill="none" stroke="${col}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`
  const st = diagramStyle(p)
  let body = st.defs
  if (spec.title) body += T(W / 2, 20, String(spec.title), { size: 14, weight: 700, fill: p.text })
  body += arrow(ox, oy, ox, 22 + dy, p.sub, 1.6, 8)
  body += arrow(ox, oy, 356, oy, p.sub, 1.6, 8)
  body += T(ox + 8, 18 + dy, 'Stress \u03C3 = F/A', { size: 12, anchor: 'start', fill: p.text })
  body += T(356, oy + 18, 'Strain \u03B5 = \u0394L/L', { size: 12, anchor: 'end', fill: p.text })
  body += T(ox - 6, oy + 14, 'O', { size: 13, weight: 700, anchor: 'end', fill: p.text })

  let regions = []
  let items = []
  if (kind === 'ductile') {
    const O = P([56, 250])
    const A = P([86, 146])
    const B = P([92, 132])
    const C = P([99, 110])
    const D = P([107, 124])
    const E = P([240, 60])
    const F = P([322, 118])
    body += stroke(`M${r1(O[0])} ${r1(O[1])}L${r1(A[0])} ${r1(A[1])}L${r1(B[0])} ${r1(B[1])}`, GREEN)
    body += stroke(smoothPath([B, C, D, P([120, 121]), P([133, 124]), P([146, 118]), P([170, 98]), P([205, 73]), E, P([272, 67]), P([300, 86]), F]), ORANGE)
    // unloading path from a point on the strain-hardening part: parallel to the elastic line, leaves the permanent set
    const U = P([190, 84])
    const slope = (250 - 146) / (86 - 56)
    const xEnd = 190 - (250 - 84) / slope
    body += line(U[0], U[1], xEnd, oy, p.sub, 1.6, '5 4')
    body += arrow((ox + xEnd) / 2, oy + 12, ox, oy + 12, p.sub, 1.4, 6) + arrow((ox + xEnd) / 2, oy + 12, xEnd, oy + 12, p.sub, 1.4, 6)
    body += T((ox + xEnd) / 2, oy + 28, 'Permanent set', { size: 11, fill: p.sub })
    body += mark(A, 'A', -9, 4, 'end') + mark(B, 'B', -9, -2, 'end') + mark(C, 'C', 0, -9) + mark(D, 'D', 8, 16, 'start')
    body += mark(E, 'E', 0, -10) + dot(F) + cross(F) + T(F[0] + 11, F[1] + 5, 'F', { size: 13, weight: 700, anchor: 'start', fill: p.text, halo: p.bg })
    regions = ['Elastic region (O to B)', 'Plastic region (B to F)']
    items = [
      'A: Proportional limit' + val('proportional'),
      'B: Elastic limit' + val('elastic'),
      'C: Upper yield point' + val('upper_yield', 'yield'),
      'D: Lower yield point' + val('lower_yield'),
      'E: Ultimate tensile strength' + val('uts'),
      'F: Breaking (fracture) point' + val('fracture'),
      'Dashed line: unloading path (parallel to O to A)',
    ]
  } else if (kind === 'brittle') {
    const O = P([56, 250])
    const F = P([262, 112])
    // glass and ceramics follow Hooke's law almost to the end (straight line); cast iron bends slightly from the start
    const straight = /glass|ceram/.test(`${kindRaw} ${String(spec.title || '').toLowerCase()}`)
    body += stroke(straight ? `M${r1(O[0])} ${r1(O[1])}L${r1(F[0])} ${r1(F[1])}` : smoothPath([O, P([110, 205]), P([170, 160]), P([220, 131]), F]), GREEN)
    body += dot(F) + cross(F) + T(F[0] + 11, F[1] + 5, 'F', { size: 13, weight: 700, anchor: 'start', fill: p.text, halo: p.bg })
    regions = ['Elastic region (O to F)']
    items = [
      straight ? 'O to F: straight line (Hooke\'s law holds)' : 'O to F: elastic only, slight curve (not perfectly linear)',
      'F: Fracture point' + val('fracture') + ' (also the ultimate strength)',
      'No yield point and no necking (brittle)',
    ]
  } else {
    const O = P([56, 250])
    const A = P([84, 152])
    const Y = P([110, 111])
    const E = P([235, 58])
    const F = P([302, 98])
    body += stroke(`M${r1(O[0])} ${r1(O[1])}L${r1(A[0])} ${r1(A[1])}`, GREEN)
    body += stroke(smoothPath([A, P([97, 128]), Y, P([140, 90]), P([185, 70]), E, P([272, 66]), F]), ORANGE)
    body += line(70, oy, Y[0], Y[1], p.sub, 1.6, '5 4')
    body += T(76, oy + 14, '0.2% offset', { size: 11, anchor: 'start', fill: p.sub })
    body += mark(A, 'A', -9, 4, 'end') + mark(Y, 'Y', 10, 15, 'start') + mark(E, 'E', 0, -10)
    body += dot(F) + cross(F) + T(F[0] + 11, F[1] + 5, 'F', { size: 13, weight: 700, anchor: 'start', fill: p.text, halo: p.bg })
    regions = ['Elastic region (O to A)', 'Plastic region (A to F)']
    items = [
      'A: Proportional limit' + val('proportional'),
      'Y: Proof stress' + val('proof', 'yield') + ', 0.2% offset',
      'E: Ultimate tensile strength' + val('uts'),
      'F: Breaking (fracture) point' + val('fracture'),
      'No clear yield point: proof stress is used',
    ]
  }

  // legend under the drawing
  let y = oy + 50
  regions.forEach((label, i) => {
    const x = i === 0 ? 24 : 200
    body += line(x, y - 4, x + 20, y - 4, i === 0 ? GREEN : ORANGE, 3)
    body += T(x + 27, y, label, { size: 12, anchor: 'start', fill: p.text })
  })
  y += 8
  items.forEach((text) => {
    y += 17
    body += T(24, y, text, { size: 12, anchor: 'start', fill: p.text })
  })
  y += 22
  body += T(24, y, 'Schematic diagram, not to scale', { size: 11, anchor: 'start', fill: p.sub, italic: true })
  return wrap(W, y + 12, body)
}

// ---------------------------------------------------------------------------
// 13. Mohr's circle (plane stress). The centre, radius, principal stresses, maximum shear stress and
//     principal angle are all calculated here from sx, sy and txy, and printed under the drawing.
//     Shear stress is plotted downward for positive txy (the usual textbook convention).
// ---------------------------------------------------------------------------
function mohr(spec, p) {
  const sx = Number(spec.sx)
  const sy = Number(spec.sy)
  const txy = spec.txy === undefined || spec.txy === null || spec.txy === '' ? 0 : Number(spec.txy)
  if (![sx, sy, txy].every(Number.isFinite)) throw new Error("Mohr's circle needs the numbers sx, sy and txy.")
  const unit = spec.unit ? String(spec.unit) : 'MPa'
  const avg = (sx + sy) / 2
  const dx = (sx - sy) / 2
  const R = Math.hypot(dx, txy)
  if (!(R > 1e-9)) throw new Error('This stress state is a single point (a circle of zero radius).')
  const s1 = avg + R
  const s2 = avg - R
  const alpha = Math.atan2(txy, dx) // 2 x principal angle, counter-clockwise when positive
  const W = 380
  const left = 30
  const pw = 320
  const xmin = Math.min(0, s2)
  const xmax = Math.max(0, s1)
  const span = xmax - xmin
  const pad = span * 0.2
  const sc = Math.min(pw / (span + 2 * pad), 125 / R)
  const offX = left + (pw - (span + 2 * pad) * sc) / 2
  const X = (v) => offX + (v - xmin + pad) * sc
  const rpx = R * sc
  const cy = (spec.title ? 30 : 10) + rpx + 36
  const cx = X(avg)
  const ax0 = X(0)
  const sgn = txy >= 0 ? 1 : -1
  const dot = (x, y, c = p.accent) => `<circle cx="${r1(x)}" cy="${r1(y)}" r="4" fill="${c}" stroke="${p.bg}" stroke-width="1.5"/>`
  const st = diagramStyle(p)
  let body = st.defs
  if (spec.title) body += T(W / 2, 20, String(spec.title), { size: 14, weight: 700, fill: p.text })
  body += arrow(offX - 6, cy, 372, cy, p.sub, 1.5, 8) + T(372, cy - 8, '\u03C3', { size: 13, anchor: 'end', fill: p.text })
  body += arrow(ax0, cy - rpx - 22, ax0, cy + rpx + 28, p.sub, 1.5, 8) + T(ax0 + 8, cy + rpx + 28, '\u03C4', { size: 13, anchor: 'start', fill: p.text })
  body += `<circle cx="${r1(cx)}" cy="${r1(cy)}" r="${r1(rpx)}" fill="${st.accentSoft}" fill-opacity="0.8" stroke="${p.accent}" stroke-width="2.4"/>`
  const Xp = [X(sx), cy + txy * sc]
  const Yp = [X(sy), cy - txy * sc]
  body += line(Xp[0], Xp[1], Yp[0], Yp[1], p.sub, 1.4, '5 4')
  if (Math.abs(alpha) > 0.06) {
    const ra = Math.min(34, rpx * 0.4)
    const sp = [cx + ra * Math.cos(alpha), cy + ra * Math.sin(alpha)]
    body += `<path d="M${r1(sp[0])} ${r1(sp[1])}A${r1(ra)} ${r1(ra)} 0 0 ${alpha > 0 ? 0 : 1} ${r1(cx + ra)} ${r1(cy)}" fill="none" stroke="${p.text}" stroke-width="1.5"/>`
    body += T(cx + (ra + 14) * Math.cos(alpha / 2), cy + (ra + 14) * Math.sin(alpha / 2) + 4, '2\u03B8_p', { size: 11.5, fill: p.text, halo: p.bg })
  }
  body += dot(cx, cy, p.text) + T(cx, cy + (sgn > 0 ? 16 : -9), 'C', { size: 12, weight: 700, fill: p.text, halo: p.bg })
  body += dot(cx, cy - rpx) + dot(cx, cy + rpx)
  body += T(cx, cy - rpx - 9, `\u03C4_{max} = ${fmt(R)}`, { size: 11.5, weight: 700, fill: p.text, halo: p.bg })
  body += dot(X(s1), cy) + dot(X(s2), cy)
  body += T(X(s1), sgn > 0 ? cy - 10 : cy + 19, `\u03C3_1 = ${fmt(s1)}`, { size: 11.5, weight: 700, fill: p.text, halo: p.bg })
  body += T(X(s2), sgn > 0 ? cy + 19 : cy - 10, `\u03C3_2 = ${fmt(s2)}`, { size: 11.5, weight: 700, fill: p.text, halo: p.bg })
  body += dot(Xp[0], Xp[1], p.text) + dot(Yp[0], Yp[1], p.text)
  if (Math.abs(txy) > 0.15 * R) {
    body += T(Xp[0] + (sx >= avg ? 8 : -8), Xp[1] + 14, `X (${fmt(sx)}, ${fmt(txy)})`, { size: 11.5, weight: 700, anchor: sx >= avg ? 'start' : 'end', fill: p.text, halo: p.bg })
    body += T(Yp[0] + (sy >= avg ? 8 : -8), Yp[1] - 8, `Y (${fmt(sy)}, ${fmt(-txy)})`, { size: 11.5, weight: 700, anchor: sy >= avg ? 'start' : 'end', fill: p.text, halo: p.bg })
  }
  const deg = (alpha * 180) / Math.PI
  const lines = [
    `Centre C = (\u03C3_x + \u03C3_y)/2 = ${fmt(avg)} ${unit}`,
    `Radius R = ${fmt(R)} ${unit}`,
    `\u03C3_1 = ${fmt(s1)} ${unit}, \u03C3_2 = ${fmt(s2)} ${unit}`,
    `\u03C4_{max} = R = ${fmt(R)} ${unit}`,
    `Check: \u03C3_1 + \u03C3_2 = \u03C3_x + \u03C3_y = ${fmt(sx + sy)} ${unit}`,
    Math.abs(alpha) > 0.06 ? `2\u03B8_p = ${fmt(Math.abs(deg))}\u00B0, so \u03B8_p = ${fmt(Math.abs(deg) / 2)}\u00B0 ${deg >= 0 ? 'counter-clockwise' : 'clockwise'} from the x-axis to \u03C3_1` : '\u03B8_p = 0: the x and y faces are already the principal planes',
    'Positive \u03C4_{xy} is plotted downward',
  ]
  let y = cy + rpx + 52
  lines.forEach((t) => { body += T(24, y, t, { size: 12, anchor: 'start', fill: p.text }); y += 17 })
  return wrap(W, y + 4, body)
}

// ---------------------------------------------------------------------------
// 14. Engine and power cycles on a P-V diagram: Otto, Diesel, Carnot, Brayton.
//     The curves are calculated (isentropic: P V^g = constant, isothermal: P V = constant).
// ---------------------------------------------------------------------------
function pvCycle(spec, p) {
  const raw = String(spec.cycle || spec.kind || 'otto').toLowerCase()
  const kind = /diesel/.test(raw) ? 'diesel' : /carnot/.test(raw) ? 'carnot' : /brayton|joule|turbine/.test(raw) ? 'brayton' : 'otto'
  const g = clamp(num(spec.gamma, 1.4), 1.1, 1.67)
  const rIn = Number(spec.r)
  const rcIn = Number(spec.rc)
  let st
  let segs
  let names
  let effLines = []
  if (kind === 'otto') {
    const rd = 3
    const P2 = Math.pow(rd, g)
    const P3 = P2 * 3
    st = [[1, 1], [1 / rd, P2], [1 / rd, P3], [1, P3 * Math.pow(1 / rd, g)]]
    segs = ['isentropic', 'isochoric', 'isentropic', 'isochoric']
    names = ['Isentropic compression', 'Constant-volume heat addition', 'Isentropic expansion (power stroke)', 'Constant-volume heat rejection']
    effLines = ['\u03B7 = 1 - 1/r^(\u03B3-1)']
    if (rIn > 1) effLines.push(`For r = ${fmt(rIn)}: \u03B7 = ${fmt(100 * (1 - 1 / Math.pow(rIn, g - 1)))} %`)
  } else if (kind === 'diesel') {
    const rd = 5
    const rc = rcIn > 1 ? clamp(rcIn, 1.3, 3) : 1.8
    const P2 = Math.pow(rd, g)
    const V3 = rc / rd
    st = [[1, 1], [1 / rd, P2], [V3, P2], [1, P2 * Math.pow(V3, g)]]
    segs = ['isentropic', 'isobaric', 'isentropic', 'isochoric']
    names = ['Isentropic compression', 'Constant-pressure heat addition', 'Isentropic expansion', 'Constant-volume heat rejection']
    effLines = ['\u03B7 = 1 - [1/r^(\u03B3-1)] x [(r_c^\u03B3 - 1) / (\u03B3 (r_c - 1))]']
    if (rIn > 1 && rcIn > 1) effLines.push(`For r = ${fmt(rIn)}, r_c = ${fmt(rcIn)}: \u03B7 = ${fmt(100 * (1 - (1 / Math.pow(rIn, g - 1)) * ((Math.pow(rcIn, g) - 1) / (g * (rcIn - 1)))))} %`)
  } else if (kind === 'brayton') {
    const rp = 3
    const V2 = Math.pow(1 / rp, 1 / g)
    const V3 = V2 * 2.2
    st = [[1, 1], [V2, rp], [V3, rp], [V3 * Math.pow(rp, 1 / g), 1]]
    segs = ['isentropic', 'isobaric', 'isentropic', 'isobaric']
    names = ['Isentropic compression (compressor)', 'Constant-pressure heat addition (combustor)', 'Isentropic expansion (turbine)', 'Constant-pressure heat rejection']
    effLines = ['\u03B7 = 1 - 1/r_p^((\u03B3-1)/\u03B3)']
    if (rIn > 1) effLines.push(`For r_p = ${fmt(rIn)}: \u03B7 = ${fmt(100 * (1 - 1 / Math.pow(rIn, (g - 1) / g)))} %`)
  } else {
    const V3 = 6
    const P2 = 2
    const P3 = P2 * Math.pow(2 / V3, g)
    const cL = P3 * V3
    const V4 = Math.pow(4 / cL, 1 / (g - 1))
    st = [[1, 4], [2, P2], [V3, P3], [V4, cL / V4]]
    segs = ['isothermal', 'isentropic', 'isothermal', 'isentropic']
    names = ['Isothermal expansion (heat in at T_H)', 'Adiabatic (isentropic) expansion', 'Isothermal compression (heat out at T_L)', 'Adiabatic (isentropic) compression']
    effLines = ['\u03B7 = 1 - T_L/T_H (temperatures in kelvin)']
    const th = Number(spec.th)
    const tl = Number(spec.tl)
    if (th > 0 && tl > 0 && tl < th) effLines.push(`For T_H = ${fmt(th)} K, T_L = ${fmt(tl)} K: \u03B7 = ${fmt(100 * (1 - tl / th))} %`)
  }
  const sample = (type, A, B) => {
    if (type === 'isochoric' || type === 'isobaric') return [A, B]
    const out = []
    for (let k = 0; k <= 36; k++) {
      const V = A[0] + ((B[0] - A[0]) * k) / 36
      out.push([V, type === 'isothermal' ? (A[1] * A[0]) / V : A[1] * Math.pow(A[0] / V, g)])
    }
    return out
  }
  const W = 380
  const left = 56
  const right = 350
  const top = 58
  const bottom = top + 230
  const Vmax = Math.max(...st.map((q) => q[0])) * 1.12
  const Pmax = Math.max(...st.map((q) => q[1])) * 1.12
  const X = (v) => left + (v / Vmax) * (right - left)
  const Y = (q) => bottom - (q / Pmax) * (bottom - top)
  const sty = diagramStyle(p)
  let body = sty.defs
  if (spec.title) body += T(W / 2, 20, String(spec.title), { size: 14, weight: 700, fill: p.text })
  else body += T(W / 2, 20, `${kind === 'otto' ? 'Otto' : kind === 'diesel' ? 'Diesel' : kind === 'brayton' ? 'Brayton' : 'Carnot'} cycle on a P-V diagram`, { size: 14, weight: 700, fill: p.text })
  body += arrow(left, bottom, right + 14, bottom, p.sub, 1.6, 8) + arrow(left, bottom, left, top - 10, p.sub, 1.6, 8)
  body += T(right + 14, bottom + 18, 'Volume V', { size: 12, anchor: 'end', fill: p.text })
  body += T(left + 8, top - 12, 'Pressure P', { size: 12, anchor: 'start', fill: p.text })
  const sc = (q) => [X(q[0]), Y(q[1])]
  segs.forEach((type, i) => {
    const pts = sample(type, st[i], st[(i + 1) % 4]).map(sc)
    body += `<path d="${pts.map((q, k) => `${k ? 'L' : 'M'}${r1(q[0])} ${r1(q[1])}`).join('')}Z" fill="${sty.accentSoft}" fill-opacity="0.7" stroke="none"/>`
    body += `<path d="${pts.map((q, k) => `${k ? 'L' : 'M'}${r1(q[0])} ${r1(q[1])}`).join('')}" fill="none" stroke="${p.accent}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>`
    const n = pts.length
    const a = n === 2 ? [pts[0][0] + (pts[1][0] - pts[0][0]) * 0.45, pts[0][1] + (pts[1][1] - pts[0][1]) * 0.45] : pts[Math.floor((n - 1) * 0.46)]
    const b = n === 2 ? [pts[0][0] + (pts[1][0] - pts[0][0]) * 0.58, pts[0][1] + (pts[1][1] - pts[0][1]) * 0.58] : pts[Math.ceil((n - 1) * 0.6)]
    if (Math.hypot(pts[n - 1][0] - pts[0][0], pts[n - 1][1] - pts[0][1]) > 26) body += arrow(a[0], a[1], b[0], b[1], p.accent, 2.6, 9)
  })
  const pts4 = st.map(sc)
  const mx = pts4.reduce((s, q) => s + q[0], 0) / 4
  const my = pts4.reduce((s, q) => s + q[1], 0) / 4
  pts4.forEach((q, i) => {
    const ux = q[0] - mx
    const uy = q[1] - my
    const d = Math.hypot(ux, uy) || 1
    body += `<circle cx="${r1(q[0])}" cy="${r1(q[1])}" r="3.8" fill="${p.text}" stroke="${p.bg}" stroke-width="1.5"/>`
    body += T(q[0] + (ux / d) * 13, q[1] + (uy / d) * 13 + 4, String(i + 1), { size: 13, weight: 700, fill: p.text, halo: p.bg })
  })
  let y = bottom + 40
  names.forEach((nm, i) => { body += T(24, y, `${i + 1} to ${((i + 1) % 4) + 1}: ${nm}`, { size: 12, anchor: 'start', fill: p.text }); y += 17 })
  y += 6
  effLines.forEach((t) => { body += T(24, y, t, { size: 12, weight: 600, anchor: 'start', fill: p.text }); y += 17 })
  y += 4
  body += T(24, y, 'Schematic diagram, not to scale', { size: 11, anchor: 'start', fill: p.sub, italic: true })
  return wrap(W, y + 12, body)
}

// ---------------------------------------------------------------------------
// 15. Fatigue S-N curve: steel (endurance limit) or aluminium (no endurance limit).
// ---------------------------------------------------------------------------
function snCurve(spec, p) {
  const alu = /alumin|copper|non.?ferrous|no.?limit/.test(String(spec.material || spec.kind || 'steel').toLowerCase())
  const unit = spec.unit ? String(spec.unit) : 'MPa'
  const val = (k) => (spec[k] !== undefined && spec[k] !== null && spec[k] !== '' && Number.isFinite(Number(spec[k])) ? ` (${fmt(Number(spec[k]))} ${unit})` : '')
  const W = 380
  const dy = spec.title ? 30 : 10
  const left = 62
  const right = 350
  const top = 30 + dy
  const bottom = 250 + dy
  const X = (e) => left + ((e - 3) / 6) * (right - left)
  const yTop = top + 16
  const y0 = top + 42
  const yKnee = top + 140
  const st = diagramStyle(p)
  let body = st.defs
  if (spec.title) body += T(W / 2, 20, String(spec.title), { size: 14, weight: 700, fill: p.text })
  body += arrow(left, bottom, right + 14, bottom, p.sub, 1.6, 8) + arrow(left, bottom, left, top - 10, p.sub, 1.6, 8)
  body += T(left + 8, top - 12, 'Stress amplitude S', { size: 12, anchor: 'start', fill: p.text })
  for (let e = 3; e <= 9; e++) {
    body += line(X(e), bottom, X(e), bottom + 5, p.sub, 1.2)
    body += T(X(e), bottom + 19, `10^${e}`, { size: 10.5, fill: p.sub })
  }
  body += T((left + right) / 2, bottom + 37, 'Number of cycles to failure N (log scale)', { size: 12, fill: p.text })
  body += line(left, yTop, right, yTop, p.sub, 1.2, '5 4') + T(right, yTop - 6, `S_u, ultimate strength${val('su')}`, { size: 11, anchor: 'end', fill: p.text, halo: p.bg })
  let items
  if (!alu) {
    body += line(left, yKnee, right, yKnee, p.sub, 1.2, '5 4')
    body += `<path d="M${r1(X(3))} ${r1(y0)}L${r1(X(6))} ${r1(yKnee)}L${r1(right)} ${r1(yKnee)}" fill="none" stroke="${p.accent}" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/>`
    body += `<circle cx="${r1(X(6))}" cy="${r1(yKnee)}" r="4.6" fill="${st.sphere}" stroke="${p.accent}" stroke-width="1.5"/>`
    body += T(right, yKnee + 16, `S_e, endurance limit${val('se')}`, { size: 11, anchor: 'end', fill: p.text, halo: p.bg })
    items = ['Steel: the curve levels off at the endurance limit S_e', 'Above S_e the life is finite and falls as stress rises', 'At or below S_e the life is effectively infinite']
  } else {
    const yEnd = top + 166
    body += `<path d="${smoothPath([[X(3), y0], [X(4.5), top + 78], [X(6), top + 114], [X(7.5), top + 144], [X(8.7), yEnd]])}" fill="none" stroke="${p.accent}" stroke-width="2.8" stroke-linecap="round"/>`
    body += `<circle cx="${r1(X(8.7))}" cy="${r1(yEnd)}" r="4.6" fill="${st.sphere}" stroke="${p.accent}" stroke-width="1.5"/>`
    body += line(X(8.7), yEnd, X(8.7), bottom, p.sub, 1.2, '5 4')
    body += T(X(8.7) - 8, yEnd + 18, `Fatigue strength at 5\u00D710^8 cycles${val('sf')}`, { size: 11, anchor: 'end', fill: p.text, halo: p.bg })
    items = ['Aluminium: no endurance limit, the curve keeps falling', 'So a fatigue strength is quoted at a stated life', 'for example at 5\u00D710^8 cycles']
  }
  let y = bottom + 62
  items.forEach((t) => { body += T(24, y, t, { size: 12, anchor: 'start', fill: p.text }); y += 17 })
  y += 4
  body += T(24, y, 'Schematic diagram, not to scale', { size: 11, anchor: 'start', fill: p.sub, italic: true })
  return wrap(W, y + 12, body)
}

// ---------------------------------------------------------------------------
// 16. Pulley systems: Atwood machine, mass on a table, mass on an incline, block and tackle.
//     Accelerations, tensions and friction are calculated here from the numbers given, so the
//     arrows, the labels and the printed answers always agree. Rope and pulleys are ideal.
// ---------------------------------------------------------------------------
function pulley(spec, p) {
  const raw = String(spec.kind || spec.system || spec.layout || '').toLowerCase()
  const kind = /tackle|mechanical/.test(raw) ? 'tackle' : /incline|slope|ramp/.test(raw) ? 'incline' : /table|horizontal|surface|flat/.test(raw) ? 'table' : /atwood/.test(raw) ? 'atwood' : ('n' in spec && !('m1' in spec)) ? 'tackle' : 'atwood'
  const W = 380
  const RED = '#e5645b'
  const GREEN = '#22a979'
  const st = diagramStyle(p)
  const has = (k) => spec[k] !== undefined && spec[k] !== null && spec[k] !== '' && Number.isFinite(Number(spec[k]))
  const g = has('g') && Number(spec.g) > 0 ? Number(spec.g) : 9.8
  const ms = (m, size) => `<rect x="${r1(m.cx - m.w / 2)}" y="${r1(m.top)}" width="${m.w}" height="${m.h}" rx="3" fill="${st.neutral}" fill-opacity="0.92" stroke="${p.text}" stroke-width="1.8" filter="${st.shadowSm}"/>` + T(m.cx, m.top + m.h / 2 + 5, m.label, { size, weight: 700, fill: p.text })
  const sizeOf = (m, ref) => clamp(Math.round(34 + 14 * (m / ref)), 34, 48)
  let body = st.defs
  let lines = []
  let H = 300
  if (spec.title) body += T(W / 2, 18, String(spec.title), { size: 14, weight: 700, fill: p.text })
  const dy = spec.title ? 22 : 0
  // Printed answers: long lines are wrapped so nothing runs off the drawing.
  const emit = (arr, y0, boldFirst, greyLast) => {
    let out = ''
    let yy = y0
    arr.forEach((t, i) => {
      const last = greyLast && i === arr.length - 1
      wrapWords(t, 58).forEach((seg, k) => {
        out += T(k ? 34 : 24, yy, seg, { size: 12, anchor: 'start', weight: i === 0 && boldFirst && k === 0 ? 600 : 400, fill: last ? p.sub : p.text, italic: last })
        yy += 17
      })
    })
    return [out, yy]
  }

  // ---------------- Atwood machine ----------------
  if (kind === 'atwood') {
    const m1 = has('m1') ? Number(spec.m1) : NaN
    const m2 = has('m2') ? Number(spec.m2) : NaN
    const nums = m1 > 0 && m2 > 0
    if (has('m1') && !(m1 > 0)) throw new Error('The masses must be greater than 0.')
    if (has('m2') && !(m2 > 0)) throw new Error('The masses must be greater than 0.')
    const mu = '' // Atwood machine has no friction
    const diff = nums ? m2 - m1 : 0
    const a = nums ? (Math.abs(diff) * g) / (m1 + m2) : 0
    const Tn = nums ? (2 * m1 * m2 * g) / (m1 + m2) : 0
    const heavy = !nums || Math.abs(diff) < 1e-9 ? 0 : diff > 0 ? 2 : 1
    const ref = nums ? Math.max(m1, m2) : 1
    const w1 = nums ? sizeOf(m1, ref) : 42
    const w2 = nums ? sizeOf(m2, ref) : 42
    const cx1 = 160
    const cx2 = 220
    const pr = 30
    const pcx = 190
    const pcy = dy + 82
    const base = pcy + 82
    const drop = nums ? 26 : 0
    const t1 = heavy === 1 ? base + drop : heavy === 2 ? base - drop : base
    const t2 = heavy === 2 ? base + drop : heavy === 1 ? base - drop : base
    const bh = 42
    // ceiling and rod
    body += line(pcx - 46, dy + 30, pcx + 46, dy + 30, p.text, 2)
    for (let x = pcx - 46; x < pcx + 46; x += 9) body += line(x, dy + 30, x + 7, dy + 22, p.sub, 1)
    body += line(pcx, dy + 30, pcx, pcy, p.text, 2)
    // ropes and pulley
    body += line(cx1, pcy, cx1, t1, p.text, 1.8) + line(cx2, pcy, cx2, t2, p.text, 1.8)
    body += `<circle cx="${pcx}" cy="${pcy}" r="${pr}" fill="${st.sphereNeutral}" stroke="${p.text}" stroke-width="2.4" filter="${st.shadowSm}"/><circle cx="${pcx}" cy="${pcy}" r="4" fill="${p.text}"/>`
    body += `<path d="M${cx1} ${pcy} A${pr} ${pr} 0 0 1 ${cx2} ${pcy}" fill="none" stroke="${p.text}" stroke-width="2.4"/>`
    const bx = [{ cx: cx1, top: t1, w: w1, h: bh, label: 'm_1' }, { cx: cx2, top: t2, w: w2, h: bh, label: 'm_2' }]
    bx.forEach((m, i) => {
      body += ms(m, 14)
      const side = i === 0 ? -1 : 1
      const anchor = i === 0 ? 'end' : 'start'
      // tension up, weight down
      body += arrow(m.cx, m.top, m.cx, m.top - 32, p.accent, 2.4, 9)
      body += T(m.cx + side * 8, m.top - 20, 'T', { size: 13, weight: 700, fill: p.accent, anchor, halo: p.bg })
      body += arrow(m.cx, m.top + m.h, m.cx, m.top + m.h + 34, RED, 2.4, 9)
      body += T(m.cx + side * 10, m.top + m.h + 32, `m_${i + 1} g`, { size: 13, weight: 700, fill: RED, anchor, halo: p.bg })
    })
    // acceleration arrows on the outer sides
    if (heavy) {
      const up = heavy === 2 ? bx[0] : bx[1]
      const dn = heavy === 2 ? bx[1] : bx[0]
      ;[[up, -1], [dn, 1]].forEach(([m, dir]) => {
        const ax = m.cx + (m === bx[0] ? -1 : 1) * 54
        const mid = m.top + m.h / 2
        if (dir < 0) body += arrow(ax, mid + 14, ax, mid - 20, GREEN, 2.4, 9)
        else body += arrow(ax, mid - 14, ax, mid + 20, GREEN, 2.4, 9)
        body += T(ax + (m === bx[0] ? -7 : 7), mid + 4, 'a', { size: 13, weight: 700, fill: GREEN, anchor: m === bx[0] ? 'end' : 'start', italic: true })
      })
    }
    const bottom = Math.max(t1, t2) + bh + 34
    if (nums) {
      lines.push(`m_1 = ${fmt(m1)} kg, m_2 = ${fmt(m2)} kg, g = ${fmt(g)} m/s^2`)
      if (heavy) {
        const hv = heavy === 2 ? 'm_2' : 'm_1'
        const lt = heavy === 2 ? 'm_1' : 'm_2'
        lines.push(`${hv} (the heavier mass) moves down, ${lt} moves up`)
        lines.push(`a = (${hv} \u2212 ${lt}) g / (m_1 + m_2) = ${fmt(a)} m/s^2`)
      } else lines.push('The masses are equal, so a = 0 and the system stays at rest')
      lines.push(`T = 2 m_1 m_2 g / (m_1 + m_2) = ${fmt(Tn)} N`)
      lines.push(`Check: T = m_1 (g + a) for the mass going up = ${fmt(heavy ? (heavy === 2 ? m1 : m2) * (g + a) : m1 * g)} N`)
    } else {
      lines.push('a = (m_heavy \u2212 m_light) g / (m_1 + m_2)')
      lines.push('T = 2 m_1 m_2 g / (m_1 + m_2)')
    }
    lines.push('Light, frictionless pulley and a rope that does not stretch')
    let y = bottom + 20
    { const r = emit(lines, y, nums, false); body += r[0]; y = r[1] }
    H = y + 4
    void mu
    return wrap(W, H, body)
  }

  // ---------------- mass on a table with a hanging mass ----------------
  if (kind === 'table') {
    const m1 = has('m1') ? Number(spec.m1) : NaN
    const m2 = has('m2') ? Number(spec.m2) : NaN
    const nums = m1 > 0 && m2 > 0
    if ((has('m1') && !(m1 > 0)) || (has('m2') && !(m2 > 0))) throw new Error('The masses must be greater than 0.')
    const mu = has('mu') ? clamp(Number(spec.mu), 0, 5) : 0
    const fmax = nums ? mu * m1 * g : 0
    const drive = nums ? m2 * g : 0
    const moving = nums && drive > fmax + 1e-9
    const a = moving ? (drive - fmax) / (m1 + m2) : 0
    const Tn = nums ? (moving ? m1 * (a + mu * g) : drive) : 0
    const ty = dy + 120 // table top
    const bh = 44
    const bw1 = nums ? sizeOf(m1, Math.max(m1, m2)) + 14 : 60
    const cxb = 118
    const bcy = ty - bh / 2
    const pcx = 294
    const pcy = ty
    const pr = 20
    const ropeY = pcy - pr
    const hw = nums ? sizeOf(m2, Math.max(m1, m2)) : 44
    const hx = pcx + pr
    const htop = pcy + 78
    // table
    body += `<rect x="24" y="${ty}" width="${pcx - pr - 24 + 2}" height="16" fill="${st.neutral}" fill-opacity="0.7" stroke="${p.text}" stroke-width="1.8"/>`
    for (let x = 30; x < pcx - pr - 6; x += 10) body += line(x, ty + 16, x - 7, ty + 24, p.sub, 1)
    body += line(pcx - pr + 2, ty + 12, pcx - 4, pcy + 4, p.text, 2)
    // rope, pulley, hanging mass
    body += line(cxb + bw1 / 2, ropeY, pcx, ropeY, p.text, 1.8)
    body += `<circle cx="${pcx}" cy="${pcy}" r="${pr}" fill="${st.sphereNeutral}" stroke="${p.text}" stroke-width="2.4" filter="${st.shadowSm}"/><circle cx="${pcx}" cy="${pcy}" r="3.5" fill="${p.text}"/>`
    body += `<path d="M${pcx} ${ropeY} A${pr} ${pr} 0 0 1 ${hx} ${pcy}" fill="none" stroke="${p.text}" stroke-width="2.4"/>`
    body += line(hx, pcy, hx, htop, p.text, 1.8)
    body += ms({ cx: cxb, top: ty - bh, w: bw1, h: bh, label: 'm_1' }, 14)
    body += ms({ cx: hx, top: htop, w: hw, h: bh, label: 'm_2' }, 14)
    // forces on m_1
    body += arrow(cxb + bw1 / 2, ropeY, cxb + bw1 / 2 + 38, ropeY, p.accent, 2.4, 9)
    body += T(cxb + bw1 / 2 + 22, ropeY - 8, 'T', { size: 13, weight: 700, fill: p.accent, halo: p.bg })
    if (mu > 0) {
      body += arrow(cxb - bw1 / 2, ty - 10, cxb - bw1 / 2 - 38, ty - 10, '#e8a33d', 2.4, 9)
      body += T(cxb - bw1 / 2 - 22, ty - 18, 'f', { size: 13, weight: 700, fill: '#e8a33d', halo: p.bg, italic: true })
    }
    if (moving) {
      body += arrow(cxb - 14, ty - bh - 22, cxb + 26, ty - bh - 22, GREEN, 2.4, 9)
      body += T(cxb + 6, ty - bh - 30, 'a', { size: 13, weight: 700, fill: GREEN, italic: true, halo: p.bg })
    }
    // forces on m_2
    body += arrow(hx, htop, hx, htop - 30, p.accent, 2.4, 9)
    body += T(hx + 8, htop - 12, 'T', { size: 13, weight: 700, fill: p.accent, anchor: 'start', halo: p.bg })
    body += arrow(hx, htop + bh, hx, htop + bh + 34, RED, 2.4, 9)
    body += T(hx + 8, htop + bh + 30, 'm_2 g', { size: 13, weight: 700, fill: RED, anchor: 'start', halo: p.bg })
    if (moving) {
      body += arrow(hx - hw / 2 - 16, htop + 8, hx - hw / 2 - 16, htop + bh - 6, GREEN, 2.4, 9)
      body += T(hx - hw / 2 - 23, htop + bh / 2 + 4, 'a', { size: 13, weight: 700, fill: GREEN, italic: true, anchor: 'end' })
    }
    const bottom = htop + bh + 40
    if (nums) {
      lines.push(`m_1 = ${fmt(m1)} kg, m_2 = ${fmt(m2)} kg, \u03BC = ${fmt(mu)}, g = ${fmt(g)} m/s^2`)
      if (moving) {
        lines.push(mu > 0 ? `a = (m_2 \u2212 \u03BC m_1) g / (m_1 + m_2) = ${fmt(a)} m/s^2` : `a = m_2 g / (m_1 + m_2) = ${fmt(a)} m/s^2`)
        lines.push(mu > 0 ? `T = m_1 (a + \u03BC g) = ${fmt(Tn)} N` : `T = m_1 a = ${fmt(Tn)} N`)
        if (mu > 0) lines.push(`Friction f = \u03BC m_1 g = ${fmt(fmax)} N`)
      } else {
        lines.push(`m_2 g = ${fmt(drive)} N does not beat friction \u03BC m_1 g = ${fmt(fmax)} N`)
        lines.push(`The system stays at rest: a = 0, T = m_2 g = ${fmt(Tn)} N`)
      }
    } else {
      lines.push(mu > 0 ? 'a = (m_2 \u2212 \u03BC m_1) g / (m_1 + m_2)' : 'a = m_2 g / (m_1 + m_2)')
      lines.push(mu > 0 ? 'T = m_1 (a + \u03BC g)' : 'T = m_1 m_2 g / (m_1 + m_2)')
    }
    lines.push('Light, frictionless pulley and a rope that does not stretch')
    let y = bottom + 18
    { const r = emit(lines, y, nums, false); body += r[0]; y = r[1] }
    H = y + 4
    return wrap(W, H, body)
  }

  // ---------------- mass on an incline with a hanging mass ----------------
  if (kind === 'incline') {
    const m1 = has('m1') ? Number(spec.m1) : NaN
    const m2 = has('m2') ? Number(spec.m2) : NaN
    const nums = m1 > 0 && m2 > 0
    if ((has('m1') && !(m1 > 0)) || (has('m2') && !(m2 > 0))) throw new Error('The masses must be greater than 0.')
    const ang = clamp(num(spec.angle ?? spec.theta ?? spec.incline, 30), 10, 70)
    const th = (ang * Math.PI) / 180
    const mu = has('mu') ? clamp(Number(spec.mu), 0, 5) : 0
    const sinT = Math.sin(th)
    const cosT = Math.cos(th)
    const net = nums ? m2 * g - m1 * g * sinT : 0 // positive: the block is pulled up the slope
    const fmax = nums ? mu * m1 * g * cosT : 0
    const moving = nums && Math.abs(net) > fmax + 1e-9
    const up = net > 0
    const a = moving ? (Math.abs(net) - fmax) / (m1 + m2) : 0
    const Tn = nums ? (moving ? (up ? m1 * (a + g * sinT + mu * g * cosT) : m1 * (g * sinT - mu * g * cosT - a)) : m2 * g) : 0
    const ax0 = 30
    const L = Math.min(236 / cosT, 150 / sinT)
    const ay0 = dy + 72 + L * sinT
    const bxp = ax0 + L * cosT
    const typ = ay0 - L * sinT
    const d = [cosT, -sinT]
    const nrm = [-sinT, -cosT]
    // incline
    body += `<polygon points="${ax0},${ay0} ${r1(bxp)},${ay0} ${r1(bxp)},${r1(typ)}" fill="${st.neutral}" fill-opacity="0.45" stroke="${p.text}" stroke-width="1.8" stroke-linejoin="round"/>`
    const r = 16
    const off = 22
    const tt = 28
    const cp = [bxp + nrm[0] * (off - r) + d[0] * tt, typ + nrm[1] * (off - r) + d[1] * tt]
    const t1 = [cp[0] + nrm[0] * r, cp[1] + nrm[1] * r]
    const rp = [cp[0] + r, cp[1]]
    // block on the slope
    const s = L * 0.42
    const bc = [ax0 + s * cosT + nrm[0] * off, ay0 - s * sinT + nrm[1] * off]
    const bw = nums ? sizeOf(m1, Math.max(m1, m2)) + 14 : 58
    const bh = 40
    body += `<rect x="${r1(bc[0] - bw / 2)}" y="${r1(bc[1] - bh / 2)}" width="${bw}" height="${bh}" rx="3" fill="${st.neutral}" fill-opacity="0.92" stroke="${p.text}" stroke-width="1.8" filter="${st.shadowSm}" transform="rotate(${r1(-ang)} ${r1(bc[0])} ${r1(bc[1])})"/>`
    body += `<g transform="rotate(${r1(-ang)} ${r1(bc[0])} ${r1(bc[1])})">${T(bc[0], bc[1] + 5, 'm_1', { size: 14, weight: 700, fill: p.text })}</g>`
    // angle
    const ar = 42
    body += `<path d="M${r1(ax0 + ar)} ${ay0} A${ar} ${ar} 0 0 0 ${r1(ax0 + ar * cosT)} ${r1(ay0 - ar * sinT)}" fill="none" stroke="${p.sub}" stroke-width="1.4"/>`
    body += T(ax0 + ar + 8, ay0 - 7, `\u03B8 = ${fmt(ang)}\u00B0`, { size: 12.5, weight: 600, fill: p.text, anchor: 'start', halo: p.bg })
    // rope: block (edge) to pulley, around, down to m_2
    const edge = [bc[0] + d[0] * (bw / 2), bc[1] + d[1] * (bw / 2)]
    const hw2 = nums ? sizeOf(m2, Math.max(m1, m2)) : 44
    const htop = cp[1] + 70
    body += line(bxp + nrm[0] * (off - r) + d[0] * 0 - 0, typ, cp[0], cp[1], p.text, 2) // support from the apex
    body += line(edge[0], edge[1], t1[0], t1[1], p.text, 1.8)
    body += `<circle cx="${r1(cp[0])}" cy="${r1(cp[1])}" r="${r}" fill="${st.sphereNeutral}" stroke="${p.text}" stroke-width="2.4" filter="${st.shadowSm}"/><circle cx="${r1(cp[0])}" cy="${r1(cp[1])}" r="3" fill="${p.text}"/>`
    body += `<path d="M${r1(t1[0])} ${r1(t1[1])} A${r} ${r} 0 0 1 ${r1(rp[0])} ${r1(rp[1])}" fill="none" stroke="${p.text}" stroke-width="2.4"/>`
    body += line(rp[0], rp[1], rp[0], htop, p.text, 1.8)
    body += ms({ cx: rp[0], top: htop, w: hw2, h: bh, label: 'm_2' }, 14)
    // forces on m_1 (along the slope)
    const arrAlong = (from, len, sgn, col) => arrow(from[0], from[1], from[0] + d[0] * len * sgn, from[1] + d[1] * len * sgn, col, 2.4, 9)
    const upper = [bc[0] + d[0] * (bw / 2), bc[1] + d[1] * (bw / 2)]
    const lower = [bc[0] - d[0] * (bw / 2), bc[1] - d[1] * (bw / 2)]
    body += arrAlong(upper, 36, 1, p.accent)
    body += T(upper[0] + d[0] * 46 + nrm[0] * 8, upper[1] + d[1] * 46 + nrm[1] * 8, 'T', { size: 13, weight: 700, fill: p.accent, halo: p.bg })
    if (mu > 0) {
      const dirF = !nums || up || !moving ? -1 : 1 // friction opposes the motion (or the tendency to move)
      const from = dirF < 0 ? lower : upper
      if (dirF < 0) {
        body += arrAlong(lower, 34, -1, '#e8a33d')
        body += T(lower[0] - d[0] * 44 + nrm[0] * 8, lower[1] - d[1] * 44 + nrm[1] * 8, 'f', { size: 13, weight: 700, fill: '#e8a33d', italic: true, halo: p.bg })
      } else void from
    }
    if (moving) {
      const o = [bc[0] + nrm[0] * 40, bc[1] + nrm[1] * 40]
      const sg = up ? 1 : -1
      body += arrAlong([o[0] - d[0] * 16 * sg, o[1] - d[1] * 16 * sg], 32, sg, GREEN)
      body += T(o[0] + nrm[0] * 8, o[1] + nrm[1] * 8 + 4, 'a', { size: 13, weight: 700, fill: GREEN, italic: true, halo: p.bg })
    }
    // forces on m_2
    body += arrow(rp[0], htop, rp[0], htop - 28, p.accent, 2.4, 9)
    body += T(rp[0] + 8, htop - 10, 'T', { size: 13, weight: 700, fill: p.accent, anchor: 'start', halo: p.bg })
    body += arrow(rp[0], htop + bh, rp[0], htop + bh + 32, RED, 2.4, 9)
    body += T(rp[0] + 8, htop + bh + 30, 'm_2 g', { size: 13, weight: 700, fill: RED, anchor: 'start', halo: p.bg })
    if (moving) {
      const x = rp[0] + hw2 / 2 + 16
      if (up) { body += arrow(x, htop + 8, x, htop + bh - 6, GREEN, 2.4, 9) } else { body += arrow(x, htop + bh - 6, x, htop + 8, GREEN, 2.4, 9) }
      body += T(x + 7, htop + bh / 2 + 4, 'a', { size: 13, weight: 700, fill: GREEN, italic: true, anchor: 'start' })
    }
    const bottom = Math.max(ay0, htop + bh + 38)
    if (nums) {
      lines.push(`m_1 = ${fmt(m1)} kg, m_2 = ${fmt(m2)} kg, \u03B8 = ${fmt(ang)}\u00B0, \u03BC = ${fmt(mu)}, g = ${fmt(g)} m/s^2`)
      lines.push(`m_2 g = ${fmt(m2 * g)} N, m_1 g sin\u03B8 = ${fmt(m1 * g * sinT)} N` + (mu > 0 ? `, friction limit \u03BC m_1 g cos\u03B8 = ${fmt(fmax)} N` : ''))
      if (!moving) {
        lines.push(`The pull difference ${fmt(Math.abs(net))} N does not beat friction, so the system stays at rest`)
        lines.push(`a = 0, T = m_2 g = ${fmt(Tn)} N`)
      } else if (up) {
        lines.push(`m_2 pulls m_1 up the slope: a = (m_2 g \u2212 m_1 g sin\u03B8${mu > 0 ? ' \u2212 \u03BC m_1 g cos\u03B8' : ''}) / (m_1 + m_2) = ${fmt(a)} m/s^2`)
        lines.push(`T = m_1 (a + g sin\u03B8${mu > 0 ? ' + \u03BC g cos\u03B8' : ''}) = ${fmt(Tn)} N`)
      } else {
        lines.push(`m_1 slides down the slope and lifts m_2: a = (m_1 g sin\u03B8 \u2212 m_2 g${mu > 0 ? ' \u2212 \u03BC m_1 g cos\u03B8' : ''}) / (m_1 + m_2) = ${fmt(a)} m/s^2`)
        lines.push(`T = m_2 (g + a) = ${fmt(m2 * (g + a))} N`)
      }
    } else {
      lines.push('Up the slope: a = (m_2 g \u2212 m_1 g sin\u03B8 \u2212 \u03BC m_1 g cos\u03B8) / (m_1 + m_2)')
      lines.push('T = m_1 (a + g sin\u03B8 + \u03BC g cos\u03B8)')
    }
    lines.push('Light, frictionless pulley and a rope that does not stretch')
    let y = bottom + 20
    { const r = emit(lines, y, nums, false); body += r[0]; y = r[1] }
    H = y + 4
    return wrap(W, H, body)
  }

  // ---------------- block and tackle ----------------
  const n = clamp(Math.round(num(spec.n ?? spec.strands ?? spec.ropes ?? spec.supports, 3)), 2, 6)
  const unit = spec.unit ? String(spec.unit) : 'N'
  const load = has('load') ? Number(spec.load) : has('W') ? Number(spec.W) : NaN
  let effort = has('effort') ? Number(spec.effort) : has('E') ? Number(spec.E) : NaN
  let eff = has('efficiency') ? Number(spec.efficiency) : has('eta') ? Number(spec.eta) : NaN
  if (Number.isFinite(eff) && eff > 1) eff /= 100
  if (Number.isFinite(eff) && !(eff > 0 && eff <= 1)) throw new Error('The efficiency must be between 0 and 100 percent.')
  if (Number.isFinite(load) && !(load > 0)) throw new Error('The load must be greater than 0.')
  if (!Number.isFinite(effort) && Number.isFinite(load)) effort = load / (n * (Number.isFinite(eff) ? eff : 1))
  const MA = Number.isFinite(load) && Number.isFinite(effort) ? load / effort : n * (Number.isFinite(eff) ? eff : 1)
  const VR = n
  const etaOut = MA / VR
  const sp = Math.min(36, 210 / n)
  const x0 = 96
  const yTop = dy + 70
  const yBot = yTop + 120
  const rr = sp / 2
  // strands 0..n : strand 0 is the free end where the effort is applied
  const sx = (i) => x0 + i * sp
  // blocks
  const topPairs = []
  const botPairs = []
  for (let i = 0; i < n; i++) (i % 2 === 0 ? topPairs : botPairs).push([i, i + 1])
  const topSt = new Set()
  topPairs.forEach(([a, b]) => { topSt.add(a); topSt.add(b) })
  const botSt = new Set()
  botPairs.forEach(([a, b]) => { botSt.add(a); botSt.add(b) })
  const anchorTop = !topSt.has(n) // last strand hangs from the fixed block
  const anchorBot = !botSt.has(n) // last strand ends on the movable block
  const fixedXs = [...topSt, ...(anchorTop ? [n] : [])]
  const movXs = [...botSt, ...(anchorBot ? [n] : [])].filter((i) => i !== 0)
  const fL = sx(Math.min(...fixedXs)) - 12
  const fR = sx(Math.max(...fixedXs)) + 12
  body += line(fL - 14, yTop - rr - 26, fR + 14, yTop - rr - 26, p.text, 2.4)
  for (let x = fL - 14; x < fR + 14; x += 9) body += line(x, yTop - rr - 26, x + 7, yTop - rr - 34, p.sub, 1)
  body += line((fL + fR) / 2, yTop - rr - 26, (fL + fR) / 2, yTop - rr - 10, p.text, 2)
  body += `<rect x="${r1(fL)}" y="${r1(yTop - rr - 10)}" width="${r1(fR - fL)}" height="${r1(rr + 18)}" rx="4" fill="${st.neutral}" fill-opacity="0.7" stroke="${p.text}" stroke-width="1.8"/>`
  const mL = sx(Math.min(...movXs)) - 12
  const mR = sx(Math.max(...movXs)) + 12
  body += `<rect x="${r1(mL)}" y="${r1(yBot - 8)}" width="${r1(mR - mL)}" height="${r1(rr + 16)}" rx="4" fill="${st.neutral}" fill-opacity="0.7" stroke="${p.text}" stroke-width="1.8"/>`
  // sheaves
  topPairs.forEach(([a, b]) => { body += `<circle cx="${r1((sx(a) + sx(b)) / 2)}" cy="${yTop}" r="${r1(rr - 3)}" fill="${p.bg}" stroke="${p.text}" stroke-width="1.6"/><circle cx="${r1((sx(a) + sx(b)) / 2)}" cy="${yTop}" r="2" fill="${p.text}"/>` })
  botPairs.forEach(([a, b]) => { body += `<circle cx="${r1((sx(a) + sx(b)) / 2)}" cy="${yBot}" r="${r1(rr - 3)}" fill="${p.bg}" stroke="${p.text}" stroke-width="1.6"/><circle cx="${r1((sx(a) + sx(b)) / 2)}" cy="${yBot}" r="2" fill="${p.text}"/>` })
  // rope
  const rope = (d) => `<path d="${d}" fill="none" stroke="${p.accent}" stroke-width="2.4" stroke-linecap="round"/>`
  for (let i = 0; i <= n; i++) {
    const y1 = i === 0 ? yTop : topSt.has(i) || (i === n && anchorTop) ? yTop : yTop
    const y2 = i === 0 ? yBot + 64 : yBot
    body += rope(`M${r1(sx(i))} ${r1(y1)}L${r1(sx(i))} ${r1(y2)}`)
  }
  topPairs.forEach(([a, b]) => { body += rope(`M${r1(sx(a))} ${r1(yTop)}A${r1(rr)} ${r1(rr)} 0 0 1 ${r1(sx(b))} ${r1(yTop)}`) })
  botPairs.forEach(([a, b]) => { body += rope(`M${r1(sx(a))} ${r1(yBot)}A${r1(rr)} ${r1(rr)} 0 0 0 ${r1(sx(b))} ${r1(yBot)}`) })
  // anchors
  if (anchorTop) body += `<circle cx="${r1(sx(n))}" cy="${r1(yTop)}" r="3.4" fill="${p.text}"/>`
  if (anchorBot) body += `<circle cx="${r1(sx(n))}" cy="${r1(yBot)}" r="3.4" fill="${p.text}"/>`
  // effort at the free end
  body += arrow(sx(0), yBot + 20, sx(0), yBot + 70, p.accent, 2.6, 10)
  body += T(sx(0) - 9, yBot + 54, Number.isFinite(effort) ? `E = ${fmt(effort)} ${unit}` : 'E (effort)', { size: 12.5, weight: 700, fill: p.accent, anchor: 'end', halo: p.bg })
  // load hanging from the movable block
  const lx = (mL + mR) / 2
  const ly = yBot + rr + 36
  body += line(lx, yBot + rr + 8, lx, ly, p.text, 1.8)
  body += `<rect x="${r1(lx - 30)}" y="${r1(ly)}" width="60" height="38" rx="3" fill="${st.neutral}" fill-opacity="0.92" stroke="${p.text}" stroke-width="1.8" filter="${st.shadowSm}"/>`
  body += T(lx, ly + 24, Number.isFinite(load) ? `W = ${fmt(load)}` : 'Load W', { size: 12.5, weight: 700, fill: p.text })
  body += arrow(lx + 44, ly + 6, lx + 44, ly + 46, RED, 2.4, 9)
  const bottom = Math.max(ly + 38, yBot + 70)
  body += T(mR + 12, (yTop + yBot) / 2, `${n} strands`, { size: 12, weight: 600, fill: p.sub, anchor: 'start' })
  body += T(mR + 12, (yTop + yBot) / 2 + 15, 'support the load', { size: 12, fill: p.sub, anchor: 'start' })
  lines.push(`Strands supporting the load: n = ${n}, so VR = n = ${n}`)
  if (Number.isFinite(load) && Number.isFinite(effort)) {
    lines.push(`MA = W / E = ${fmt(load)} / ${fmt(effort)} = ${fmt(MA)}`)
    lines.push(`Efficiency \u03B7 = MA / VR = ${fmt(MA)} / ${n} = ${fmt(100 * etaOut)} %`)
    if (!has('effort') && !has('E')) lines.push(`E = W / (n \u03B7) = ${fmt(load)} / (${n} \u00D7 ${fmt(Number.isFinite(eff) ? eff : 1)}) = ${fmt(effort)} ${unit}`)
  } else {
    lines.push('MA = W / E,   VR = n,   \u03B7 = MA / VR')
    lines.push(`Ideal tackle: E = W / ${n}`)
  }
  lines.push('Schematic diagram, not to scale')
  let y = bottom + 22
  { const r = emit(lines, y, true, true); body += r[0]; y = r[1] }
  H = y + 4
  return wrap(W, H, body)
}

// ---------------------------------------------------------------------------
// Structure: anything laid out on real coordinates (trusses, frames, force systems,
// geometry). y points up and the drawing is scaled to fit. With "solve": true it
// works out a statically determinate pin-jointed truss itself, so the forces shown
// are calculated here and never copied from the AI.
// ---------------------------------------------------------------------------
export function solveTruss(spec) {
  const names = Object.keys(spec.points || {})
  const at = (n) => (spec.points[n] || []).map(Number)
  const members = spec.members || []
  const reactions = []
  ;(spec.supports || []).forEach(([n, kind]) => {
    if (kind === 'pin') reactions.push([n, 0], [n, 1])
    else reactions.push([n, kind === 'roller_x' ? 0 : 1])
  })
  const size = names.length * 2
  if (!size || members.length + reactions.length !== size) return null
  const A = Array.from({ length: size }, () => new Array(size + 1).fill(0))
  const row = (n, axis) => names.indexOf(n) * 2 + axis
  for (let c = 0; c < members.length; c++) {
    const [a, b] = members[c]
    if (!names.includes(a) || !names.includes(b)) return null
    const d = [at(b)[0] - at(a)[0], at(b)[1] - at(a)[1]]
    const L = Math.hypot(d[0], d[1])
    if (!(L > 0)) return null
    for (let k = 0; k < 2; k++) { A[row(a, k)][c] += d[k] / L; A[row(b, k)][c] -= d[k] / L }
  }
  for (let i = 0; i < reactions.length; i++) {
    const [n, axis] = reactions[i]
    if (!names.includes(n)) return null
    A[row(n, axis)][members.length + i] = 1
  }
  for (const [n, fx, fy] of spec.loads || []) {
    if (!names.includes(n) || !Number.isFinite(Number(fx)) || !Number.isFinite(Number(fy))) return null
    A[row(n, 0)][size] -= Number(fx)
    A[row(n, 1)][size] -= Number(fy)
  }
  for (let c = 0; c < size; c++) {
    let best = c
    for (let r = c + 1; r < size; r++) if (Math.abs(A[r][c]) > Math.abs(A[best][c])) best = r
    if (Math.abs(A[best][c]) < 1e-9) return null // a mechanism: no single answer
    ;[A[c], A[best]] = [A[best], A[c]]
    for (let r = 0; r < size; r++) {
      if (r === c) continue
      const f = A[r][c] / A[c][c]
      for (let k = c; k <= size; k++) A[r][k] -= f * A[c][k]
    }
  }
  const x = A.map((r, i) => r[size] / r[i])
  return {
    members: members.map(([a, b], i) => ({ name: a + b, force: x[i] })),
    reactions: reactions.map(([n, axis], i) => ({ joint: n, axis, value: x[members.length + i] })),
  }
}

function structure(spec, p) {
  const names = Object.keys(spec.points || {}).filter((n) => (spec.points[n] || []).slice(0, 2).every((v) => Number.isFinite(Number(v))))
  if (names.length < 2) throw new Error('A structure needs at least two points.')
  // `extent` keeps a cut-off section at the same size and place as the whole truss.
  const all = [...names.map((n) => spec.points[n]), ...(spec.extent || [])]
  const xs = all.map((q) => Number(q[0]))
  const ys = all.map((q) => Number(q[1]))
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
  const s = Math.min(260 / (x1 - x0 || 1), 220 / (y1 - y0 || 1))
  const W = 380
  const top = 84
  const H = Math.round((y1 - y0) * s) + top + 96
  const P = (n) => [(W - (x1 - x0) * s) / 2 + (Number(spec.points[n][0]) - x0) * s, top + (y1 - Number(spec.points[n][1])) * s]
  const solved = spec.solve ? solveTruss(spec) : null
  if (spec.solve && !solved) throw new Error('This truss cannot be solved as given.')
  const unit = String(spec.unit || 'kN')
  const st = diagramStyle(p)
  let body = st.defs + (spec.title ? T(W / 2, 18, String(spec.title), { size: 14, weight: 700, fill: p.text }) : '')
  let labels = ''
  // Member labels used to sit at every midpoint, so crossing members put theirs in
  // exactly the same place. Now each label tries a few spots along its member and
  // keeps the first clear one (away from joints and labels already placed).
  const placed = []
  const boxFor = (text, x, y) => {
    const w = String(text).replace(/<[^>]*>/g, '').length * 6.8 + 8
    return { x1: x - w / 2, y1: y - 11, x2: x + w / 2, y2: y + 3 }
  }
  const hitsPlaced = (b) => placed.some((p) => !(b.x2 + 2 < p.x1 || p.x2 + 2 < b.x1 || b.y2 + 2 < p.y1 || p.y2 + 2 < b.y1))
  names.forEach((n) => { const [x, y] = P(n); placed.push(boxFor(n, x - 11, y - 6)) })
  const segments = (spec.members || []).filter(([a, b]) => names.includes(a) && names.includes(b)).map(([a, b]) => [P(a), P(b)])
  // How many member lines pass through a label box.
  const crossings = (b) => segments.filter(([A, B]) => {
    for (let k = 0; k <= 60; k++) {
      const x = A[0] + (B[0] - A[0]) * k / 60
      const y = A[1] + (B[1] - A[1]) * k / 60
      if (x > b.x1 && x < b.x2 && y > b.y1 && y < b.y2) return true
    }
    return false
  }).length
  const labelAt = (text, A, B) => {
    const dx = B[0] - A[0]
    const dy = B[1] - A[1]
    const len = Math.hypot(dx, dy) || 1
    const nx = -dy / len
    const ny = dx / len
    let best = null
    for (const f of [0.5, 0.42, 0.58, 0.34, 0.66, 0.26, 0.74, 0.18, 0.82]) {
      // Beside its own line first, so the line stays readable.
      for (const off of [-13, 13, -19, 19, -27, 27]) {
        const x = clamp(A[0] + dx * f + nx * off, 26, W - 26)
        const y = clamp(A[1] + dy * f + ny * off + 4, 16, H - 12)
        const b = boxFor(text, x, y)
        const score = (hitsPlaced(b) ? 1000 : 0) + crossings(b) * 200 + Math.abs(f - 0.5) * 40 + Math.abs(off)
        if (!best || score < best.score) best = { x, y, b, score }
      }
    }
    placed.push(best.b)
    return [best.x, best.y]
  }
  ;(spec.members || []).slice(0, 80).forEach(([a, b, label], i) => {
    if (!names.includes(a) || !names.includes(b)) return
    const [A, B] = [P(a), P(b)]
    const f = solved ? solved.members[i].force : null
    const comp = f !== null && f < -1e-6
    body += line(A[0], A[1], B[0], B[1], p.sub, 5.2, comp ? '7 4' : undefined)
    body += line(A[0], A[1], B[0], B[1], f === null ? p.text : comp ? p.accent : p.text, 2.8, comp ? '7 4' : undefined)
    const text = f === null ? label : Math.abs(f) < 1e-6 ? '0' : `${fmt(Math.abs(f))} ${comp ? 'C' : 'T'}`
    if (text) {
      const [lx, ly] = labelAt(String(text), A, B)
      labels += T(lx, ly, String(text), { size: 11, weight: 600, fill: p.text, halo: p.bg })
    }
  })
  ;(spec.supports || []).forEach(([n, kind]) => {
    if (!names.includes(n)) return
    const [x, y] = P(n)
    body += `<path d="M${r1(x)} ${r1(y)}l-9 15h18Z" fill="${st.accentSoft}" stroke="${p.sub}" stroke-width="1.6"/>`
    if (kind !== 'pin') body += line(x - 10, y + 20, x + 10, y + 20, p.sub, 1.6)
  })
  const force = (n, fx, fy, label, color) => {
    const L = Math.hypot(fx, fy)
    if (!names.includes(n) || !(L > 0)) return
    const [x, y] = P(n)
    const [ux, uy] = [fx / L, -fy / L]
    // Downward and sideways forces are drawn pulling away from the joint or pushing into it, whichever stays clear.
    const out = uy > 0.5 ? y > top + (y1 - y0) * s - 1 : uy < -0.5 ? false : ux > 0
    const [sx, sy] = out ? [x + ux * 7, y + uy * 7] : [x - ux * 45, y - uy * 45]
    body += arrow(sx, sy, sx + ux * 38, sy + uy * 38, color)
    if (label) labels += T(out ? sx + ux * 38 + 24 : sx + 24, out ? sy + uy * 38 : sy + 8, String(label), { size: 11, weight: 600, fill: color, halo: p.bg })
  }
  ;(spec.loads || []).slice(0, 24).forEach(([n, fx, fy, label]) => force(n, Number(fx), Number(fy), label || `${fmt(Math.hypot(fx, fy))} ${unit}`, p.accent))
  // Cut members: a dashed stub from the joint, pulling away from it (assumed tension).
  const tips = []
  ;(spec.cuts || []).slice(0, 6).forEach(([n, tx, ty, label]) => {
    if (!names.includes(n)) return
    const [x, y] = P(n)
    const ex = (W - (x1 - x0) * s) / 2 + (Number(tx) - x0) * s
    const ey = top + (y1 - Number(ty)) * s
    // Crossing members can end their stubs on the same spot, so shorten one of them.
    const tip = (f) => [x + (ex - x) * f, y + (ey - y) * f]
    const clear = [0.45, 0.3, 0.22].find((f) => tips.every((t) => Math.hypot(t[0] - tip(f)[0], t[1] - tip(f)[1]) > 34)) || 0.45
    const [mx, my] = tip(clear)
    tips.push([mx, my])
    body += line(x, y, mx, my, p.text, 2.2, '5 4') + arrow(x + (mx - x) * 0.7, y + (my - y) * 0.7, mx, my, p.text)
    const width = boxFor(label, 0, 0).x2 * 2
    const base = my + (my > y ? 14 : -6)
    // Two stubs can end close together: try the other side of the tip, then a step up or down.
    const sides = mx >= x ? [true, false] : [false, true]
    const spots = [0, -15, 15, -30].flatMap((d) => sides.map((right) => {
      const lx = clamp(mx + (right ? 6 : -6), 30, W - 30)
      return { right, lx, ly: base + d, box: { x1: right ? lx : lx - width, x2: right ? lx + width : lx, y1: base + d - 11, y2: base + d + 3 } }
    }))
    const spot = spots.find((q) => !hitsPlaced(q.box)) || spots[0]
    placed.push(spot.box)
    labels += T(spot.lx, spot.ly, String(label), { size: 11, weight: 700, anchor: spot.right ? 'start' : 'end', fill: p.text, halo: p.bg })
  })
  names.forEach((n) => {
    const [x, y] = P(n)
    body += `<circle cx="${r1(x)}" cy="${r1(y)}" r="4.6" fill="${st.sphereNeutral}" stroke="${p.text}" stroke-width="1.2"/>`
    labels += T(x - 11, y - 6, n.slice(0, 6), { size: 13, weight: 700, fill: p.text, halo: p.bg })
  })
  let foot = H - 40
  if (solved) {
    const list = solved.reactions.map((r) => `${r.joint}${r.axis ? 'y' : 'x'} = ${fmt(Math.abs(r.value) < 1e-6 ? 0 : r.value)}`).join(',  ')
    labels += T(W / 2, foot, `Reactions (${unit}): ${list}`, { size: 11, fill: p.text })
    labels += T(W / 2, foot + 16, 'T = tension, C = compression (dashed)', { size: 11, fill: p.sub })
  }
  labels += T(W / 2, H - 6, `Width ${fmt(x1 - x0)} ${spec.lengthUnit || 'm'}, height ${fmt(y1 - y0)} ${spec.lengthUnit || 'm'}`, { size: 11, fill: p.sub })
  return wrap(W, H, body + labels)
}

export function inferType(o) {
  return inferDiagramType(o)
}

function renderDiagramInner(spec, p, context = {}) {
  if (!spec || typeof spec !== 'object') throw new Error('Empty diagram.')
  switch (inferType(spec)) {
    case 'miller_plane':
    case 'miller':
      return miller(spec, p)
    case 'fbd':
    case 'free_body':
      return fbd(spec, p)
    case 'beam':
      return beam(spec, p)
    case 'circuit':
      return circuit(spec, p)
    case 'lens':
      return lens(spec, p)
    case 'wave':
    case 'waves':
      return wave(spec, p)
    case 'projectile':
      return projectile(spec, p)
    case 'mirror':
      return mirror(spec, p)
    case 'sketch':
      return sketch(spec, p)
    case 'flow':
      return flow(spec, p)
    case 'network':
    case 'concept_map':
    case 'block_diagram':
      return networkDiagram(spec, p)
    case 'country_map':
    case 'map':
      return countryMap(spec, p, context.countryOutlines, context)
    case 'sfd':
      return sfd(spec, p)
    case 'stress_strain':
    case 'stressstrain':
    case 'stress-strain':
      return stressStrain(spec, p)
    case 'mohr':
    case 'mohr_circle':
      return mohr(spec, p)
    case 'pv':
    case 'pv_cycle':
      return pvCycle(spec, p)
    case 'sn':
    case 's_n':
    case 'fatigue':
      return snCurve(spec, p)
    case 'pulley':
      return pulley(spec, p)
    case 'structure':
      return structure(spec, p)
    case 'incline':
    case 'inclined_plane':
      return incline(spec, p)
    case 'timeline':
      return timeline(spec, p)
    case 'cycle':
      // "cycle" historically meant the P-V engine cycle; a spec with steps
      // is the process-cycle primitive, anything else keeps the old meaning.
      return Array.isArray(spec.steps) || Array.isArray(spec.stages) ? cycleDiagram(spec, p) : pvCycle(spec, p)
    case 'hierarchy':
      return hierarchy(spec, p)
    case 'geometry':
      return geometry(spec, p)
    case 'venn':
      return venn(spec, p)
    case 'punnett':
      return punnett(spec, p)
    case 'histogram':
      return histogram(spec, p)
    case 'population_pyramid':
      return populationPyramid(spec, p)
    case 'supply_demand':
      return supplyDemand(spec, p)
    case 'ppc':
      return ppc(spec, p)
    case 'plant_cell':
      return plantCell(spec, p)
    case 'animal_cell':
      return animalCell(spec, p)
    case 'leaf_section':
      return leafSection(spec, p)
    case 'titration':
      return titration(spec, p)
    case 'distillation':
      return distillation(spec, p)
    case 'electrolysis':
      return electrolysis(spec, p)
    case 'prism':
      return prism(spec, p)
    case 'bohr':
      return bohr(spec, p)
    case 'molecule':
      return molecule(spec, p)
    case 'pendulum':
      return pendulum(spec, p)
    case 'lever':
      return lever(spec, p)
    case 'buoyancy':
      return buoyancy(spec, p)
    case 'logic_gate':
      return logicGate(spec, p)
    case 'cross_section':
      return crossSection(spec, p)
    default:
      throw new Error(`Unknown diagram type "${spec.type}".`)
  }
}


// ---------------------------------------------------------------------------
// Caption under every diagram (Martins' request): one short note explaining
// what the drawing shows. The model may supply "caption" in the spec; when
// it does not, a deterministic caption is built from the spec itself, so no
// diagram is ever left unexplained. It is drawn inside the SVG so it also
// appears in downloaded images.
// ---------------------------------------------------------------------------
// Simplified-anatomy / apparatus templates always carry a schematic note,
// even when the model wrote its own caption.
const SCHEMATIC_TYPES = new Set(['plant_cell', 'animal_cell', 'leaf_section', 'titration', 'distillation', 'electrolysis'])

export function captionFor(spec) {
  const given = String(spec?.caption || spec?.note || '').trim()
  const type0 = inferType(spec || {})
  // Computed-value diagrams keep the deterministic caption below even when
  // the model wrote one: a model caption quoted deviation 37.2° against the
  // footer's exact 37.4°, and "shifts left (downward)" for a supply decrease.
  const deterministic = type0 === 'prism' || type0 === 'bohr'
    || (type0 === 'supply_demand' && !!parseShift(spec))
  if (given && !deterministic) {
    const type = type0
    if (SCHEMATIC_TYPES.has(type) && !/schematic|not to scale|simplified/i.test(given)) {
      return `${given.slice(0, 180)} (Schematic, simplified and not to scale.)`
    }
    // Choropleth maps always explain the shading + no-data regions, even
    // when the model wrote its own caption.
    if ((type === 'country_map' || type === 'map') && choroplethValues(spec).values.size && !/darker|no data|shading/i.test(given)) {
      return `${given.slice(0, 150)} Darker shading means a higher value; grey regions have no data.`
    }
    // A historical overlay is always called schematic, even when the
    // model wrote its own caption: routes/regions are approximate.
    if ((type === 'country_map' || type === 'map') && hasHistoricalOverlay(spec) && !/schematic|approximate/i.test(given)) {
      return `${given.slice(0, 140)} The historical overlay is schematic: routes, regions and arrows are approximate, drawn over modern Natural Earth boundaries.`
    }
    if (type === 'cross_section' && !/exaggerat|not to scale|schematic/i.test(given)) {
      if (isRiverValleySpec(spec)) return `${given.slice(0, 140)} Schematic valley profile, not to scale; no elevations are given, so none are invented.`
      const ve = exaggerationFor(spec)
      const note = ve && ve >= 1.5 ? `Vertical scale exaggerated about ${fmt(ve, 2)}× so the relief can be seen.` : 'Layers are schematic and not to scale.'
      return `${given.slice(0, 150)} ${note}`
    }
    return given.slice(0, 220)
  }
  const type = inferType(spec || {})
  const title = String(spec?.title || '').trim()
  const list = (v) => (Array.isArray(v) ? v : [])
  switch (type) {
    case 'supply_demand': {
      const shift = parseShift(spec)
      if (shift?.curve === 'supply' && shift.direction === 'left') return "Supply shifts left (upward) from S to S′ (for example when production costs rise), so equilibrium moves from E to E′: price rises and quantity falls."
      if (shift?.curve === 'supply') return "Supply shifts right (downward) from S to S′, so equilibrium moves from E to E′: price falls and quantity rises."
      if (shift?.curve === 'demand' && shift.direction === 'right') return "Demand shifts right from D to D′, so equilibrium moves from E to E′: both price and quantity rise."
      if (shift?.curve === 'demand') return "Demand shifts left from D to D′, so equilibrium moves from E to E′: both price and quantity fall."
      return 'Demand (D) slopes down and supply (S) slopes up; they cross at equilibrium E, where quantity demanded equals quantity supplied.'
    }
    case 'geometry': {
      const names = Object.keys(spec.points || {})
      const sides = list(spec.segments).map((seg) => seg?.[2]).filter(Boolean)
      const angles = list(spec.angles).map((a) => a?.label).filter(Boolean)
      const bits = [sides.length ? `labelled sides ${sides.join(', ')}` : '', angles.length ? `angle ${angles.join(', ')} at its vertex` : ''].filter(Boolean)
      return `Figure ${names.join('')} drawn to scale with every vertex labelled${bits.length ? `, showing ${bits.join(' and ')}` : ''}.`
    }
    case 'punnett': {
      const parents = list(spec.parents).length === 2 ? spec.parents : [spec.parent1, spec.parent2].filter(Boolean)
      return `Punnett square for ${parents.join(' × ') || 'the cross'}: each cell combines one gamete from each parent, and the genotype ratio is counted below the grid.`
    }
    case 'venn': {
      const labels = list(spec.sets).map((set) => set?.label).filter(Boolean)
      const neither = spec.neither ?? spec.outside
      return `Venn diagram inside the universal set ξ${labels.length ? ` for ${labels.join(' and ')}` : ''}: the overlap holds what is in both sets${neither != null ? `, and ${neither} are in neither` : ', and anything outside the circles is in neither'}.`
    }
    case 'cycle': {
      const steps = list(spec.steps || spec.stages).map((step) => (typeof step === 'string' ? step : step?.label)).filter(Boolean)
      return `The stages follow the arrows in order${steps.length ? `: ${steps.join(', ')}, then back to ${steps[0]}` : ''}.`
    }
    case 'hierarchy': {
      const chain = []
      let node = spec.root || spec.tree
      while (node && chain.length < 10) { chain.push(node.label || node.text || node.name); node = list(node.children)[0] }
      const labels = chain.filter(Boolean)
      return labels.length > 1
        ? `Each level sits under the one above it, from ${labels[0]} down to ${labels[labels.length - 1]}.`
        : 'Each box sits under the broader group above it.'
    }
    case 'timeline': {
      const events = list(spec.events)
      const first = events[0]?.date || events[0]?.[0]
      const last = events[events.length - 1]?.date || events[events.length - 1]?.[0]
      return `Events in date order along the line${first && last ? `, from ${first} to ${last}` : ''}.`
    }
    case 'histogram':
      return `Each touching bar shows the frequency of its class${spec.xlabel ? ` (${spec.xlabel})` : ''}; taller bars mean more values in that class.`
    case 'population_pyramid':
      return 'Males are on the left and females on the right, with the youngest age group at the bottom; longer bars mean more people.'
    case 'ppc':
      return `The curve is the production possibility frontier${spec.xlabel && spec.ylabel ? ` for ${spec.xlabel} and ${spec.ylabel}` : ''}; points inside it are attainable and points outside it are not.`
    case 'miller_plane':
    case 'miller':
      return `The shaded plane is the (${spec.h} ${spec.k} ${spec.l}) Miller plane cutting the unit cell.`
    case 'incline':
    case 'inclined_plane':
      return `A block on a ${spec.angle}° incline${spec.mu != null ? ` with friction coefficient μ = ${spec.mu}` : ''}; the slope angle is marked at the base.`
    case 'fbd':
    case 'free_body':
      return 'Free-body diagram: every arrow is a force on the object, drawn in its true direction with length showing relative size.'
    case 'beam':
      return 'The beam with its supports and loads; positions are measured from the left end.'
    case 'sfd':
      return 'Loaded beam on top, then the shear force diagram and bending moment diagram worked out from the reactions.'
    case 'circuit':
      return 'Circuit diagram: follow the loop from the source through each component in order.'
    case 'lens':
      return 'Ray diagram for the lens: the rays through the centre and focal points locate the image.'
    case 'mirror':
      return 'Ray diagram for the mirror: the reflected rays locate the image.'
    case 'wave':
    case 'waves':
      return 'The labelled wave: crests and troughs are the peaks, amplitude is the height from the centre line and wavelength is one full cycle.'
    case 'projectile':
      return `Projectile path launched at ${spec.angle}°${spec.v0 != null ? ` with speed ${spec.v0}` : ''}, showing maximum height, range and time of flight.`
    case 'stress_strain':
    case 'stressstrain':
      return 'Stress–strain curve with the elastic limit, yield point, ultimate strength and fracture point marked in order.'
    case 'mohr':
    case 'mohr_circle':
      return "Mohr's circle: where it crosses the horizontal axis gives the principal stresses, and its radius is the maximum shear stress."
    case 'pv':
    case 'pv_cycle':
    case 'cycle':
      return 'Pressure–volume diagram of the cycle; the enclosed area is the net work done per cycle.'
    case 'sn':
    case 's_n':
      return 'S–N curve: the stress a material can withstand falls as the number of cycles grows.'
    case 'pulley':
      return 'Pulley system with the masses, tension and acceleration worked out from the given values.'
    case 'structure':
      return 'Structure layout drawn from the joint coordinates, with supports and loads marked.'
    case 'flow':
      return 'Flowchart: follow the arrows from the start box; decision diamonds split into Yes and No paths.'
    case 'network':
    case 'concept_map':
      return 'Each box is a part of the system and each line shows how the parts connect.'
    case 'cross_section': {
      if (isRiverValleySpec(spec)) {
        const named = valleyFeaturesNamed([spec.title, ...(Array.isArray(spec.features) ? spec.features.map((f) => f?.label || f?.name || f) : [])].join(' '))
        const list = named.length ? named.map((n) => n.toLowerCase()).join(', ') : 'terraces, floodplain, levees and the river channel'
        return `Schematic cross-section of a river valley showing ${list} in their correct relative positions. It is not to scale and no elevations are given, so no heights are invented.`
      }
      const pts = profilePoints(spec)
      const layers = profileLayers(spec)
      const ve = exaggerationFor(spec)
      const layerText = layers.length ? `, with ${layers.map((l) => l.label.toLowerCase()).join(', ')} labelled underneath (layer thicknesses are schematic)` : ''
      if (pts.length >= 2) {
        return `Cross-section profile: elevation plotted against distance from the given points${layerText}.${ve && ve >= 1.5 ? ` The vertical scale is exaggerated about ${fmt(ve, 2)}× so the relief can be seen.` : ''}`
      }
      return `Schematic cross-section${layerText || ' of the labelled layers'}; layer thicknesses are not to scale.`
    }
    case 'country_map':
    case 'map': {
      if (hasHistoricalOverlay(spec)) {
        return 'Schematic historical map: the routes, regions and arrows are approximate and drawn over modern Natural Earth (public domain) boundaries, so they show the pattern, not exact historical borders.'
      }
      const choro = choroplethValues(spec)
      if (choro.values.size) {
        return `Choropleth map${choro.label ? ` of ${choro.label.toLowerCase()}` : ''}: darker shading means a higher value${choro.unit ? ` (${choro.unit})` : ''}, and grey regions have no data — values are exactly as given, from Natural Earth (public domain) boundaries.`
      }
      const hl = highlightedStates(spec)
      if (hl.length) return `Map of Nigeria with ${hl.join(', ')} highlighted; state boundaries are from Natural Earth (public domain).`
      if (needsAdmin1(spec)) return 'Map showing state boundaries from Natural Earth (public domain); small states are labelled with their abbreviations.'
      return `Schematic map${title ? ` of ${title.replace(/ — schematic map$/, '')}` : ''} from Natural Earth (public domain) boundaries; marked places are approximate.`
    }
    case 'plant_cell':
      return 'Schematic plant cell (simplified, not to scale): the rigid cell wall and chloroplasts for photosynthesis and the large central vacuole are what distinguish it from an animal cell.'
    case 'animal_cell':
      return 'Schematic animal cell (simplified, not to scale): only a flexible cell membrane, with no cell wall or chloroplasts, and mitochondria releasing energy.'
    case 'leaf_section':
      return 'Schematic leaf cross-section (simplified, not to scale): palisade cells packed with chloroplasts catch the light, and gases enter through the stoma in the lower epidermis.'
    case 'titration':
      return 'Schematic titration apparatus (not to scale): liquid is added drop by drop from the burette into the conical flask until the indicator just changes colour.'
    case 'distillation':
      return 'Schematic simple distillation (not to scale): vapour condenses in the condenser (water in at the bottom, out at the top) and collects in the receiving flask.'
    case 'electrolysis':
      return 'Schematic electrolysis apparatus (not to scale): positive ions go to the cathode (-) and negative ions to the anode (+), where they are discharged.'
    case 'prism': {
      if (String(spec.kind || '').toLowerCase() === 'tir' || spec.tir === true) {
        return 'Total internal reflection in a right-angle prism: the ray meets the hypotenuse at 45°, beyond the critical angle, so it reflects inside instead of refracting out.'
      }
      const c = computePrism(spec)
      return c.tir
        ? `The ray refracts into the prism (r = ${fmtAngle(c.r)}°) then meets the second face beyond the critical angle (${fmtAngle(c.critical)}°), so it undergoes total internal reflection.`
        : `The ray bends towards the normal entering the prism (r = ${fmtAngle(c.r)}°) and away from it leaving (e = ${fmtAngle(c.e)}°), deviating by ${fmtAngle(c.deviation)}° towards the base.`
    }
    case 'bohr': {
      const el = resolveElement(spec)
      const shells = Array.isArray(spec.shells) ? spec.shells : bohrShellsFor(Number(spec.electrons) || el?.[0])
      return `Bohr model${el ? ` of ${el[2].toLowerCase()}` : ''}: electrons fill the shells in order${shells ? ` (${shells.join(', ')})` : ''}, and the outer shell decides the chemistry.`
    }
    case 'molecule':
      return `Ball-and-stick model${spec.formula ? ` of ${spec.formula}` : ''}: each line is a covalent bond (a shared pair of electrons) joining the labelled atoms.`
    case 'pendulum':
      return `Simple pendulum${spec.length != null ? ` of length ${spec.length} ${spec.unit || 'm'}` : ''} displaced ${spec.angle ?? 30}° from equilibrium; its period depends only on the length.`
    case 'lever':
      return 'Lever about the fulcrum: it balances when the clockwise moment (effort × distance) equals the anticlockwise moment (load × distance).'
    case 'buoyancy':
      return 'The upthrust equals the weight of fluid displaced; a floating block settles where upthrust balances its weight.'
    case 'logic_gate':
      return `${String(spec.gate || spec.kind || 'Logic').toUpperCase()} gate with its truth table: the output column is worked out from the inputs in every row.`
    case 'sketch':
      return title ? `Labelled diagram of ${title.charAt(0).toLowerCase()}${title.slice(1)}.` : 'Labelled diagram of the figure described in the answer.'
    default:
      return title ? `This diagram shows ${title.charAt(0).toLowerCase()}${title.slice(1)}.` : 'Diagram for the answer above, with every part labelled.'
  }
}

function wrapCaptionLines(text, max = 54) {
  const words = String(text).split(/\s+/).filter(Boolean)
  const lines = []
  let cur = ''
  for (const word of words) {
    if (cur && (cur + ' ' + word).length > max) { lines.push(cur); cur = word } else cur = cur ? cur + ' ' + word : word
    if (lines.length === 4) break
  }
  if (lines.length < 4 && cur) lines.push(cur)
  return lines.slice(0, 4)
}

export function renderDiagram(spec, p, context = {}) {
  const out = renderDiagramInner(spec, p, context)
  const caption = captionFor(spec)
  if (!caption || !out || typeof out.svg !== 'string') return out
  const vb = /viewBox="([\d.-]+) ([\d.-]+) ([\d.]+) ([\d.]+)"/.exec(out.svg)
  const width = vb ? Number(vb[3]) : out.width || 380
  const height = vb ? Number(vb[4]) : out.height
  if (!Number.isFinite(width) || !Number.isFinite(height)) return out
  const lines = wrapCaptionLines(caption, Math.max(34, Math.floor(width / 7)))
  const band = lines.length * 15 + 16
  const texts = `<line x1="18" y1="${height + 5}" x2="${width - 18}" y2="${height + 5}" stroke="${p.sub}" stroke-opacity="0.35" stroke-width="1"/>` + lines.map((l, i) => T(width / 2, height + 20 + i * 15, l, { size: 11.5, fill: p.sub, italic: true })).join('')
  const svg = out.svg
    .replace(/viewBox="[^"]*"/, `viewBox="0 0 ${width} ${Math.round(height + band)}"`)
    .replace(/<\/svg>\s*$/, `${texts}</svg>`)
  return { ...out, svg, width, height: height + band, caption }
}

// ---------------------------------------------------------------------------
// Free-form SVG written by the AI: cleaned with an allow-list before display.
// Colours come in as the words TEXT, MUTED and ACCENT and are swapped for the
// real theme colours here.
// ---------------------------------------------------------------------------
const OK_TAGS = new Set(['svg', 'g', 'path', 'line', 'polyline', 'polygon', 'rect', 'circle', 'ellipse', 'text', 'tspan', 'defs', 'marker', 'title', 'desc'])
const OK_ATTRS = new Set([
  'd', 'x', 'y', 'x1', 'y1', 'x2', 'y2', 'cx', 'cy', 'r', 'rx', 'ry', 'width', 'height', 'points', 'fill', 'stroke', 'stroke-width',
  'stroke-dasharray', 'stroke-linecap', 'stroke-linejoin', 'fill-opacity', 'stroke-opacity', 'opacity', 'transform', 'text-anchor',
  'dominant-baseline', 'font-size', 'font-weight', 'font-style', 'dx', 'dy', 'viewBox', 'id', 'marker-end', 'marker-start', 'refX',
  'refY', 'markerWidth', 'markerHeight', 'orient', 'markerUnits', 'xmlns',
])

export function prepareFreeSvg(source, p) {
  let src = String(source || '').trim()
  if (!/^<svg[\s>]/i.test(src) || !/<\/svg>\s*$/i.test(src)) throw new Error('Incomplete drawing.')
  src = src
    .replace(/(["'])TEXT\1/g, `"${p.text}"`)
    .replace(/(["'])MUTED\1/g, `"${p.sub}"`)
    .replace(/(["'])ACCENT\1/g, `"${p.accent}"`)
    .replace(/&(?!amp;|lt;|gt;|quot;|apos;|#\d+;|#x[0-9a-f]+;)/gi, '&amp;')
  if (!/xmlns=/.test(src.slice(0, 200))) src = src.replace(/^<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"')
  const doc = new DOMParser().parseFromString(src, 'image/svg+xml')
  if (doc.querySelector('parsererror')) throw new Error('Could not read the drawing.')
  const root = doc.documentElement
  const walk = (el) => {
    Array.from(el.children).forEach((child) => {
      if (!OK_TAGS.has(child.tagName.toLowerCase())) { child.remove(); return }
      walk(child)
    })
    Array.from(el.attributes).forEach((a) => {
      const name = a.name
      const val = a.value
      const bad =
        !OK_ATTRS.has(name) ||
        /javascript:|data:|expression\(/i.test(val) ||
        (/url\(/i.test(val) && !/^url\(#[\w-]+\)$/.test(val.trim())) ||
        (name === 'transform' && !/^[\w\s.,()\-+]*$/.test(val))
      if (bad) el.removeAttribute(name)
    })
  }
  walk(root)
  const vb = (root.getAttribute('viewBox') || '').split(/[\s,]+/).map(Number)
  let width = 380
  let height = 300
  if (vb.length === 4 && vb.every(Number.isFinite) && vb[2] > 0 && vb[3] > 0) {
    width = vb[2]
    height = vb[3]
  } else {
    root.setAttribute('viewBox', `0 0 ${width} ${height}`)
  }
  root.setAttribute('width', '100%')
  root.removeAttribute('height')
  root.setAttribute('fill', p.text)
  root.setAttribute('font-family', FONT)
  return { svg: new XMLSerializer().serializeToString(root), width, height }
}
