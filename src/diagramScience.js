// Parametric science diagrams (Phase 2): prism refraction/TIR, Bohr shells,
// molecule layout, pendulum, lever/moments, buoyancy and logic gates. The
// model supplies only the parameters (angles, element, formula, forces);
// every angle, shell, bond, moment, submerged fraction and truth-table row
// is computed here, so the drawing always agrees with the physics. Solid
// forms (glass prism, atom/nucleus/bob spheres, water, blocks) use the
// shared theme-aware gradients from diagramStyle.js.
import { diagramStyle } from './diagramStyle.js'

const FONT = "system-ui, -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif"
const W = 380
const num = (v, d = NaN) => {
  const n = Number(v)
  return Number.isFinite(n) ? n : d
}
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))
const r1 = (n) => Math.round(n * 10) / 10
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const trunc = (s, max) => {
  const t = String(s ?? '').trim()
  return t.length > max ? t.slice(0, Math.max(1, max - 1)).trimEnd() + '…' : t
}
function fmt(v, digits = 3) {
  if (!Number.isFinite(v)) return '?'
  if (Math.abs(v) < 1e-9) return '0'
  return String(Number(v.toPrecision(digits)))
}
// One rounding for every printed prism angle (ray labels, footer and the
// caption in diagrams.js): 1 decimal place, trailing .0 dropped. The exact
// unrounded values stay in computePrism; only display goes through here, so
// r/e/deviation can never disagree between footer and caption.
export const fmtAngle = (v) => (Number.isFinite(v) ? String(Math.round(v * 10) / 10) : '?')
const deg = (rad) => (rad * 180) / Math.PI
const rad = (d) => (d * Math.PI) / 180

function T(x, y, label, { size = 12, anchor = 'middle', weight = 400, fill, italic, halo } = {}) {
  const attrs = `x="${r1(clamp(x, 2, W - 2))}" y="${r1(y)}" text-anchor="${anchor}" font-size="${size}" font-weight="${weight}"${italic ? ' font-style="italic"' : ''} font-family="${FONT}"`
  const under = halo ? `<text ${attrs} stroke="${halo}" stroke-width="3.6" stroke-linejoin="round" fill="${halo}">${esc(label)}</text>` : ''
  return `${under}<text ${attrs} fill="${fill}">${esc(label)}</text>`
}
const line = (x1, y1, x2, y2, stroke, w = 1.5, dash) =>
  `<line x1="${r1(x1)}" y1="${r1(y1)}" x2="${r1(x2)}" y2="${r1(y2)}" stroke="${stroke}" stroke-width="${w}" stroke-linecap="round"${dash ? ` stroke-dasharray="${dash}"` : ''}/>`
function arrow(x1, y1, x2, y2, color, w = 2.2, head = 9) {
  const a = Math.atan2(y2 - y1, x2 - x1)
  const bx = x2 - head * Math.cos(a)
  const by = y2 - head * Math.sin(a)
  const px = head * 0.42 * Math.sin(a)
  const py = head * 0.42 * Math.cos(a)
  return line(x1, y1, bx, by, color, w) +
    `<polygon points="${r1(x2)},${r1(y2)} ${r1(bx + px)},${r1(by - py)} ${r1(bx - px)},${r1(by + py)}" fill="${color}"/>`
}
const wrap = (height, body) => ({
  svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${Math.round(height)}" width="100%" role="img" font-family="${FONT}">${body}</svg>`,
  width: W,
  height,
})
function titleSvg(spec, p, fallback) {
  const t = trunc(spec?.title || fallback, 52)
  return t ? T(W / 2, 22, t, { size: 14, weight: 700, fill: p.text }) : ''
}
const foot = (p, y, lines) => lines.filter(Boolean).map((l, i) =>
  T(W / 2, y + i * 17, trunc(l, 62), { size: 12, weight: i === 0 ? 600 : 400, fill: i === 0 ? p.text : p.sub })).join('')

// ---------------------------------------------------------------------------
// Prism refraction and total internal reflection
// ---------------------------------------------------------------------------
export function computePrism(spec = {}) {
  const apex = clamp(num(spec.angle ?? spec.apexAngle, 60), 25, 85)
  const incidence = clamp(num(spec.incidence ?? spec.i, 45), 0, 85)
  const n = clamp(num(spec.n ?? spec.refractiveIndex, 1.5), 1.01, 2.6)
  const r = deg(Math.asin(Math.sin(rad(incidence)) / n))
  const internal = apex - r // angle at the second face, when the ray reaches it
  const critical = deg(Math.asin(1 / n))
  const tir = internal > critical
  const e = tir ? null : deg(Math.asin(clamp(n * Math.sin(rad(Math.max(0, internal))), -1, 1)))
  const deviation = e == null ? null : incidence + e - apex
  return { apex, incidence, n, r, internal, critical, tir, e, deviation }
}

const vAdd = (a, b) => [a[0] + b[0], a[1] + b[1]]
const vSub = (a, b) => [a[0] - b[0], a[1] - b[1]]
const vMul = (a, k) => [a[0] * k, a[1] * k]
const vDot = (a, b) => a[0] * b[0] + a[1] * b[1]
const vNorm = (a) => { const l = Math.hypot(a[0], a[1]) || 1; return [a[0] / l, a[1] / l] }
// Snell refraction; normal must oppose the incoming direction. Null = TIR.
function refract(d, normal, n1, n2) {
  const cosi = -vDot(d, normal)
  const sin2t = (n1 / n2) ** 2 * (1 - cosi * cosi)
  if (sin2t > 1) return null
  const cost = Math.sqrt(1 - sin2t)
  return vNorm(vAdd(vMul(d, n1 / n2), vMul(normal, (n1 / n2) * cosi - cost)))
}
const reflect = (d, normal) => vNorm(vSub(d, vMul(normal, 2 * vDot(d, normal))))

