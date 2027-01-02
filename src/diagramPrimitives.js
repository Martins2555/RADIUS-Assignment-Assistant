// Parametric diagram primitives (Phase 1): timeline, cycle, hierarchy,
// geometry, Venn and Punnett. The model supplies only labels and values;
// all layout is deterministic code, so nothing can overlap the canvas edge
// or drift out of alignment the way free-form sketch/SVG coordinates do.
// Every renderer validates its spec and throws on a bad one, which the
// drawing pipeline turns into a fallback/retry instead of a broken picture.
// Labels are truncated and clamped to the canvas as a final sanity net.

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
// Word-wrap a label to at most `lines` lines of about `max` characters.
function wrapLabel(s, max, lines = 2) {
  const words = String(s ?? '').trim().split(/\s+/).filter(Boolean)
  const out = []
  let cur = ''
  for (const word of words) {
    if (cur && (cur + ' ' + word).length > max) { out.push(cur); cur = word } else cur = cur ? cur + ' ' + word : word
    if (out.length === lines) break
  }
  if (out.length < lines && cur) out.push(cur)
  if (!out.length) out.push('')
  if (out.length === lines) out[lines - 1] = trunc(out[lines - 1], max)
  return out
}
function T(x, y, label, { size = 12, anchor = 'middle', weight = 400, fill, italic } = {}) {
  const cx = clamp(x, 4, W - 4)
  return `<text x="${r1(cx)}" y="${r1(y)}" text-anchor="${anchor}" font-size="${size}" font-weight="${weight}"${italic ? ' font-style="italic"' : ''} fill="${fill}" font-family="${FONT}">${esc(label)}</text>`
}
function textBlock(x, y, label, { size = 11.5, max = 18, lines = 2, fill, weight = 400, lineHeight = 14 } = {}) {
  return wrapLabel(label, max, lines).map((l, i) => T(x, y + i * lineHeight, l, { size, fill, weight })).join('')
}
const line = (x1, y1, x2, y2, stroke, w = 1.5, dash) =>
  `<line x1="${r1(x1)}" y1="${r1(y1)}" x2="${r1(x2)}" y2="${r1(y2)}" stroke="${stroke}" stroke-width="${w}" stroke-linecap="round"${dash ? ` stroke-dasharray="${dash}"` : ''}/>`