export function prism(spec, p) {
  if (String(spec.kind || '').toLowerCase() === 'tir' || spec.tir === true) return prismTir(spec, p)
  const c = computePrism(spec)
  const a = rad(c.apex / 2)
  // Math coordinates (y up), apex at origin, side length 1.
  const apexPt = [0, 0]
  const bl = [-Math.sin(a), -Math.cos(a)]
  const br = [Math.sin(a), -Math.cos(a)]
  const S = (pt) => [190 + pt[0] * 132, 74 - pt[1] * 132]
  const faces = [
    { from: apexPt, to: bl, normal: [-Math.cos(a), Math.sin(a)] },
    { from: apexPt, to: br, normal: [Math.cos(a), Math.sin(a)] },
    { from: bl, to: br, normal: [0, -1] },
  ]
  const st = diagramStyle(p)
  let body = st.defs + titleSvg(spec, p, 'Refraction through a prism')
  const tri = [apexPt, bl, br].map((pt) => S(pt).map(r1).join(',')).join(' ')
  body += `<polygon points="${tri}" fill="${st.glass}" stroke="${p.text}" stroke-width="2" stroke-linejoin="round" filter="${st.shadow}"/>`
  // Glass facet highlight down the left face.
  const [ax, ay] = S(apexPt)
  const [lx, ly] = S(bl)
  body += `<path d="M ${r1(ax - 4)} ${r1(ay + 14)} L ${r1(lx + 16)} ${r1(ly - 12)}" stroke="#ffffff" stroke-opacity="0.65" stroke-width="4" stroke-linecap="round"/>`

  // Incident ray onto the left face, then trace with real Snell/reflection.
  const hit0 = vAdd(apexPt, vMul(vSub(bl, apexPt), 0.46))
  let d = [Math.cos(rad(-c.apex / 2 + c.incidence)), Math.sin(rad(-c.apex / 2 + c.incidence))]
  const start = vSub(hit0, vMul(d, 0.82))
  const hits = [{ pt: hit0, normal: faces[0].normal, label: `i = ${fmtAngle(c.incidence)}°` }]
  let segments = [[start, hit0]]
  let pt = hit0
  let inside = true
  let emergent = null
  d = refract(d, faces[0].normal, 1, c.n)
  for (let bounce = 0; bounce < 4 && d; bounce++) {
    // Nearest face intersection ahead of the ray.
    let best = null
    for (const face of faces) {
      const e = vSub(face.to, face.from)
      const denom = d[0] * e[1] - d[1] * e[0]
      if (Math.abs(denom) < 1e-9) continue
      const w = vSub(face.from, pt)
      const t = (w[0] * e[1] - w[1] * e[0]) / denom
      const u = (w[0] * d[1] - w[1] * d[0]) / denom
      if (t > 1e-4 && u >= -1e-6 && u <= 1 + 1e-6 && (!best || t < best.t)) best = { t, face }
    }
    if (!best) break
    const hit = vAdd(pt, vMul(d, best.t))
    segments.push([pt, hit])
    const angleHere = deg(Math.acos(clamp(-vDot(d, vMul(best.face.normal, inside ? -1 : 1)), -1, 1)))
    hits.push({ pt: hit, normal: best.face.normal, label: inside ? `${fmtAngle(angleHere)}°` : null })
    if (inside) {
      const out = refract(d, vMul(best.face.normal, -1), c.n, 1)
      if (out) {
        emergent = vAdd(hit, vMul(out, 0.82))
        segments.push([hit, emergent])
        d = null
      } else {
        d = reflect(d, best.face.normal)
        pt = hit
      }
    } else break
  }
  for (const [u, v] of segments) {
    const [x1, y1] = S(u)
    const [x2, y2] = S(v)
    body += arrow(x1, y1, x2, y2, p.accent, 2.4, 9)
  }
  for (const hit of hits) {
    const [x, y] = S(hit.pt)
    const nScreen = [hit.normal[0], -hit.normal[1]]
    body += line(x - nScreen[0] * 30, y - nScreen[1] * 30, x + nScreen[0] * 30, y + nScreen[1] * 30, p.sub, 1.1, '4 4')
    if (hit.label) body += T(x + nScreen[0] * 40, y + nScreen[1] * 40 + 4, hit.label, { size: 11.5, weight: 600, fill: p.text })
  }
  const [sx, sy] = S(start)
  body += T(clamp(sx + 6, 44, W - 44), sy - 10, 'Incident ray', { size: 11.5, fill: p.sub })
  if (emergent) {
    const [ex, ey] = S(emergent)
    body += T(clamp(ex - 4, 48, W - 48), ey + 20, 'Emergent ray', { size: 11.5, fill: p.sub })
  }
  body += T(190, 74 + Math.cos(a) * 132 + 24, `Apex angle ${fmtAngle(c.apex)}° · n = ${fmt(c.n)}`, { size: 11.5, fill: p.sub })
  const baseY = 74 + Math.cos(a) * 132 + 48
  body += foot(p, baseY, c.tir
    ? [`Total internal reflection at the second face`,
      `Internal angle ${fmtAngle(c.internal)}° > critical angle ${fmtAngle(c.critical)}° (r = ${fmtAngle(c.r)}°)`]
    : [`i = ${fmtAngle(c.incidence)}°, r = ${fmtAngle(c.r)}°, e = ${fmtAngle(c.e)}°`,
      `Deviation δ = i + e - A = ${fmtAngle(c.deviation)}° · critical angle = ${fmtAngle(c.critical)}°`])
  return wrap(baseY + 34, body)
}

function prismTir(spec, p) {
  const n = clamp(num(spec.n ?? spec.refractiveIndex, 1.5), 1.01, 2.6)
  const critical = deg(Math.asin(1 / n))
  const st = diagramStyle(p)
  let body = st.defs + titleSvg(spec, p, 'Total internal reflection in a prism')
  // Right-angle prism: ray enters the vertical face along the normal, meets
  // the hypotenuse at 45°, reflects, and leaves through the base.
  body += `<polygon points="150,84 150,232 298,232" fill="${st.glass}" stroke="${p.text}" stroke-width="2" stroke-linejoin="round" filter="${st.shadow}"/><path d="M 162 100 L 162 218" stroke="#ffffff" stroke-opacity="0.65" stroke-width="4" stroke-linecap="round"/>`
  body += arrow(66, 152, 150, 152, p.accent, 2.4)
  body += arrow(150, 152, 218, 152, p.accent, 2.4)
  body += arrow(218, 152, 218, 232, p.accent, 2.4)
  body += arrow(218, 232, 218, 272, p.accent, 2.4)
  body += line(192, 126, 244, 178, p.sub, 1.1, '4 4')
  body += T(238, 118, 'Normal', { size: 11.5, fill: p.sub })
  body += T(196, 140, '45°', { size: 12, weight: 600, fill: p.text })
  body += T(232, 168, '45°', { size: 12, weight: 600, fill: p.text })
  body += T(104, 138, 'Incident ray', { size: 11.5, fill: p.sub })
  body += T(262, 262, 'Emergent ray', { size: 11.5, fill: p.sub })
  body += foot(p, 300, [
    `45° > critical angle ${fmtAngle(critical)}°, so the ray reflects inside`,
    `Total internal reflection (n = ${fmt(n)})`,
  ])
  return wrap(334, body)
}

// ---------------------------------------------------------------------------
// Bohr shells
// ---------------------------------------------------------------------------
export const ELEMENTS = [
  [1, 'H', 'Hydrogen'], [2, 'He', 'Helium'], [3, 'Li', 'Lithium'], [4, 'Be', 'Beryllium'],
  [5, 'B', 'Boron'], [6, 'C', 'Carbon'], [7, 'N', 'Nitrogen'], [8, 'O', 'Oxygen'],
  [9, 'F', 'Fluorine'], [10, 'Ne', 'Neon'], [11, 'Na', 'Sodium'], [12, 'Mg', 'Magnesium'],
  [13, 'Al', 'Aluminium'], [14, 'Si', 'Silicon'], [15, 'P', 'Phosphorus'], [16, 'S', 'Sulfur'],
  [17, 'Cl', 'Chlorine'], [18, 'Ar', 'Argon'], [19, 'K', 'Potassium'], [20, 'Ca', 'Calcium'],
]
export function bohrShellsFor(electrons) {
  const caps = [2, 8, 8, 2]
  const shells = []
  let left = electrons
  for (const cap of caps) {
    if (left <= 0) break
    shells.push(Math.min(cap, left))
    left -= cap
  }
  return left > 0 ? null : shells
}
export function resolveElement(spec = {}) {
  const z = Math.round(num(spec.atomicNumber ?? spec.Z ?? spec.z))
  if (z >= 1 && z <= 20) return ELEMENTS[z - 1]
  const name = String(spec.element || spec.symbol || '').trim().toLowerCase()
  if (name) {
    return ELEMENTS.find(([, sym, full]) => sym.toLowerCase() === name || full.toLowerCase() === name) || null
  }
  return null
}

export function bohr(spec, p) {
  const el = resolveElement(spec)
  let shells = Array.isArray(spec.shells) ? spec.shells.map((v) => Math.round(num(v))).filter((v) => v > 0) : null
  const electrons = shells ? shells.reduce((s, v) => s + v, 0)
    : Math.round(num(spec.electrons, el ? el[0] : NaN))
  if (!shells) {
    if (!Number.isFinite(electrons) || electrons < 1) throw new Error('bohr needs an element, atomic number, electrons or shells')
    shells = bohrShellsFor(electrons)
    if (!shells) throw new Error('bohr shells above calcium need an explicit shells list')
  }
  if (shells.length > 5 || shells.some((v) => v > 18)) throw new Error('bohr shells list is not drawable')
  const cx = 178
  const cy = 158
  const radii = shells.map((_, i) => 50 + i * 27)
  const st = diagramStyle(p)
  let body = st.defs + titleSvg(spec, p, el ? `Bohr model of ${el[2].toLowerCase()}` : 'Bohr model')
  radii.forEach((r, i) => {
    body += `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${p.sub}" stroke-width="1.3"/>`
    const count = shells[i]
    for (let k = 0; k < count; k++) {
      const ang = rad(-90 + i * 24 + (k * 360) / count)
      body += `<circle cx="${r1(cx + r * Math.cos(ang))}" cy="${r1(cy + r * Math.sin(ang))}" r="5.5" fill="${st.sphere}" stroke="${p.accent}" stroke-width="0.8"/>`
    }
    body += T(cx + r + 13, cy + 4, String(count), { size: 12, weight: 700, fill: p.accent })
  })
  body += `<circle cx="${cx}" cy="${cy}" r="29" fill="${st.sphere}" stroke="${p.text}" stroke-width="1.8" filter="${st.shadowSm}"/>`
  // Centre is the nucleus: element symbol (+ proton count) when the element
  // is known, otherwise just "Nucleus" — never the electron count ("20e-"
  // in the middle teaches the wrong thing; the count is in the footer).
  if (el) {
    body += T(cx, cy + 1, el[1], { size: 17, weight: 700, fill: '#111827' })
    body += T(cx, cy + 17, `${el[0]}p+`, { size: 11, weight: 600, fill: '#1f2937' })
  } else {
    body += T(cx, cy + 5, 'Nucleus', { size: 13, weight: 700, fill: '#111827' })
  }
  const outer = shells[shells.length - 1]
  body += foot(p, cy + radii[radii.length - 1] + 34, [
    `${el ? `${el[2]} (${el[1]}): ` : ''}electron arrangement ${shells.join(', ')}`,
    `${electrons} electron${electrons === 1 ? '' : 's'} · ${outer} in the outer shell`,
  ])
  return wrap(cy + radii[radii.length - 1] + 68, body)
}

// ---------------------------------------------------------------------------
// Molecules: bank of known structures + generic graph layout
// ---------------------------------------------------------------------------
const ATOM_R = { H: 14, C: 20, N: 20, O: 20, S: 22, Cl: 22, Na: 22 }
const KNOWN_ELEMENTS = ['H', 'He', 'Li', 'Be', 'B', 'C', 'N', 'O', 'F', 'Ne', 'Na', 'Mg', 'Al', 'Si', 'P', 'S', 'Cl', 'Ar', 'K', 'Ca', 'Br', 'I']
export function parseFormula(formula) {
  const s = String(formula || '').replace(/\s+/g, '')
    .replace(/[₀₁₂₃₄₅₆₇₈₉]/g, (ch) => '₀₁₂₃₄₅₆₇₈₉'.indexOf(ch))
  if (!s || !/^[A-Za-z0-9]+$/.test(s)) return null
  const counts = {}
  let i = 0
  while (i < s.length) {
    // Longest known element at this position (so CO2 is C + O2, HCl is
    // H + Cl, NaCl is Na + Cl), case-insensitively.
    const el = [...KNOWN_ELEMENTS].sort((a, b) => b.length - a.length)
      .find((e) => s.slice(i, i + e.length).toLowerCase() === e.toLowerCase())
    if (!el) return null
    i += el.length
    const digits = /^\d+/.exec(s.slice(i))
    counts[el] = (counts[el] || 0) + (digits ? Number(digits[0]) : 1)
    if (digits) i += digits[0].length
  }
  return counts
}
const formulaText = (counts) => Object.entries(counts)
  .map(([el, n]) => el + (n > 1 ? String(n).split('').map((d) => '₀₁₂₃₄₅₆₇₈₉'[Number(d)]).join('') : '')).join('')