function arrow(x1, y1, x2, y2, color, w = 2, head = 8) {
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
const titleSvg = (spec, p, y = 20) => (spec.title ? T(W / 2, y, trunc(spec.title, 52), { size: 14, weight: 700, fill: p.text }) : '')
const asArray = (v) => (Array.isArray(v) ? v : [])

// ---------------------------------------------------------------------------
// Timeline: { title, events: [{ date, label, detail? } | [date, label]] }
// ---------------------------------------------------------------------------
export function timeline(spec, p) {
  let events = asArray(spec.events || spec.items).map((e) => {
    if (Array.isArray(e)) return { date: String(e[0] ?? ''), label: String(e[1] ?? '') }
    return { date: String(e?.date ?? e?.when ?? e?.year ?? ''), label: String(e?.label ?? e?.text ?? e?.event ?? ''), detail: e?.detail }
  }).filter((e) => e.date || e.label)
  if (events.length < 2) throw new Error('timeline needs at least 2 events')
  events = events.slice(0, 10)
  // Sort when every date carries a plain year, so the axis is chronological
  // even if the model listed events out of order.
  const year = (e) => { const m = /(-?\d{3,4})/.exec(e.date); return m ? Number(m[1]) : null }
  if (events.every((e) => year(e) != null)) events = [...events].sort((a, b) => year(a) - year(b))

  const top = spec.title ? 44 : 16
  const axisY = top + 64
  const H = axisY + 84
  const x0 = 34
  const x1 = W - 34
  let body = titleSvg(spec, p)
  body += arrow(x0 - 12, axisY, x1 + 14, axisY, p.text, 2)
  events.forEach((e, i) => {
    const x = events.length === 1 ? W / 2 : x0 + (i * (x1 - x0)) / (events.length - 1)
    const above = i % 2 === 0
    const labelX = clamp(x, 52, W - 52)
    body += `<circle cx="${r1(x)}" cy="${axisY}" r="5" fill="${p.accent}"/>`
    body += line(x, axisY, x, axisY + (above ? -18 : 18), p.sub, 1.2)
    if (above) {
      body += textBlock(labelX, axisY - 52, e.label, { fill: p.text, max: 16 })
      body += T(labelX, axisY - 24, trunc(e.date, 18), { size: 12, weight: 700, fill: p.accent })
    } else {
      body += T(labelX, axisY + 34, trunc(e.date, 18), { size: 12, weight: 700, fill: p.accent })
      body += textBlock(labelX, axisY + 50, e.label, { fill: p.text, max: 16 })
    }
  })
  return wrap(H, body)
}

// ---------------------------------------------------------------------------
// Cycle: { title, steps: [label | { label, detail? }] } (3-8 steps)
// ---------------------------------------------------------------------------
export function cycleDiagram(spec, p) {
  const steps = asArray(spec.steps || spec.stages).map((s) =>
    typeof s === 'string' ? { label: s } : { label: String(s?.label ?? s?.text ?? ''), detail: s?.detail }
  ).filter((s) => s.label)
  if (steps.length < 3) throw new Error('cycle needs at least 3 steps')
  const list = steps.slice(0, 8)
  const top = spec.title ? 34 : 8
  const cx = W / 2
  const cy = top + 128
  const R = 92
  const H = cy + R + 52
  let body = titleSvg(spec, p)
  // Ring arcs with arrowheads between neighbouring steps.
  list.forEach((s, i) => {
    const a0 = -Math.PI / 2 + (i * 2 * Math.PI) / list.length
    const a1 = -Math.PI / 2 + ((i + 1) * 2 * Math.PI) / list.length
    const gap = 0.32
    const sx = cx + R * Math.cos(a0 + gap)
    const sy = cy + R * Math.sin(a0 + gap)
    const ex = cx + R * Math.cos(a1 - gap)
    const ey = cy + R * Math.sin(a1 - gap)
    body += `<path d="M ${r1(sx)} ${r1(sy)} A ${R} ${R} 0 0 1 ${r1(ex)} ${r1(ey)}" fill="none" stroke="${p.sub}" stroke-width="2"/>`
    const tx = -Math.sin(a1 - gap)
    const ty = Math.cos(a1 - gap)
    body += arrow(ex - tx * 2, ey - ty * 2, ex + tx * 7, ey + ty * 7, p.sub, 2, 8)
  })
  list.forEach((s, i) => {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / list.length
    const x = cx + R * Math.cos(a)
    const y = cy + R * Math.sin(a)
    body += `<circle cx="${r1(x)}" cy="${r1(y)}" r="13" fill="${p.accent}"/>`
    body += T(x, y + 4.5, String(i + 1), { size: 12, weight: 700, fill: p.bg })
    const lx = clamp(cx + (R + 34) * Math.cos(a), 56, W - 56)
    const ly = cy + (R + 30) * Math.sin(a)
    body += textBlock(lx, ly, s.label, { fill: p.text, max: 15, weight: 600 })
  })
  if (spec.center) body += textBlock(cx, cy - 4, spec.center, { fill: p.sub, max: 16 })
  return wrap(H, body)
}

// ---------------------------------------------------------------------------
// Hierarchy / tree: { title, root: { label, children: [...] } }
// ---------------------------------------------------------------------------
export function hierarchy(spec, p) {
  let root = spec.root || spec.tree
  if (!root && Array.isArray(spec.nodes)) {
    // Flat form: [{ id, label, parent }] — build the tree, root is parentless.
    const byId = new Map(spec.nodes.map((n) => [String(n.id ?? n.label), { label: String(n.label ?? n.id ?? ''), children: [] }]))
    let found = null
    for (const n of spec.nodes) {
      const node = byId.get(String(n.id ?? n.label))
      if (n.parent != null && byId.has(String(n.parent))) byId.get(String(n.parent)).children.push(node)
      else if (!found) found = node
    }
    root = found
  }
  if (!root || typeof root !== 'object') throw new Error('hierarchy needs a root')
  const norm = (n, depth) => {
    if (depth > 5) return null
    const label = String(n?.label ?? n?.text ?? n?.name ?? '')
    if (!label) return null
    const children = asArray(n.children).map((c) => norm(c, depth + 1)).filter(Boolean).slice(0, 8)
    return { label, children }
  }
  const tree = norm(root, 0)
  if (!tree) throw new Error('hierarchy root needs a label')
  let count = 0
  const measure = (n) => { count++; n.leaves = n.children.length ? n.children.reduce((s, c) => s + measure(c), 0) : 1; return n.leaves }
  measure(tree)
  if (count > 31) throw new Error('hierarchy too large')
  const depthOf = (n) => (n.children.length ? 1 + Math.max(...n.children.map(depthOf)) : 0)
  const depth = depthOf(tree)
  const top = spec.title ? 44 : 18
  const rowH = 56
  const H = top + depth * rowH + 44
  const slotW = (W - 24) / tree.leaves
  let body = titleSvg(spec, p)
  const place = (n, left, level) => {
    n.x = left + (n.leaves * slotW) / 2
    n.y = top + level * rowH
    let cur = left
    for (const c of n.children) { place(c, cur, level + 1); cur += c.leaves * slotW }
  }
  place(tree, 12, 0)
  const draw = (n, level) => {
    for (const c of n.children) {
      const midY = n.y + 16 + (c.y - 16 - (n.y + 16)) / 2
      body += `<path d="M ${r1(n.x)} ${r1(n.y + 16)} V ${r1(midY)} H ${r1(c.x)} V ${r1(c.y - 16)}" fill="none" stroke="${p.sub}" stroke-width="1.4"/>`
      draw(c, level + 1)
    }
    const bw = clamp(Math.max(...wrapLabel(n.label, 14, 2).map((l) => l.length)) * 6.4 + 14, 44, Math.max(48, slotW - 4))
    const bx = clamp(n.x - bw / 2, 4, W - bw - 4)
    body += `<rect x="${r1(bx)}" y="${r1(n.y - 16)}" width="${r1(bw)}" height="32" rx="7" fill="${level === 0 ? p.accent : 'none'}" stroke="${level === 0 ? p.accent : p.sub}" stroke-width="1.4"/>`
    const lines = wrapLabel(n.label, Math.max(6, Math.floor(bw / 6.4)), 2)
    lines.forEach((l, i) => {
      body += T(bx + bw / 2, n.y + (lines.length === 1 ? 4 : i * 13 - 2), l, { size: 11, weight: level === 0 ? 700 : 500, fill: level === 0 ? p.bg : p.text })
    })
  }
  draw(tree, 0)
  return wrap(H, body)
}

// ---------------------------------------------------------------------------
// Geometry: { title, points: {A:[x,y]}, segments: [[A,B,label?]],
//             angles: [{at,from,to,label}], circles: [{center,r,label}],
//             bearings: [{from,to,label?}] }
// Coordinates are real, y upward; the drawing fits them to the canvas.
// ---------------------------------------------------------------------------
export function geometry(spec, p) {
  const points = {}
  for (const [name, v] of Object.entries(spec.points || {})) {
    if (Array.isArray(v) && Number.isFinite(num(v[0])) && Number.isFinite(num(v[1]))) points[name] = [num(v[0]), num(v[1])]
  }
  const names = Object.keys(points)
  if (names.length < 2) throw new Error('geometry needs at least 2 points')
  const segments = asArray(spec.segments || spec.lines).filter((s) => Array.isArray(s) && points[s[0]] && points[s[1]])
  const circles = asArray(spec.circles).filter((c) => c && points[c.center] && num(c.r) > 0)
  const angles = asArray(spec.angles).filter((a) => a && points[a.at] && points[a.from] && points[a.to])
  const bearings = asArray(spec.bearings).filter((b) => b && points[b.from] && points[b.to])
  if (!segments.length && !circles.length && !angles.length && !bearings.length) throw new Error('geometry needs segments, circles, angles or bearings')

  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity
  for (const [x, y] of Object.values(points)) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y) }
  for (const c of circles) {
    const [x, y] = points[c.center]
    minX = Math.min(minX, x - c.r); maxX = Math.max(maxX, x + c.r); minY = Math.min(minY, y - c.r); maxY = Math.max(maxY, y + c.r)
  }
  const top = spec.title ? 40 : 16
  const plotH = 252
  const H = top + plotH + 22
  const spanX = Math.max(maxX - minX, 1e-6)
  const spanY = Math.max(maxY - minY, 1e-6)
  const scale = Math.min((W - 76) / spanX, plotH / spanY)
  const ox = W / 2 - ((minX + maxX) / 2) * scale
  const oy = top + plotH / 2 + ((minY + maxY) / 2) * scale
  const X = (pt) => ox + pt[0] * scale
  const Y = (pt) => oy - pt[1] * scale
  let body = titleSvg(spec, p)

  for (const c of circles) {
    body += `<circle cx="${r1(X(points[c.center]))}" cy="${r1(Y(points[c.center]))}" r="${r1(c.r * scale)}" fill="none" stroke="${p.text}" stroke-width="1.8"/>`
    if (c.label) body += T(X(points[c.center]), Y(points[c.center]) - c.r * scale - 6, trunc(c.label, 24), { size: 11.5, fill: p.sub })
  }
  for (const s of segments) {
    const a = points[s[0]]
    const b = points[s[1]]
    body += line(X(a), Y(a), X(b), Y(b), p.text, 1.9)
    const label = typeof s[2] === 'string' ? s[2] : null
    if (label) body += T((X(a) + X(b)) / 2, (Y(a) + Y(b)) / 2 - 7, trunc(label, 20), { size: 11.5, fill: p.accent, weight: 600 })
  }
  for (const a of angles) {
    const at = points[a.at]
    const v1 = [points[a.from][0] - at[0], points[a.from][1] - at[1]]
    const v2 = [points[a.to][0] - at[0], points[a.to][1] - at[1]]
    const a1 = Math.atan2(v1[1], v1[0])
    let a2 = Math.atan2(v2[1], v2[0])
    let sweep = a2 - a1
    while (sweep > Math.PI) sweep -= 2 * Math.PI
    while (sweep < -Math.PI) sweep += 2 * Math.PI
    const deg = Math.abs(sweep) * 180 / Math.PI
    const R = 26
    const steps = 24
    let d = ''
    for (let i = 0; i <= steps; i++) {
      const t = a1 + (sweep * i) / steps
      d += `${i ? 'L' : 'M'} ${r1(X(at) + R * Math.cos(t))} ${r1(Y(at) - R * Math.sin(t))} `
    }
    body += `<path d="${d}" fill="none" stroke="${p.accent}" stroke-width="1.6"/>`
    const mid = a1 + sweep / 2
    body += T(X(at) + (R + 16) * Math.cos(mid), Y(at) - (R + 16) * Math.sin(mid) + 4, trunc(a.label || `${fmt(deg)}°`, 16), { size: 11.5, fill: p.accent, weight: 600 })
  }
  for (const b of bearings) {
    const from = points[b.from]
    const to = points[b.to]
    const dx = to[0] - from[0]
    const dy = to[1] - from[1]
    const bearing = ((Math.atan2(dx, dy) * 180 / Math.PI) + 360) % 360
    const northLen = Math.max(34, Math.hypot(dx, dy) * scale * 0.55)
    body += line(X(from), Y(from), X(from), Y(from) - northLen, p.sub, 1.4, '5 4')
    body += T(X(from), Y(from) - northLen - 6, 'N', { size: 12, weight: 700, fill: p.sub })
    body += arrow(X(from), Y(from), X(to), Y(to), p.accent, 2)
    const R = 30
    const steps = 24
    let d = ''
    for (let i = 0; i <= steps; i++) {
      const t = (bearing * Math.PI / 180) * (i / steps)
      d += `${i ? 'L' : 'M'} ${r1(X(from) + R * Math.sin(t))} ${r1(Y(from) - R * Math.cos(t))} `
    }
    body += `<path d="${d}" fill="none" stroke="${p.accent}" stroke-width="1.6"/>`
    body += T(X(from) + 40 * Math.sin(bearing * Math.PI / 360), Y(from) - 40 * Math.cos(bearing * Math.PI / 360) + 4,
      trunc(b.label || `${String(Math.round(bearing)).padStart(3, '0')}°`, 16), { size: 11.5, fill: p.accent, weight: 600 })
  }
  for (const name of names) {
    const pt = points[name]
    body += `<circle cx="${r1(X(pt))}" cy="${r1(Y(pt))}" r="3.6" fill="${p.text}"/>`
    body += T(X(pt) + 9, Y(pt) - 8, trunc(name, 8), { size: 12.5, weight: 700, fill: p.text, anchor: 'start' })
  }
  return wrap(H, body)
}