// atoms: [element, x, y] in unit space (y up); bonds: [i, j, order]
const MOLECULE_BANK = {
  H2O: { name: 'Water', shape: 'Bent shape, bond angle about 104.5°', atoms: [['O', 0, 0.3], ['H', -0.82, -0.36], ['H', 0.82, -0.36]], bonds: [[0, 1, 1], [0, 2, 1]] },
  CO2: { name: 'Carbon dioxide', shape: 'Linear shape, O=C=O double bonds', atoms: [['O', -1.05, 0], ['C', 0, 0], ['O', 1.05, 0]], bonds: [[0, 1, 2], [1, 2, 2]] },
  CH4: { name: 'Methane', shape: 'Tetrahedral shape (drawn flat)', atoms: [['C', 0, 0], ['H', 0, 0.95], ['H', 0, -0.95], ['H', -0.95, 0], ['H', 0.95, 0]], bonds: [[0, 1, 1], [0, 2, 1], [0, 3, 1], [0, 4, 1]] },
  NH3: { name: 'Ammonia', shape: 'Trigonal pyramidal shape', atoms: [['N', 0, 0.42], ['H', -0.9, -0.42], ['H', 0, -0.62], ['H', 0.9, -0.42]], bonds: [[0, 1, 1], [0, 2, 1], [0, 3, 1]] },
  HCl: { name: 'Hydrogen chloride', shape: 'Single covalent bond', atoms: [['H', -0.62, 0], ['Cl', 0.62, 0]], bonds: [[0, 1, 1]] },
  O2: { name: 'Oxygen', shape: 'Double bond O=O', atoms: [['O', -0.62, 0], ['O', 0.62, 0]], bonds: [[0, 1, 2]] },
  N2: { name: 'Nitrogen', shape: 'Triple bond N≡N', atoms: [['N', -0.62, 0], ['N', 0.62, 0]], bonds: [[0, 1, 3]] },
  H2: { name: 'Hydrogen', shape: 'Single covalent bond', atoms: [['H', -0.55, 0], ['H', 0.55, 0]], bonds: [[0, 1, 1]] },
  SO2: { name: 'Sulfur dioxide', shape: 'Bent shape', atoms: [['S', 0, 0.3], ['O', -0.9, -0.36], ['O', 0.9, -0.36]], bonds: [[0, 1, 2], [0, 2, 2]] },
  C2H4: { name: 'Ethene', shape: 'C=C double bond', atoms: [['C', -0.55, 0], ['C', 0.55, 0], ['H', -1.05, 0.72], ['H', -1.05, -0.72], ['H', 1.05, 0.72], ['H', 1.05, -0.72]], bonds: [[0, 1, 2], [0, 2, 1], [0, 3, 1], [1, 4, 1], [1, 5, 1]] },
  C2H6: { name: 'Ethane', shape: 'C–C single bond', atoms: [['C', -0.55, 0], ['C', 0.55, 0], ['H', -1.05, 0.72], ['H', -1.15, -0.5], ['H', -0.35, -0.85], ['H', 1.05, 0.72], ['H', 1.15, -0.5], ['H', 0.35, -0.85]], bonds: [[0, 1, 1], [0, 2, 1], [0, 3, 1], [0, 4, 1], [1, 5, 1], [1, 6, 1], [1, 7, 1]] },
  C2H6O: { name: 'Ethanol', shape: 'C–C–O chain with an –OH group', atoms: [['C', -0.95, -0.05], ['C', 0, 0.38], ['O', 0.92, 0], ['H', -1.55, 0.55], ['H', -1.6, -0.55], ['H', -0.8, -0.85], ['H', -0.08, 1.12], ['H', 0.18, -0.42], ['H', 1.5, 0.55]], bonds: [[0, 1, 1], [1, 2, 1], [0, 3, 1], [0, 4, 1], [0, 5, 1], [1, 6, 1], [1, 7, 1], [2, 8, 1]] },
  CH4O: { name: 'Methanol', shape: 'C–O bond with an –OH group', atoms: [['C', -0.55, 0], ['O', 0.55, 0.22], ['H', -1.15, 0.62], ['H', -1.15, -0.62], ['H', -0.4, -0.85], ['H', 1.2, 0.72]], bonds: [[0, 1, 1], [0, 2, 1], [0, 3, 1], [0, 4, 1], [1, 5, 1]] },
}
const BANK_ALIASES = { C2H5OH: 'C2H6O', CH3OH: 'CH4O' }

function genericStructure(counts) {
  const heavy = []
  let hydrogens = 0
  for (const [el, n] of Object.entries(counts)) {
    if (el === 'H') hydrogens = n
    else for (let i = 0; i < n; i++) heavy.push(el)
  }
  if (!heavy.length) heavy.push('H')
  const atoms = heavy.map((el, i) => [el, (i - (heavy.length - 1) / 2) * 1.05, heavy.length > 1 ? (i % 2 ? 0.28 : -0.28) : 0])
  const bonds = []
  for (let i = 1; i < heavy.length; i++) bonds.push([i - 1, i, 1])
  // Terminal oxygens on carbon/sulfur are drawn double-bonded.
  heavy.forEach((el, i) => {
    if (el !== 'O' || heavy.length < 2) return
    const neighbour = i === 0 ? 1 : i - 1
    if (['C', 'S'].includes(heavy[neighbour])) {
      const bond = bonds.find(([u, v]) => (u === i && v === neighbour) || (v === i && u === neighbour))
      if (bond) bond[2] = 2
    }
  })
  // Hydrogens fan around the heavy atoms, avoiding the chain direction.
  const perHeavy = heavy.map(() => 0)
  for (let h = 0; h < hydrogens; h++) {
    let target = 0
    for (let i = 1; i < heavy.length; i++) if (perHeavy[i] < perHeavy[target]) target = i
    perHeavy[target]++
    const k = perHeavy[target]
    const base = heavy.length === 1 ? -90 : (target === 0 ? 180 : target === heavy.length - 1 ? 0 : -90)
    const ang = rad(base + (k - 1) * 72 - (perHeavy[target] > 1 ? 36 : 0) + (h % 2 ? 18 : -18))
    atoms.push(['H', atoms[target][1] + Math.cos(ang) * 0.85, atoms[target][2] + Math.sin(ang) * 0.85])
    bonds.push([target, atoms.length - 1, 1])
  }
  return { atoms, bonds, shape: 'Atoms joined by covalent bonds (schematic)' }
}

function graphStructure(spec) {
  const list = spec.atoms.map((a) => (typeof a === 'string' ? { el: a } : a))
  const ids = list.map((a, i) => String(a.id ?? i))
  const bonds = (spec.bonds || []).map((b) => {
    const [u, v, order] = Array.isArray(b) ? b : [b.from ?? b.a, b.to ?? b.b, b.order]
    return [ids.indexOf(String(u)), ids.indexOf(String(v)), clamp(Math.round(num(order, 1)), 1, 3)]
  }).filter(([u, v]) => u >= 0 && v >= 0 && u !== v)
  // Breadth-first layout: highest-degree atom at the centre, neighbours
  // fanned around their parent away from the incoming bond.
  const degree = list.map(() => 0)
  bonds.forEach(([u, v]) => { degree[u]++; degree[v]++ })
  const root = degree.indexOf(Math.max(...degree))
  const pos = list.map(() => null)
  pos[root] = [0, 0]
  const queue = [root]
  const parent = list.map(() => -1)
  while (queue.length) {
    const cur = queue.shift()
    const kids = bonds.flatMap(([u, v]) => (u === cur ? [v] : v === cur ? [u] : []))
      .filter((k) => pos[k] === null)
    const back = parent[cur] >= 0
      ? Math.atan2(pos[parent[cur]][1] - pos[cur][1], pos[parent[cur]][0] - pos[cur][0])
      : Math.PI
    kids.forEach((kid, i) => {
      const spread = kids.length === 1 ? 0 : (i - (kids.length - 1) / 2) * (Math.PI * 0.62)
      const ang = back + Math.PI + spread
      pos[kid] = [pos[cur][0] + Math.cos(ang) * 0.95, pos[cur][1] + Math.sin(ang) * 0.95]
      parent[kid] = cur
      queue.push(kid)
    })
  }
  pos.forEach((pt, i) => { if (!pt) pos[i] = [(i - list.length / 2) * 0.9, -1.2] })
  return {
    atoms: list.map((a, i) => [String(a.el || a.element || a.symbol || '?'), pos[i][0], pos[i][1]]),
    bonds,
    shape: 'Atoms joined by covalent bonds (schematic)',
  }
}

export function molecule(spec, p) {
  let structure
  let title = spec.title
  if (Array.isArray(spec.atoms) && spec.atoms.length) {
    structure = graphStructure(spec)
    title = title || 'Molecule'
  } else {
    const raw = String(spec.formula || spec.name || '').replace(/\s+/g, '')
    const counts = parseFormula(raw)
    if (!counts) throw new Error('molecule needs a formula like H2O or atoms/bonds')
    const key = BANK_ALIASES[raw.toUpperCase()] || raw.toUpperCase()
    const bank = MOLECULE_BANK[key]
    structure = bank || genericStructure(counts)
    title = title || `${formulaText(counts)}${bank ? ` — ${bank.name.toLowerCase()}` : ''}`
    structure = { ...structure, counts }
  }
  const { atoms, bonds } = structure
  const xs = atoms.map((a) => a[1])
  const ys = atoms.map((a) => a[2])
  const spanX = Math.max(...xs) - Math.min(...xs) || 1
  const spanY = Math.max(...ys) - Math.min(...ys) || 1
  const scale = Math.min(240 / (spanX + 0.7), 190 / (spanY + 0.7), 105)
  const cx = 190 - ((Math.max(...xs) + Math.min(...xs)) / 2) * scale
  const cy = 148 + ((Math.max(...ys) + Math.min(...ys)) / 2) * scale
  const P = (a) => [cx + a[1] * scale, cy - a[2] * scale]
  const st = diagramStyle(p)
  const atomBase = { O: p.accent, H: '#e5e7eb', C: p.sub, N: '#60a5fa', Cl: '#4ade80', S: '#facc15', Na: '#c084fc' }
  const atomSphere = {}
  let sphereDefs = ''
  for (const a of atoms) {
    if (!atomSphere[a[0]]) {
      const sphere = st.sphereFor(atomBase[a[0]] || p.sub)
      atomSphere[a[0]] = sphere.fill
      sphereDefs += sphere.def
    }
  }
  let body = st.defs + sphereDefs + titleSvg(spec, p, title)
  for (const [u, v, order] of bonds) {
    const [x1, y1] = P(atoms[u])
    const [x2, y2] = P(atoms[v])
    const d = vNorm([x2 - x1, y2 - y1])
    const nrm = [-d[1], d[0]]
    const rU = ATOM_R[atoms[u][0]] || 20
    const rV = ATOM_R[atoms[v][0]] || 20
    const offsets = order === 2 ? [-4.5, 4.5] : order === 3 ? [-7, 0, 7] : [0]
    for (const off of offsets) {
      body += line(x1 + d[0] * rU * 0.55 + nrm[0] * off, y1 + d[1] * rU * 0.55 + nrm[1] * off,
        x2 - d[0] * rV * 0.55 + nrm[0] * off, y2 - d[1] * rV * 0.55 + nrm[1] * off, p.sub, 5)
      body += line(x1 + d[0] * rU * 0.55 + nrm[0] * off, y1 + d[1] * rU * 0.55 + nrm[1] * off,
        x2 - d[0] * rV * 0.55 + nrm[0] * off, y2 - d[1] * rV * 0.55 + nrm[1] * off, '#ffffff', 1.6)
    }
  }
  atoms.forEach((a) => {
    const [x, y] = P(a)
    const r = ATOM_R[a[0]] || 20
    body += `<circle cx="${r1(x)}" cy="${r1(y)}" r="${r}" fill="${atomSphere[a[0]]}" stroke="${p.text}" stroke-width="1.4" filter="${st.shadowSm}"/>`
    body += T(x, y + 5, a[0], { size: a[0].length > 1 ? 13 : 15, weight: 700, fill: '#111827' })
  })
  if (spec.lonePairs) {
    atoms.forEach((a, i) => {
      if (!['O', 'N'].includes(a[0])) return
      const [x, y] = P(a)
      const bonded = bonds.filter(([u, v]) => u === i || v === i)
      const away = bonded.length
        ? vNorm(bonded.reduce((acc, [u, v]) => {
          const other = P(atoms[u === i ? v : u])
          return [acc[0] + (x - other[0]), acc[1] + (y - other[1])]
        }, [0, 0]))
        : [0, -1]
      const side = [-away[1], away[0]]
      for (const s of [-1, 1]) {
        body += `<circle cx="${r1(x + away[0] * 27 + side[0] * 6 * s)}" cy="${r1(y + away[1] * 27 + side[1] * 6 * s)}" r="2.6" fill="${p.accent}"/>`
      }
    })
  }
  body += foot(p, 272, [structure.shape, 'Each line is a shared pair of electrons (a covalent bond)'])
  return wrap(306, body)
}