// ---------------------------------------------------------------------------
// Venn: { title, sets: [{ label, only: [...] }], overlap: [...],
//         pairwise: { ab, ac, bc }, center: [...] }  (2 or 3 sets)
// ---------------------------------------------------------------------------
export function venn(spec, p) {
  const sets = asArray(spec.sets).slice(0, 3)
  if (sets.length < 2) throw new Error('venn needs 2 or 3 sets')
  const items = (v) => asArray(v).map((x) => trunc(x, 16)).slice(0, 4)
  const only = sets.map((s) => items(s.only || s.items))
  const top = spec.title ? 40 : 14
  const H = top + 238
  let body = titleSvg(spec, p)
  const regionText = (x, y, list, fill = p.text) => list.map((t, i) => T(x, y + i * 15, t, { size: 11.5, fill })).join('')
  if (sets.length === 2) {
    const cy = top + 118
    body += `<circle cx="148" cy="${cy}" r="92" fill="${p.accent}" fill-opacity="0.14" stroke="${p.accent}" stroke-width="1.8"/>`
    body += `<circle cx="232" cy="${cy}" r="92" fill="${p.sub}" fill-opacity="0.14" stroke="${p.sub}" stroke-width="1.8"/>`
    body += T(104, top + 16, trunc(sets[0].label || 'A', 20), { size: 13, weight: 700, fill: p.accent })
    body += T(276, top + 16, trunc(sets[1].label || 'B', 20), { size: 13, weight: 700, fill: p.sub })
    body += regionText(108, cy - (only[0].length - 1) * 7.5, only[0])
    body += regionText(272, cy - (only[1].length - 1) * 7.5, only[1])
    const overlap = items(spec.overlap || spec.intersection || spec.both)
    body += regionText(190, cy - (overlap.length - 1) * 7.5, overlap)
  } else {
    const cy = top + 112
    const centers = [[150, cy - 34], [230, cy - 34], [190, cy + 38]]
    const cols = [p.accent, p.sub, p.text]
    centers.forEach(([cx, cyy], i) => {
      body += `<circle cx="${cx}" cy="${cyy}" r="84" fill="${cols[i]}" fill-opacity="0.12" stroke="${cols[i]}" stroke-width="1.8"/>`
    })
    body += T(92, top + 14, trunc(sets[0].label || 'A', 18), { size: 13, weight: 700, fill: p.accent })
    body += T(288, top + 14, trunc(sets[1].label || 'B', 18), { size: 13, weight: 700, fill: p.sub })
    body += T(190, H - 8, trunc(sets[2].label || 'C', 18), { size: 13, weight: 700, fill: p.text })
    body += regionText(112, cy - 58, only[0].slice(0, 3))
    body += regionText(268, cy - 58, only[1].slice(0, 3))
    body += regionText(190, cy + 86, only[2].slice(0, 3))
    const pw = spec.pairwise || {}
    body += regionText(190, cy - 62, items(pw.ab).slice(0, 2))
    body += regionText(138, cy + 34, items(pw.ac).slice(0, 2))
    body += regionText(242, cy + 34, items(pw.bc).slice(0, 2))
    body += regionText(190, cy - 6, items(spec.center || spec.overlap).slice(0, 3))
  }
  return wrap(H, body)
}