// ---------------------------------------------------------------------------
// Pendulum
// ---------------------------------------------------------------------------
export function pendulum(spec, p) {
  const length = num(spec.length ?? spec.L)
  const angle = clamp(num(spec.angle ?? spec.amplitude, 30), 5, 70)
  const g = num(spec.g, 9.8)
  const unit = spec.unit || 'm'
  const pivot = [190, 56]
  const stringPx = 168
  const bob = [pivot[0] + stringPx * Math.sin(rad(angle)), pivot[1] + stringPx * Math.cos(rad(angle))]
  const st = diagramStyle(p)
  let body = st.defs + titleSvg(spec, p, 'Simple pendulum')
  body += line(140, 48, 240, 48, p.text, 3)
  for (let x = 146; x <= 234; x += 14) body += line(x, 48, x - 7, 38, p.sub, 1.4)
  body += line(pivot[0], pivot[1], pivot[0], pivot[1] + stringPx, p.sub, 1.2, '5 4')
  body += `<circle cx="${pivot[0]}" cy="${pivot[1] + stringPx}" r="17" fill="none" stroke="${p.sub}" stroke-width="1.3" stroke-dasharray="4 4"/>`
  body += line(pivot[0], pivot[1], bob[0], bob[1], p.text, 2)
  body += `<circle cx="${r1(bob[0])}" cy="${r1(bob[1])}" r="18" fill="${st.sphere}" stroke="${p.text}" stroke-width="1.8" filter="${st.shadow}"/>`
  if (spec.mass != null) body += T(bob[0], bob[1] + 5, `${fmt(num(spec.mass))} kg`, { size: 10, weight: 700, fill: '#111827' })
  // Angle arc between the dashed vertical and the string.
  const arcR = 52
  const arcEnd = [pivot[0] + arcR * Math.sin(rad(angle)), pivot[1] + arcR * Math.cos(rad(angle))]
  body += `<path d="M ${pivot[0]} ${pivot[1] + arcR} A ${arcR} ${arcR} 0 0 1 ${r1(arcEnd[0])} ${r1(arcEnd[1])}" fill="none" stroke="${p.accent}" stroke-width="1.8"/>`
  body += T(pivot[0] + 34 * Math.sin(rad(angle / 2)) + 8, pivot[1] + 68, `${fmt(angle)}°`, { size: 13, weight: 700, fill: p.accent })
  const mid = [(pivot[0] + bob[0]) / 2, (pivot[1] + bob[1]) / 2]
  body += T(mid[0] + 34, mid[1], Number.isFinite(length) ? `L = ${fmt(length)} ${unit}` : 'L', { size: 12.5, weight: 600, fill: p.text })
  // Velocity direction at release: tangent, back toward equilibrium.
  const tangent = [-Math.cos(rad(angle)), Math.sin(rad(angle))]
  body += arrow(bob[0] + 20, bob[1] + 6, bob[0] + 20 + tangent[0] * 42, bob[1] + 6 + tangent[1] * 42, p.accent, 2.2, 8)
  const period = Number.isFinite(length) && length > 0 ? 2 * Math.PI * Math.sqrt(length / g) : null
  body += foot(p, 272, period
    ? [`Period T = 2π sqrt(L/g) = ${fmt(period)} s`, `Frequency f = 1/T = ${fmt(1 / period)} Hz (g = ${fmt(g)} m/s²)`]
    : ['Period T = 2π sqrt(L/g), measured from the dashed equilibrium position'])
  return wrap(306, body)
}

// ---------------------------------------------------------------------------
// Lever / moments
// ---------------------------------------------------------------------------
export function lever(spec, p) {
  let load = num(spec.load ?? spec.loadForce)
  let effort = num(spec.effort ?? spec.effortForce)
  const dLoad = num(spec.loadDistance ?? spec.distanceLoad, 1)
  const dEffort = num(spec.effortDistance ?? spec.distanceEffort, 2)
  const unit = spec.unit || 'm'
  const forceUnit = spec.forceUnit || 'N'
  let solvedNote = ''
  if (!Number.isFinite(effort) && Number.isFinite(load)) {
    effort = (load * dLoad) / dEffort
    solvedNote = `Effort needed to balance = ${fmt(effort)} ${forceUnit}`
  }
  if (!Number.isFinite(load) && Number.isFinite(effort)) {
    load = (effort * dEffort) / dLoad
    solvedNote = `Load that balances = ${fmt(load)} ${forceUnit}`
  }
  const momentLoad = Number.isFinite(load) ? load * dLoad : null
  const momentEffort = Number.isFinite(effort) ? effort * dEffort : null
  const balanced = momentLoad != null && momentEffort != null
    && Math.abs(momentLoad - momentEffort) <= Math.max(1e-9, 0.005 * Math.max(momentLoad, momentEffort))
  const tilt = momentLoad != null && momentEffort != null && !balanced
    ? clamp(((momentLoad - momentEffort) / Math.max(momentLoad, momentEffort)) * 10, -9, 9)
    : 0
  const fx = 64 + 252 * (dLoad / (dLoad + dEffort))
  const fy = 168
  const beamY = (x) => fy - 26 + Math.tan(rad(tilt)) * (x - fx)
  const st = diagramStyle(p)
  let body = st.defs + titleSvg(spec, p, 'Lever and moments')
  body += `<polygon points="${r1(fx - 24)},${fy + 34} ${r1(fx + 24)},${fy + 34} ${r1(fx)},${fy - 22}" fill="${st.accent}" fill-opacity="0.85" stroke="${p.text}" stroke-width="1.8" stroke-linejoin="round" filter="${st.shadowSm}"/>`
  body += line(52, fy + 34, 328, fy + 34, p.text, 2.4)
  for (let x = 60; x <= 320; x += 16) body += line(x, fy + 34, x - 7, fy + 43, p.sub, 1.2)
  body += T(fx, fy + 58, 'Fulcrum', { size: 11.5, fill: p.sub })
  body += line(64, beamY(64), 316, beamY(316), p.text, 5)
  // Load box on the left, effort arrow on the right.
  body += `<rect x="66" y="${r1(beamY(88) - 46)}" width="46" height="42" rx="4" fill="${st.accentSoft}" stroke="${p.text}" stroke-width="1.8" filter="${st.shadowSm}"/><rect x="69" y="${r1(beamY(88) - 43)}" width="40" height="7" rx="3" fill="#ffffff" fill-opacity="0.45"/>`
  body += T(89, beamY(88) - 20, Number.isFinite(load) ? `${fmt(load)} ${forceUnit}` : 'Load', { size: 12.5, weight: 700, fill: p.text })
  body += T(89, beamY(88) - 58, 'Load', { size: 11.5, fill: p.sub })
  body += arrow(292, beamY(292) - 62, 292, beamY(292) - 6, p.accent, 2.6, 10)
  body += T(292, beamY(292) - 72, Number.isFinite(effort) ? `Effort ${fmt(effort)} ${forceUnit}` : 'Effort', { size: 12, weight: 600, fill: p.text })
  // Distance dimensions under the beam.
  const dimY = fy - 6
  body += line(88, dimY, fx, dimY, p.sub, 1.2) + line(88, dimY - 5, 88, dimY + 5, p.sub, 1.2) + line(fx, dimY - 5, fx, dimY + 5, p.sub, 1.2)
  body += line(fx, dimY, 292, dimY, p.sub, 1.2) + line(292, dimY - 5, 292, dimY + 5, p.sub, 1.2)
  body += T((88 + fx) / 2, dimY - 8, `${fmt(dLoad)} ${unit}`, { size: 12, weight: 600, fill: p.text })
  body += T((fx + 292) / 2, dimY - 8, `${fmt(dEffort)} ${unit}`, { size: 12, weight: 600, fill: p.text })
  const lines = momentLoad != null && momentEffort != null
    ? [`Anticlockwise moment = ${fmt(load)} × ${fmt(dLoad)} = ${fmt(momentLoad)} ${forceUnit}${unit}`,
      `Clockwise moment = ${fmt(effort)} × ${fmt(dEffort)} = ${fmt(momentEffort)} ${forceUnit}${unit} — ${balanced ? 'balanced' : momentLoad > momentEffort ? 'load side goes down' : 'effort side goes down'}`]
    : ['Moment = force × perpendicular distance from the fulcrum']
  if (solvedNote) lines.push(solvedNote)
  body += foot(p, 268, lines)
  return wrap(268 + lines.length * 17 + 12, body)
}

// ---------------------------------------------------------------------------
// Buoyancy / upthrust
// ---------------------------------------------------------------------------
export function buoyancy(spec, p) {
  const rhoObj = num(spec.objectDensity ?? spec.densityObject ?? spec.blockDensity)
  const rhoFluid = num(spec.fluidDensity ?? spec.densityFluid ?? spec.waterDensity, Number.isFinite(rhoObj) ? 1000 : NaN)
  let fraction = num(spec.submergedFraction ?? spec.submerged)
  if (Number.isFinite(fraction) && fraction > 1) fraction /= 100
  if (!Number.isFinite(fraction) && Number.isFinite(rhoObj) && Number.isFinite(rhoFluid)) fraction = rhoObj / rhoFluid
  if (!Number.isFinite(fraction)) fraction = 0.6
  const sinks = fraction >= 1
  const shown = clamp(fraction, 0.08, 1)
  const tank = { x0: 78, x1: 302, top: 92, bottom: 268, water: 132 }
  const blockW = 112
  const blockH = 84
  const blockX = 190 - blockW / 2
  const blockBottom = sinks ? tank.bottom - 2 : tank.water + shown * blockH
  const blockTop = blockBottom - blockH
  const st = diagramStyle(p)
  let body = st.defs + titleSvg(spec, p, 'Buoyancy and upthrust')
  body += `<rect x="${tank.x0}" y="${tank.water}" width="${tank.x1 - tank.x0}" height="${tank.bottom - tank.water}" fill="${st.water}"/>`
  body += `<path d="M ${tank.x0} ${tank.water} q 14 -6 28 0 t 28 0 t 28 0 t 28 0 t 28 0 t 28 0 t 28 0 t 28 0" fill="none" stroke="${p.accent}" stroke-width="1.8"/>`
  body += `<path d="M ${tank.x0 - 6} ${tank.top} L ${tank.x0} ${tank.bottom} L ${tank.x1} ${tank.bottom} L ${tank.x1 + 6} ${tank.top}" fill="none" stroke="${p.text}" stroke-width="2" stroke-linejoin="round"/>`
  body += `<rect x="${blockX}" y="${r1(blockTop)}" width="${blockW}" height="${blockH}" rx="4" fill="${st.neutral}" stroke="${p.text}" stroke-width="2" filter="${st.shadowSm}"/><rect x="${blockX + 4}" y="${r1(blockTop + 4)}" width="${blockW - 8}" height="9" rx="4" fill="#ffffff" fill-opacity="0.4"/>`
  if (Number.isFinite(rhoObj)) body += T(190, blockTop + 22, `${fmt(rhoObj)} kg/m³`, { size: 12, weight: 700, fill: p.text })
  if (!Number.isFinite(rhoObj)) body += T(190, blockTop + 26, 'Block', { size: 11.5, fill: p.text })
  const weightLen = sinks ? 58 : 46
  body += arrow(158, blockTop + blockH / 2, 158, blockTop + blockH / 2 + weightLen, p.text, 2.6, 10)
  body += T(158, blockTop + blockH / 2 + weightLen + 18, 'Weight', { size: 11.5, weight: 600, fill: p.text })
  body += arrow(222, blockBottom - 4, 222, blockBottom - 4 - (sinks ? 40 : 46), p.accent, 2.6, 10)
  body += T(blockX + blockW + 6, blockBottom - 24, 'Upthrust', { size: 11.5, weight: 600, fill: p.accent, anchor: 'start' })
  body += T(tank.x1 - 8, tank.bottom - 12, Number.isFinite(rhoFluid) ? `${spec.fluid || 'Water'} ${fmt(rhoFluid)} kg/m³` : (spec.fluid || 'Water'),
    { size: 11.5, anchor: 'end', fill: p.sub })
  const lines = sinks
    ? [`The block sinks: its density is greater than the fluid's`,
      Number.isFinite(rhoObj) && Number.isFinite(rhoFluid) ? `${fmt(rhoObj)} kg/m³ > ${fmt(rhoFluid)} kg/m³, so weight > upthrust` : 'Weight is greater than the upthrust']
    : [`${fmt(shown * 100)}% submerged — upthrust balances the weight`,
      Number.isFinite(rhoObj) && Number.isFinite(rhoFluid)
        ? `Fraction submerged = ${fmt(rhoObj)}/${fmt(rhoFluid)} = ${fmt(fraction)}`
        : 'Upthrust = weight of fluid displaced (Archimedes)']
  body += foot(p, 296, lines)
  return wrap(330, body)
}