// ---------------------------------------------------------------------------
// Punnett: { title, parents: ["Aa", "aa"] } or { parent1, parent2 };
// explicit gametes via { rows: [...], cols: [...] } also accepted.
// Genotypes and ratios are worked out in code, never by the model.
// ---------------------------------------------------------------------------
export function gametesOf(genotype) {
  const g = String(genotype || '').trim()
  if (!/^[A-Za-z]{2}$/.test(g) && !/^[A-Za-z]{4}$/.test(g)) return null
  const genes = []
  for (let i = 0; i < g.length; i += 2) {
    if (g[i].toLowerCase() !== g[i + 1].toLowerCase()) return null
    genes.push([g[i], g[i + 1]])
  }
  let out = ['']
  for (const [a, b] of genes) out = out.flatMap((prefix) => [prefix + a, prefix + b])
  return [...new Set(out)]
}
function combineGametes(a, b) {
  let out = ''
  for (let i = 0; i < a.length; i++) {
    const pair = [a[i], b[i]].sort((x, y) => (x === x.toUpperCase() ? 0 : 1) - (y === y.toUpperCase() ? 0 : 1))
    out += pair.join('')
  }
  return out
}
export function punnett(spec, p) {
  let rows = asArray(spec.rows).map(String)
  let cols = asArray(spec.cols || spec.columns).map(String)
  const parents = asArray(spec.parents).length === 2 ? spec.parents : [spec.parent1, spec.parent2]
  if (!rows.length || !cols.length) {
    const g1 = gametesOf(parents[0])
    const g2 = gametesOf(parents[1])
    if (!g1 || !g2 || g1[0].length !== g2[0].length) throw new Error('punnett needs two parent genotypes like "Aa" x "aa"')
    // Keep duplicates for the classic 2x2 layout of a heterozygote cross.
    const expand = (g, genotype) => (String(genotype).length === 2 && g.length === 2 ? g : g.length === 1 ? [g[0], g[0]] : g)
    rows = expand(g1, parents[0])
    cols = expand(g2, parents[1])
    if (rows.length === 1) rows = [rows[0], rows[0]]
    if (cols.length === 1) cols = [cols[0], cols[0]]
  }
  if (rows.length > 4 || cols.length > 4 || rows.some((r) => r.length !== cols[0].length)) throw new Error('punnett gametes do not match')
  const n = rows.length
  const m = cols.length
  const top = spec.title ? 46 : 22
  const gridW = Math.min(280, 64 * m)
  const cell = gridW / m
  const x0 = (W - gridW) / 2 + 14
  const y0 = top + 26
  const H = y0 + cell * n + 76
  let body = titleSvg(spec, p)
  const parentLabel = parents[0] && parents[1] ? `${parents[0]} × ${parents[1]}` : ''
  if (parentLabel) body += T(W / 2, top + 2, trunc(spec.trait ? `${spec.trait}: ${parentLabel}` : parentLabel, 44), { size: 12.5, weight: 600, fill: p.sub })
  cols.forEach((c, j) => { body += T(x0 + cell * (j + 0.5), y0 - 9, c, { size: 13, weight: 700, fill: p.accent }) })
  const counts = new Map()
  rows.forEach((r, i) => {
    body += T(x0 - 16, y0 + cell * (i + 0.5) + 4.5, r, { size: 13, weight: 700, fill: p.accent })
    cols.forEach((c, j) => {
      const genotype = combineGametes(r, c)
      counts.set(genotype, (counts.get(genotype) || 0) + 1)
      const dominant = /[A-Z]/.test(genotype)
      body += `<rect x="${r1(x0 + cell * j)}" y="${r1(y0 + cell * i)}" width="${r1(cell)}" height="${r1(cell)}" fill="${dominant ? p.accent : p.sub}" fill-opacity="${dominant ? 0.13 : 0.08}" stroke="${p.sub}" stroke-width="1.2"/>`
      body += T(x0 + cell * (j + 0.5), y0 + cell * (i + 0.5) + 5, genotype, { size: cell > 56 ? 15 : 13, weight: 600, fill: p.text })
    })
  })
  const total = n * m
  const summary = [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([g, c]) => `${c} ${g}`).join(' : ')
  body += textBlock(W / 2, y0 + cell * n + 26, `Offspring genotypes: ${summary} (of ${total})`, { size: 12, max: 54, lines: 2, fill: p.text })
  if (rows[0].length === 1) {
    const dom = [...counts.entries()].filter(([g]) => /[A-Z]/.test(g)).reduce((s, [, c]) => s + c, 0)
    body += T(W / 2, y0 + cell * n + 62, `Dominant phenotype ${dom}/${total} · recessive ${total - dom}/${total}`, { size: 11.5, fill: p.sub })
  }
  return wrap(H, body)
}