// ---------------------------------------------------------------------------
// Logic gates with computed truth table
// ---------------------------------------------------------------------------
export const LOGIC_GATES = ['AND', 'OR', 'NOT', 'NAND', 'NOR', 'XOR', 'XNOR']
export function logicOutput(gate, inputs) {
  const g = String(gate || 'AND').toUpperCase()
  const vals = inputs.map(Boolean)
  switch (g) {
    case 'AND': return vals.every(Boolean)
    case 'NAND': return !vals.every(Boolean)
    case 'OR': return vals.some(Boolean)
    case 'NOR': return !vals.some(Boolean)
    case 'XOR': return vals.filter(Boolean).length % 2 === 1
    case 'XNOR': return vals.filter(Boolean).length % 2 === 0
    case 'NOT': return !vals[0]
    default: throw new Error(`unknown logic gate ${gate}`)
  }
}

export function logicGate(spec, p) {
  const gate = String(spec.gate || spec.kind || 'AND').toUpperCase()
  if (!LOGIC_GATES.includes(gate)) throw new Error(`unknown logic gate ${gate}`)
  const inputLabels = (Array.isArray(spec.inputs) && spec.inputs.length ? spec.inputs : gate === 'NOT' ? ['A'] : ['A', 'B'])
    .slice(0, gate === 'NOT' ? 1 : 3).map((v) => trunc(v, 6))
  const outputLabel = trunc(spec.output || 'Q', 6)
  const n = inputLabels.length
  const gy = 118
  const gh = 84
  const gx = 158
  const gw = 74
  const st = diagramStyle(p)
  let body = st.defs + titleSvg(spec, p, `${gate} gate`)
  const inputYs = n === 1 ? [gy + gh / 2] : inputLabels.map((_, i) => gy + 18 + (i * (gh - 36)) / (n - 1))
  inputYs.forEach((y, i) => {
    body += line(84, y, gx + (gate === 'OR' || gate === 'NOR' || gate === 'XOR' || gate === 'XNOR' ? 10 : 0), y, p.text, 2)
    body += T(72, y + 5, inputLabels[i], { size: 14, weight: 700, fill: p.text })
  })
  const bubble = ['NOT', 'NAND', 'NOR', 'XNOR'].includes(gate)
  const outX = gx + gw + (bubble ? 16 : 0)
  if (gate === 'AND' || gate === 'NAND') {
    body += `<path d="M ${gx} ${gy} L ${gx + gw - gh / 2} ${gy} A ${gh / 2} ${gh / 2} 0 0 1 ${gx + gw - gh / 2} ${gy + gh} L ${gx} ${gy + gh} Z" fill="${st.accentSoft}" stroke="${p.text}" stroke-width="2.2" filter="${st.shadowSm}"/>`
  } else if (gate === 'NOT') {
    body += `<polygon points="${gx},${gy} ${gx},${gy + gh} ${gx + gw},${gy + gh / 2}" fill="${st.accentSoft}" stroke="${p.text}" stroke-width="2.2" filter="${st.shadowSm}" stroke-linejoin="round"/>`
  } else {
    body += `<path d="M ${gx} ${gy} Q ${gx + 22} ${gy + gh / 2} ${gx} ${gy + gh} Q ${gx + gw * 0.72} ${gy + gh} ${gx + gw} ${gy + gh / 2} Q ${gx + gw * 0.72} ${gy} ${gx} ${gy} Z" fill="${st.accentSoft}" stroke="${p.text}" stroke-width="2.2" filter="${st.shadowSm}" stroke-linejoin="round"/>`
    if (gate === 'XOR' || gate === 'XNOR') {
      body += `<path d="M ${gx - 12} ${gy} Q ${gx + 10} ${gy + gh / 2} ${gx - 12} ${gy + gh}" fill="none" stroke="${p.text}" stroke-width="2.2"/>`
    }
  }
  if (bubble) body += `<circle cx="${gx + gw + 8}" cy="${gy + gh / 2}" r="8" fill="${st.sphereNeutral}" stroke="${p.text}" stroke-width="2.2"/>`
  body += line(outX, gy + gh / 2, 300, gy + gh / 2, p.text, 2)
  body += T(314, gy + gh / 2 + 5, outputLabel, { size: 14, weight: 700, fill: p.text })
  body += T(gx + gw / 2 - 4, gy + gh + 24, gate, { size: 13, weight: 700, fill: p.accent })

  // Truth table, computed row by row.
  const rows = 2 ** n
  const colW = 58
  const tableW = colW * (n + 1)
  const tx = (W - tableW) / 2
  const ty = gy + gh + 44
  const rowH = 25
  body += `<rect x="${tx}" y="${ty}" width="${tableW}" height="${rowH * (rows + 1)}" fill="none" stroke="${p.sub}" stroke-width="1.4"/>`
  body += `<rect x="${tx}" y="${ty}" width="${tableW}" height="${rowH}" fill="${st.accentSoft}"/>`
  for (let c = 1; c <= n; c++) body += line(tx + c * colW, ty, tx + c * colW, ty + rowH * (rows + 1), p.sub, 1)
  for (let r = 1; r <= rows; r++) body += line(tx, ty + r * rowH, tx + tableW, ty + r * rowH, p.sub, 1)
  ;[...inputLabels, outputLabel].forEach((label, c) => {
    body += T(tx + c * colW + colW / 2, ty + 17, label, { size: 13, weight: 700, fill: p.text })
  })
  for (let r = 0; r < rows; r++) {
    const inputs = inputLabels.map((_, i) => Boolean((r >> (n - 1 - i)) & 1))
    const out = logicOutput(gate, inputs)
    ;[...inputs, out].forEach((v, c) => {
      body += T(tx + c * colW + colW / 2, ty + (r + 1) * rowH + 17, v ? '1' : '0',
        { size: 13, weight: c === n ? 700 : 400, fill: c === n ? p.accent : p.text })
    })
  }
  return wrap(ty + rowH * (rows + 1) + 18, body)
}