// ---------------------------------------------------------------------------
// Chart presets: histogram, population pyramid, supply/demand and PPC.
// Standalone renderers (not the graph engine): these have fixed shapes with
// computed intersections/shading, which a free curve spec cannot guarantee.
// ---------------------------------------------------------------------------
function niceCeil(v) {
  if (!(v > 0)) return 1
  const pow = 10 ** Math.floor(Math.log10(v))
  for (const m of [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (v <= m * pow) return m * pow
  return 10 * pow
}
function axes(p, { x0, y0, x1, y1, xlabel, ylabel }) {
  let body = arrow(x0, y0, x1 + 8, y0, p.text, 1.8)
  body += arrow(x0, y0, x0, y1 - 8, p.text, 1.8)
  if (xlabel) body += T((x0 + x1) / 2, y0 + 30, trunc(xlabel, 36), { size: 12, fill: p.text })
  if (ylabel) body += `<text x="16" y="${r1((y0 + y1) / 2)}" text-anchor="middle" font-size="12" fill="${p.text}" font-family="${FONT}" transform="rotate(-90 16 ${r1((y0 + y1) / 2)})">${esc(trunc(ylabel, 30))}</text>`
  return body
}

// Histogram: { title, xlabel, ylabel, bins: [{ label | from,to, value }] }
export function histogram(spec, p) {
  const bins = asArray(spec.bins || spec.classes).map((b) => {
    if (Array.isArray(b)) return { label: String(b[0] ?? ''), value: num(b[1]) }
    const label = b?.label ?? (b?.from != null && b?.to != null ? `${b.from}–${b.to}` : '')
    return { label: String(label), value: num(b?.value ?? b?.frequency ?? b?.count) }
  }).filter((b) => Number.isFinite(b.value) && b.value >= 0)
  if (bins.length < 2) throw new Error('histogram needs at least 2 bins')
  const list = bins.slice(0, 14)
  const top = spec.title ? 46 : 22
  const x0 = 52
  const x1 = W - 26
  const y0 = top + 196
  const y1 = top + 8
  const H = y0 + 52
  const maxV = niceCeil(Math.max(...list.map((b) => b.value)))
  let body = titleSvg(spec, p)
  for (let i = 0; i <= 4; i++) {
    const v = (maxV * i) / 4
    const y = y0 - ((y0 - y1) * i) / 4
    body += line(x0, y, x1, y, p.grid, 1)
    body += T(x0 - 7, y + 4, fmt(v), { size: 10.5, fill: p.sub, anchor: 'end' })
  }
  const bw = (x1 - x0) / list.length
  list.forEach((b, i) => {
    const h = ((y0 - y1) * b.value) / maxV
    body += `<rect x="${r1(x0 + i * bw + 1)}" y="${r1(y0 - h)}" width="${r1(bw - 2)}" height="${r1(h)}" fill="${p.accent}" fill-opacity="0.75" stroke="${p.accent}" stroke-width="1.2"/>`
    body += T(x0 + (i + 0.5) * bw, y0 - h - 6, fmt(b.value), { size: 11, weight: 600, fill: p.text })
    const rotate = list.length > 7 || b.label.length > 7
    body += rotate
      ? `<text x="${r1(x0 + (i + 0.5) * bw)}" y="${y0 + 14}" text-anchor="end" font-size="10.5" fill="${p.sub}" font-family="${FONT}" transform="rotate(-32 ${r1(x0 + (i + 0.5) * bw)} ${y0 + 14})">${esc(trunc(b.label, 14))}</text>`
      : T(x0 + (i + 0.5) * bw, y0 + 16, trunc(b.label, 12), { size: 10.5, fill: p.sub })
  })
  body += axes(p, { x0, y0, x1, y1, xlabel: spec.xlabel, ylabel: spec.ylabel || 'Frequency' })
  return wrap(H, body)
}

// Population pyramid: { title, unit, groups: [{ label, male, female }] }
// Groups are youngest first; youngest sits at the bottom, as is conventional.
export function populationPyramid(spec, p) {
  const groups = asArray(spec.groups || spec.cohorts).map((g) => ({
    label: String(g?.label ?? g?.age ?? ''),
    male: num(g?.male ?? g?.males ?? g?.men),
    female: num(g?.female ?? g?.females ?? g?.women),
  })).filter((g) => g.label && Number.isFinite(g.male) && Number.isFinite(g.female) && g.male >= 0 && g.female >= 0)
  if (groups.length < 2) throw new Error('population pyramid needs at least 2 age groups')
  const list = groups.slice(0, 12)
  const top = spec.title ? 52 : 28
  const cx = W / 2
  const half = 118
  const rowH = Math.min(30, Math.max(19, 230 / list.length))
  const yTop = top + 10
  const H = yTop + rowH * list.length + 34
  const maxV = niceCeil(Math.max(...list.flatMap((g) => [g.male, g.female])))
  let body = titleSvg(spec, p)
  body += T(cx - half / 2, top, trunc(spec.maleLabel || 'Male', 18), { size: 12, weight: 700, fill: p.accent })
  body += T(cx + half / 2, top, trunc(spec.femaleLabel || 'Female', 18), { size: 12, weight: 700, fill: p.sub })
  ;[...list].reverse().forEach((g, i) => {
    const y = yTop + i * rowH
    const mw = (half * g.male) / maxV
    const fw = (half * g.female) / maxV
    body += `<rect x="${r1(cx - 34 - mw)}" y="${r1(y + 2)}" width="${r1(mw)}" height="${r1(rowH - 5)}" fill="${p.accent}" fill-opacity="0.8"/>`
    body += `<rect x="${cx + 34}" y="${r1(y + 2)}" width="${r1(fw)}" height="${r1(rowH - 5)}" fill="${p.sub}" fill-opacity="0.65"/>`
    body += T(cx, y + rowH / 2 + 4, trunc(g.label, 10), { size: 10.5, weight: 600, fill: p.text })
    body += T(cx - 38 - mw, y + rowH / 2 + 4, fmt(g.male), { size: 10, fill: p.sub, anchor: 'end' })
    body += T(cx + 38 + fw, y + rowH / 2 + 4, fmt(g.female), { size: 10, fill: p.sub, anchor: 'start' })
  })
  body += line(cx - 34, yTop, cx - 34, yTop + rowH * list.length, p.text, 1.4)
  body += line(cx + 34, yTop, cx + 34, yTop + rowH * list.length, p.text, 1.4)
  if (spec.unit) body += T(cx, H - 8, trunc(spec.unit, 40), { size: 11, fill: p.sub })
  return wrap(H, body)
}

function linePair(v) {
  if (!Array.isArray(v) || v.length !== 2) return null
  const pts = v.map((pt) => (Array.isArray(pt) ? [num(pt[0]), num(pt[1])] : [NaN, NaN]))
  return pts.every(([x, y]) => Number.isFinite(x) && Number.isFinite(y)) ? pts : null
}

// Supply & demand: { title, xlabel, ylabel, demand: [[q,p],[q,p]],
//   supply: [[q,p],[q,p]], shade: 'consumer'|'producer'|'both',
//   ceiling: price, floor: price }
// Equilibrium and surplus triangles are computed in code.
export function supplyDemand(spec, p) {
  const demand = linePair(spec.demand)
  const supply = linePair(spec.supply)
  if (!demand || !supply) throw new Error('supply_demand needs demand and supply line endpoints')
  const [d1, d2] = demand
  const [s1, s2] = supply
  const dSlope = (d2[1] - d1[1]) / (d2[0] - d1[0])
  const sSlope = (s2[1] - s1[1]) / (s2[0] - s1[0])
  if (!Number.isFinite(dSlope) || !Number.isFinite(sSlope) || Math.abs(dSlope - sSlope) < 1e-9) throw new Error('supply and demand lines do not cross')
  const qe = (s1[1] - sSlope * s1[0] - (d1[1] - dSlope * d1[0])) / (dSlope - sSlope)
  const pe = d1[1] + dSlope * (qe - d1[0])
  if (!(qe > 0) || !(pe > 0)) throw new Error('equilibrium must be in the positive quadrant')
  const maxQ = niceCeil(Math.max(d2[0], s2[0], qe * 1.25))
  const maxP = niceCeil(Math.max(d1[1], s2[1], pe * 1.3))
  const top = spec.title ? 46 : 22
  const x0 = 56
  const x1 = W - 34
  const y0 = top + 208
  const y1 = top + 10
  const H = y0 + 54
  const X = (q) => x0 + ((x1 - x0) * q) / maxQ
  const Y = (price) => y0 - ((y0 - y1) * price) / maxP
  const clampPt = ([q, price]) => [clamp(q, 0, maxQ), clamp(price, 0, maxP)]
  let body = titleSvg(spec, p)
  const shade = String(spec.shade || '')
  const dIntercept = d1[1] - dSlope * d1[0]
  const sIntercept = s1[1] - sSlope * s1[0]
  if (shade === 'consumer' || shade === 'both') {
    body += `<polygon points="${r1(X(0))},${r1(Y(Math.min(dIntercept, maxP)))} ${r1(X(qe))},${r1(Y(pe))} ${r1(X(0))},${r1(Y(pe))}" fill="${p.accent}" fill-opacity="0.22"/>`
    body += T(X(qe * 0.32), Y(pe + (Math.min(dIntercept, maxP) - pe) * 0.3), 'CS', { size: 11, weight: 700, fill: p.accent })
  }
  if (shade === 'producer' || shade === 'both') {
    body += `<polygon points="${r1(X(0))},${r1(Y(Math.max(sIntercept, 0)))} ${r1(X(qe))},${r1(Y(pe))} ${r1(X(0))},${r1(Y(pe))}" fill="${p.sub}" fill-opacity="0.22"/>`
    body += T(X(qe * 0.32), Y(pe - (pe - Math.max(sIntercept, 0)) * 0.3), 'PS', { size: 11, weight: 700, fill: p.sub })
  }
  const dA = clampPt(d1)
  const dB = clampPt(d2)
  const sA = clampPt(s1)
  const sB = clampPt(s2)
  body += line(X(dA[0]), Y(dA[1]), X(dB[0]), Y(dB[1]), p.accent, 2.4)
  body += line(X(sA[0]), Y(sA[1]), X(sB[0]), Y(sB[1]), p.sub, 2.4)
  body += T(X(dB[0]) - 4, Y(dB[1]) - 8, 'D', { size: 13, weight: 700, fill: p.accent })
  body += T(X(sB[0]) - 4, Y(sB[1]) - 8, 'S', { size: 13, weight: 700, fill: p.sub })
  body += line(X(qe), Y(pe), X(qe), y0, p.text, 1.1, '4 4')
  body += line(x0, Y(pe), X(qe), Y(pe), p.text, 1.1, '4 4')
  body += `<circle cx="${r1(X(qe))}" cy="${r1(Y(pe))}" r="4" fill="${p.text}"/>`
  body += T(X(qe) + 12, Y(pe) - 9, trunc(spec.equilibriumLabel || 'E', 14), { size: 12, weight: 700, fill: p.text })
  body += T(X(qe), y0 + 17, fmt(qe), { size: 11, fill: p.text })
  body += T(x0 - 7, Y(pe) + 4, fmt(pe), { size: 11, fill: p.text, anchor: 'end' })
  for (const [value, label] of [[spec.ceiling, 'Price ceiling'], [spec.floor, 'Price floor']]) {
    const v = num(value)
    if (Number.isFinite(v) && v > 0 && v < maxP) {
      body += line(x0, Y(v), x1, Y(v), p.text, 1.4, '7 4')
      body += T(x1, Y(v) - 6, `${label} ${fmt(v)}`, { size: 10.5, fill: p.text, anchor: 'end' })
    }
  }
  body += axes(p, { x0, y0, x1, y1, xlabel: spec.xlabel || 'Quantity', ylabel: spec.ylabel || 'Price' })
  return wrap(H, body)
}

// PPC / PPF: { title, xlabel, ylabel, frontier: [[x,y],...] | maxX, maxY,
//              shade: 'inside', point: { at: [x,y], label } }
export function ppc(spec, p) {
  let frontier = asArray(spec.frontier || spec.points).map((pt) => (Array.isArray(pt) ? [num(pt[0]), num(pt[1])] : [NaN, NaN]))
    .filter(([x, y]) => Number.isFinite(x) && Number.isFinite(y) && x >= 0 && y >= 0)
  const maxXIn = num(spec.maxX)
  const maxYIn = num(spec.maxY)
  if (frontier.length < 2 && maxXIn > 0 && maxYIn > 0) {
    // Default concave frontier through the two intercepts.
    frontier = Array.from({ length: 9 }, (_, i) => {
      const t = i / 8
      return [maxXIn * t, maxYIn * Math.sqrt(Math.max(0, 1 - t * t))]
    })
  }
  if (frontier.length < 2) throw new Error('ppc needs frontier points or maxX/maxY')
  frontier = [...frontier].sort((a, b) => a[0] - b[0]).slice(0, 16)
  const maxX = niceCeil(Math.max(...frontier.map(([x]) => x)) * 1.08)
  const maxY = niceCeil(Math.max(...frontier.map(([, y]) => y)) * 1.08)
  const top = spec.title ? 46 : 22
  const x0 = 56
  const x1 = W - 34
  const y0 = top + 208
  const y1 = top + 10
  const H = y0 + 54
  const X = (v) => x0 + ((x1 - x0) * v) / maxX
  const Y = (v) => y0 - ((y0 - y1) * v) / maxY
  let body = titleSvg(spec, p)
  const curve = frontier.map(([x, y]) => `${r1(X(x))},${r1(Y(y))}`).join(' ')
  if (spec.shade !== 'none') {
    body += `<polygon points="${r1(X(0))},${r1(Y(0))} ${curve} ${r1(X(frontier[frontier.length - 1][0]))},${r1(Y(0))}" fill="${p.accent}" fill-opacity="0.16"/>`
    body += T(X(maxX * 0.3), Y(maxY * 0.24), 'Attainable', { size: 11, weight: 600, fill: p.accent })
  }
  body += `<polyline points="${curve}" fill="none" stroke="${p.accent}" stroke-width="2.6" stroke-linejoin="round"/>`
  body += T(X(frontier[Math.floor(frontier.length / 2)][0]) + 16, Y(frontier[Math.floor(frontier.length / 2)][1]) - 10, 'PPC', { size: 12, weight: 700, fill: p.accent })
  const pt = spec.point
  if (pt && Array.isArray(pt.at) && Number.isFinite(num(pt.at[0])) && Number.isFinite(num(pt.at[1]))) {
    body += `<circle cx="${r1(X(pt.at[0]))}" cy="${r1(Y(pt.at[1]))}" r="4.5" fill="${p.text}"/>`
    body += T(X(pt.at[0]) + 12, Y(pt.at[1]) - 8, trunc(pt.label || 'A', 18), { size: 12, weight: 700, fill: p.text })
  }
  body += axes(p, { x0, y0, x1, y1, xlabel: spec.xlabel || 'Good X', ylabel: spec.ylabel || 'Good Y' })
  return wrap(H, body)
}
