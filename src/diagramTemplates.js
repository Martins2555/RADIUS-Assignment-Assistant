// Labelled-template diagrams (Phase 2): a fixed outline drawn in code with
// named anchor points. The model only assigns label text to anchors (or picks
// from the built-in label bank); leader lines and label slots are laid out in
// code, so labels can never overlap each other or leave the canvas the way
// free-form sketch/SVG coordinates do. Simple line art in theme colours,
// sized for a phone: labels sit in left/right columns either side of the
// drawing, at most two short lines each. Fills use the shared theme-aware
// gradients/glass/shadows from diagramStyle.js so cells and apparatus read
// as solid, shaded forms in light and dark themes alike.
import { diagramStyle } from './diagramStyle.js'

const FONT = "system-ui, -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif"
const W = 380
const LABEL_EDGE = { left: 100, right: 280 } // where label text ends / starts
const ELBOW_X = { left: 108, right: 272 } // where leader lines turn horizontal
const LABEL_CHARS = 16
const LABEL_SIZE = 11.5

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))
const r1 = (n) => Math.round(n * 10) / 10
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const trunc = (s, max) => {
  const t = String(s ?? '').trim()
  return t.length > max ? t.slice(0, Math.max(1, max - 1)).trimEnd() + '…' : t
}
const normKey = (s) => String(s ?? '').trim().toLowerCase().replace(/[\s-]+/g, '_')

function wrapLabel(s, max = LABEL_CHARS, lines = 2) {
  const words = String(s ?? '').trim().split(/\s+/).filter(Boolean)
  const out = []
  let cur = ''
  for (const word of words) {
    const w = trunc(word, max)
    if (cur && (cur + ' ' + w).length > max) { out.push(cur); cur = w } else cur = cur ? cur + ' ' + w : w
    if (out.length === lines) break
  }
  if (out.length < lines && cur) out.push(cur)
  if (!out.length) out.push('')
  if (out.length === lines && words.join(' ').length > out.join(' ').length) {
    out[lines - 1] = trunc(out[lines - 1], max)
  }
  return out
}

function T(x, y, label, { size = 12, anchor = 'middle', weight = 400, fill, italic, halo } = {}) {
  const attrs = `x="${r1(clamp(x, 2, W - 2))}" y="${r1(y)}" text-anchor="${anchor}" font-size="${size}" font-weight="${weight}"${italic ? ' font-style="italic"' : ''} font-family="${FONT}"`
  const under = halo ? `<text ${attrs} stroke="${halo}" stroke-width="3.6" stroke-linejoin="round" fill="${halo}">${esc(label)}</text>` : ''
  return `${under}<text ${attrs} fill="${fill}">${esc(label)}</text>`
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
function titleLines(spec, fallback) {
  const t = String(spec?.title || fallback || '').trim()
  if (!t) return []
  return t.length <= 46 ? [t] : wrapLabel(t, 44, 3)
}

// Which labels to show, and with what text. Anchors carry the default bank
// text; the model may override per anchor ("labels":{"nucleus":"Nucleus
// (controls the cell)"}), hide one ("labels":{"ribosome":false} or
// "hide":["ribosome"]), restrict to a subset ("show":[...]) or pass a list
// of label strings matched against the bank by name. Unknown anchors and
// unmatched strings are ignored, so a bad label can never break the layout.
export function resolveTemplateLabels(spec, anchors) {
  const byKey = new Map()
  for (const a of anchors) {
    byKey.set(normKey(a.id), a)
    byKey.set(normKey(a.label), a)
    for (const alias of a.aliases || []) byKey.set(normKey(alias), a)
  }
  const text = new Map(anchors.map((a) => [a.id, a.label]))
  const hidden = new Set()
  const apply = (key, value) => {
    const anchor = byKey.get(normKey(key))
    if (!anchor) return
    if (value === false || value == null || value === '') { hidden.add(anchor.id); return }
    text.set(anchor.id, trunc(String(value), 42))
    hidden.delete(anchor.id)
  }
  const labels = spec?.labels
  if (Array.isArray(labels)) {
    for (const item of labels) {
      if (typeof item === 'string') {
        // Match a bare string to the anchor whose bank name it contains
        // (or is contained in), e.g. "big central vacuole" -> vacuole.
        const t = normKey(item)
        const hit = anchors.find((a) => {
          const names = [a.id, a.label, ...(a.aliases || [])].map(normKey)
          return names.some((n) => n && (t === n || t.includes(n) || n.includes(t)))
        })
        if (hit) apply(hit.id, item)
      } else if (item && typeof item === 'object') {
        apply(item.anchor ?? item.id ?? item.at, item.text ?? item.label)
      }
    }
  } else if (labels && typeof labels === 'object') {
    for (const [key, value] of Object.entries(labels)) apply(key, value)
  }
  if (Array.isArray(spec?.hide)) {
    for (const key of spec.hide) {
      const anchor = byKey.get(normKey(key))
      if (anchor) hidden.add(anchor.id)
    }
  }
  let shown = anchors.filter((a) => !hidden.has(a.id))
  if (Array.isArray(spec?.show) && spec.show.length) {
    const keep = new Set(spec.show.map((key) => byKey.get(normKey(key))?.id).filter(Boolean))
    if (keep.size) shown = shown.filter((a) => keep.has(a.id))
  }
  return shown.map((a) => ({ ...a, text: text.get(a.id), lines: wrapLabel(text.get(a.id), LABEL_CHARS, 3) }))
}

// Assign each side's labels a vertical slot: as close to its anchor as
// possible, but never closer than the label height to its neighbour, and
// always inside [top, bottom]. Returns the height the slots need.
function layoutSlots(labels, top, bottom) {
  const gap = (a, b) => (a.lines.length + b.lines.length) * 7 + 12
  let needed = 0
  for (const side of ['left', 'right']) {
    const col = labels.filter((a) => a.side === side).sort((a, b) => a.y - b.y)
    if (!col.length) continue
    needed = Math.max(needed, col.reduce((sum, a, i) => sum + (i ? gap(col[i - 1], a) : 0), 0) + 28)
    let y = top
    for (const a of col) {
      a.slotY = Math.max(a.y, y)
      y = a.slotY + gap(a, a)
    }
    // Pull the column back up if it ran past the bottom.
    let limit = bottom
    for (let i = col.length - 1; i >= 0; i--) {
      col[i].slotY = Math.min(col[i].slotY, limit)
      if (i) limit = col[i].slotY - gap(col[i - 1], col[i])
    }
  }
  return needed
}

// Render one labelled template. `draw(dy)` returns { body, anchors } with
// anchor coordinates already offset by dy; contentHeight is the drawing's
// own height before any label-driven expansion.
export function renderLabelledTemplate(spec, p, { defaultTitle, contentHeight, draw }) {
  const titles = titleLines(spec, defaultTitle)
  const top = titles.length ? 30 + titles.length * 17 : 14
  // First pass at dy=0 to learn the anchors and label count.
  const probe = draw(0)
  const labels = resolveTemplateLabels(spec, probe.anchors)
  const needed = layoutSlots(labels.map((a) => ({ ...a, y: a.y + top })), top + 12, top + contentHeight)
  const height = Math.max(contentHeight, needed)
  const dy = top + (height - contentHeight) / 2
  const { body, anchors } = draw(dy)
  const placed = resolveTemplateLabels(spec, anchors)
  layoutSlots(placed, top + 12, top + height - 6)

  let out = titles.map((l, i) => T(W / 2, 22 + i * 17, l, { size: titles.length > 1 ? 13 : 14, weight: 700, fill: p.text })).join('')
  out += body
  for (const a of placed) {
    const elbow = ELBOW_X[a.side]
    const edge = LABEL_EDGE[a.side]
    out += `<polyline points="${r1(a.x)},${r1(a.y)} ${r1(elbow)},${r1(a.slotY)} ${r1(edge + (a.side === 'left' ? 4 : -4))},${r1(a.slotY)}" fill="none" stroke="${p.sub}" stroke-width="1.1"/>`
    out += `<circle cx="${r1(a.x)}" cy="${r1(a.y)}" r="2.6" fill="${p.accent}"/>`
    const firstBaseline = a.slotY + 4 - (a.lines.length - 1) * 6.5
    out += a.lines.map((l, i) => T(edge, firstBaseline + i * 13, l, {
      size: LABEL_SIZE, fill: p.text, anchor: a.side === 'left' ? 'end' : 'start',
    })).join('')
  }
  return wrap(top + height + 14, out)
}

// Small shared organelle shapes ------------------------------------------------
const mitochondria = (p, cx, cy, rot = 0, st) =>
  `<g transform="rotate(${rot} ${cx} ${cy})"><ellipse cx="${cx}" cy="${cy}" rx="13" ry="7" fill="${st ? st.accentSoft : p.accent}" fill-opacity="${st ? 1 : 0.14}" stroke="${p.text}" stroke-width="1.4"/>` +
  `<path d="M ${cx - 9} ${cy} q 4 -5 8 0 q 4 5 8 0" fill="none" stroke="${p.accent}" stroke-width="1.4"/>` +
  `<ellipse cx="${cx - 4}" cy="${cy - 3}" rx="5" ry="2" fill="#ffffff" fill-opacity="0.45"/></g>`
const chloroplast = (p, cx, cy, rot = 0, st) =>
  `<g transform="rotate(${rot} ${cx} ${cy})"><ellipse cx="${cx}" cy="${cy}" rx="17" ry="9" fill="${st ? st.accent : p.accent}" fill-opacity="${st ? 0.88 : 0.35}" stroke="${p.accent}" stroke-width="1.5"/>` +
  [-8, 0, 8].map((dx) => line(cx + dx, cy - 5, cx + dx, cy + 5, '#ffffff', 1.1)).join('') +
  `<ellipse cx="${cx - 5}" cy="${cy - 4}" rx="6" ry="2.4" fill="#ffffff" fill-opacity="0.4"/></g>`
const ribosomes = (p, pts) => pts.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="2.2" fill="${p.sub}"/>`).join('')
const nucleusShape = (p, cx, cy, r, st) =>
  `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${st ? st.accentSoft : p.accent}" fill-opacity="${st ? 1 : 0.12}" stroke="${p.text}" stroke-width="1.7"/>` +
  `<circle cx="${cx}" cy="${cy}" r="${r1(r * 0.82)}" fill="none" stroke="${p.sub}" stroke-width="1" stroke-dasharray="3 3"/>` +
  `<circle cx="${cx + r * 0.18}" cy="${cy - r * 0.1}" r="${r1(r * 0.3)}" fill="${st ? st.sphere : p.accent}"/>` +
  `<ellipse cx="${cx - r * 0.38}" cy="${cy - r * 0.48}" rx="${r1(r * 0.34)}" ry="${r1(r * 0.18)}" fill="#ffffff" fill-opacity="0.5" transform="rotate(-24 ${cx - r * 0.38} ${cy - r * 0.48})"/>`

// ---------------------------------------------------------------------------
// Plant cell
// ---------------------------------------------------------------------------
export function plantCell(spec, p) {
  return renderLabelledTemplate(spec, p, {
    defaultTitle: 'Plant cell',
    contentHeight: 252,
    draw: (dy) => {
      const Y = (y) => y + dy
      const st = diagramStyle(p)
      let body = st.defs
      body += `<rect x="124" y="${Y(16)}" width="132" height="220" rx="28" fill="${st.accentSoft}" stroke="${p.text}" stroke-width="2.4" filter="${st.shadow}"/>`
      body += `<rect x="132" y="${Y(24)}" width="116" height="204" rx="23" fill="${st.glass}" stroke="${p.sub}" stroke-width="1.3"/>`
      // Large central vacuole, nucleus pushed to one side.
      body += `<ellipse cx="183" cy="${Y(132)}" rx="33" ry="64" fill="${st.water}" stroke="${p.accent}" stroke-width="1.6"/>`
      body += `<ellipse cx="170" cy="${Y(96)}" rx="9" ry="26" fill="#ffffff" fill-opacity="0.4" transform="rotate(8 170 ${Y(96)})"/>`
      body += nucleusShape(p, 226, Y(74), 20, st)
      body += chloroplast(p, 150, Y(54), -28, st)
      body += chloroplast(p, 148, Y(202), 24, st)
      body += chloroplast(p, 224, Y(198), -18, st)
      body += mitochondria(p, 141, Y(128), 18, st)
      body += mitochondria(p, 230, Y(138), -24, st)
      body += ribosomes(p, [[206, Y(112)], [216, Y(120)], [200, Y(122)], [138, Y(170)], [146, Y(180)]])
      const anchors = [
        { id: 'cell_wall', label: 'Cell wall', side: 'left', x: 127, y: Y(36), aliases: ['wall'] },
        { id: 'chloroplast', label: 'Chloroplast', side: 'left', x: 140, y: Y(58), aliases: ['chloroplasts'] },
        { id: 'cytoplasm', label: 'Cytoplasm', side: 'left', x: 140, y: Y(86) },
        { id: 'mitochondria', label: 'Mitochondria', side: 'left', x: 136, y: Y(130), aliases: ['mitochondrion'] },
        { id: 'ribosome', label: 'Ribosomes', side: 'left', x: 140, y: Y(174), aliases: ['ribosomes'] },
        { id: 'cell_membrane', label: 'Cell membrane', side: 'right', x: 246, y: Y(34), aliases: ['membrane', 'plasma_membrane'] },
        { id: 'nucleus', label: 'Nucleus', side: 'right', x: 240, y: Y(66) },
        { id: 'vacuole', label: 'Vacuole', side: 'right', x: 212, y: Y(150), aliases: ['central_vacuole', 'sap_vacuole'] },
      ]
      return { body, anchors }
    },
  })
}

// ---------------------------------------------------------------------------
// Animal cell (no wall, no chloroplasts, small vacuoles)
// ---------------------------------------------------------------------------
export function animalCell(spec, p) {
  return renderLabelledTemplate(spec, p, {
    defaultTitle: 'Animal cell',
    contentHeight: 248,
    draw: (dy) => {
      const Y = (y) => y + dy
      const st = diagramStyle(p)
      let body = st.defs
      // Irregular rounded outline: only a membrane, no rigid wall.
      body += `<path d="M 190 ${Y(22)} C 232 ${Y(20)} 260 ${Y(58)} 258 ${Y(104)} C 256 ${Y(150)} 244 ${Y(196)} 208 ${Y(220)} C 176 ${Y(240)} 134 ${Y(228)} 124 ${Y(186)} C 114 ${Y(144)} 120 ${Y(92)} 140 ${Y(56)} C 154 ${Y(32)} 168 ${Y(24)} 190 ${Y(22)} Z" fill="${st.accentSoft}" stroke="${p.text}" stroke-width="2" filter="${st.shadow}"/>`
      body += nucleusShape(p, 190, Y(118), 30, st)
      body += mitochondria(p, 148, Y(74), -20, st)
      body += mitochondria(p, 226, Y(170), 26, st)
      body += `<circle cx="236" cy="${Y(82)}" r="10" fill="${st.sphere}" stroke="${p.text}" stroke-width="1.3"/>` +
        ribosomes(p, [[232, Y(79)], [240, Y(85)], [235, Y(87)]])
      body += `<ellipse cx="234" cy="${Y(132)}" rx="11" ry="9" fill="${st.water}" stroke="${p.accent}" stroke-width="1.4"/>`
      // Golgi body: stacked curved membranes.
      body += [0, 7, 14].map((o) => `<path d="M ${132 + o / 2} ${Y(188 + o)} q 18 10 36 0" fill="none" stroke="${p.accent}" stroke-width="2.2" stroke-linecap="round"/>`).join('')
      body += ribosomes(p, [[146, Y(158)], [156, Y(166)], [142, Y(170)], [198, Y(204)], [208, Y(198)]])
      const anchors = [
        { id: 'mitochondria', label: 'Mitochondria', side: 'left', x: 140, y: Y(76), aliases: ['mitochondrion'] },
        { id: 'cytoplasm', label: 'Cytoplasm', side: 'left', x: 136, y: Y(122) },
        { id: 'ribosome', label: 'Ribosomes', side: 'left', x: 148, y: Y(162), aliases: ['ribosomes'] },
        { id: 'golgi', label: 'Golgi body', side: 'left', x: 142, y: Y(196), aliases: ['golgi_apparatus', 'golgi_complex'] },
        { id: 'cell_membrane', label: 'Cell membrane', side: 'right', x: 244, y: Y(56), aliases: ['membrane', 'plasma_membrane'] },
        { id: 'lysosome', label: 'Lysosome', side: 'right', x: 242, y: Y(84), aliases: ['lysosomes'] },
        { id: 'nucleus', label: 'Nucleus', side: 'right', x: 214, y: Y(104) },
        { id: 'vacuole', label: 'Vacuole', side: 'right', x: 242, y: Y(132), aliases: ['small_vacuole'] },
      ]
      return { body, anchors }
    },
  })
}

// ---------------------------------------------------------------------------
// Leaf cross-section
// ---------------------------------------------------------------------------
export function leafSection(spec, p) {
  return renderLabelledTemplate(spec, p, {
    defaultTitle: 'Leaf cross-section',
    contentHeight: 262,
    draw: (dy) => {
      const Y = (y) => y + dy
      const x0 = 118
      const x1 = 262
      const st = diagramStyle(p)
      let body = st.defs
      // Waxy cuticle + upper epidermis.
      body += line(x0, Y(24), x1, Y(24), p.accent, 3.4)
      body += `<rect x="${x0}" y="${Y(28)}" width="${x1 - x0}" height="22" fill="${st.accentSoft}" stroke="${p.text}" stroke-width="1.6"/>`
      for (let x = x0 + 18; x < x1; x += 18) body += line(x, Y(28), x, Y(50), p.sub, 1)
      // Palisade mesophyll: tall cells packed with chloroplasts.
      body += `<rect x="${x0}" y="${Y(50)}" width="${x1 - x0}" height="62" fill="${st.accent}" fill-opacity="0.34" stroke="${p.text}" stroke-width="1.4"/>`
      for (let x = x0 + 16; x < x1; x += 16) body += line(x, Y(50), x, Y(112), p.sub, 1)
      for (let x = x0 + 8; x < x1; x += 16) {
        body += `<circle cx="${x - 3}" cy="${Y(66)}" r="3" fill="${p.accent}"/><circle cx="${x + 3}" cy="${Y(84)}" r="3" fill="${p.accent}"/><circle cx="${x - 3}" cy="${Y(100)}" r="3" fill="${p.accent}"/>`
      }
      // Spongy mesophyll: loose round cells with air spaces, vein in the middle.
      body += `<rect x="${x0}" y="${Y(112)}" width="${x1 - x0}" height="80" fill="${st.accentSoft}" fill-opacity="0.65" stroke="${p.text}" stroke-width="1.4"/>`
      const spongy = [[136, 132], [158, 124], [224, 126], [246, 138], [134, 162], [156, 176], [228, 174], [248, 166], [140, 186], [240, 188]]
      for (const [cx, cy] of spongy) {
        body += `<circle cx="${cx}" cy="${Y(cy)}" r="11" fill="${st.accentSoft}" stroke="${p.sub}" stroke-width="1.2"/>`
        body += `<circle cx="${cx - 3}" cy="${Y(cy - 2)}" r="2.4" fill="${p.accent}"/><circle cx="${cx + 4}" cy="${Y(cy + 3)}" r="2.4" fill="${p.accent}"/>`
      }
      // Vein (vascular bundle): xylem above, phloem below.
      body += `<circle cx="190" cy="${Y(152)}" r="21" fill="${st.glass}" stroke="${p.text}" stroke-width="1.6" filter="${st.shadowSm}"/>`
      body += [[182, 142], [194, 140], [188, 150]].map(([cx, cy]) => `<circle cx="${cx}" cy="${Y(cy)}" r="5.5" fill="none" stroke="${p.accent}" stroke-width="1.6"/>`).join('')
      body += [[182, 162], [194, 164], [188, 170]].map(([cx, cy]) => `<circle cx="${cx}" cy="${Y(cy)}" r="4" fill="${p.accent}" fill-opacity="0.4" stroke="${p.sub}" stroke-width="1"/>`).join('')
      // Lower epidermis with a stoma between two guard cells.
      body += `<rect x="${x0}" y="${Y(192)}" width="${x1 - x0}" height="22" fill="${st.accentSoft}"/>`
      body += line(x0, Y(192), x0, Y(214), p.text, 1.6) + line(x1, Y(192), x1, Y(214), p.text, 1.6)
      body += line(x0, Y(192), 176, Y(192), p.text, 1.6) + line(204, Y(192), x1, Y(192), p.text, 1.6)
      body += line(x0, Y(214), 176, Y(214), p.text, 1.6) + line(204, Y(214), x1, Y(214), p.text, 1.6)
      for (let x = x0 + 18; x < x1; x += 18) if (x < 172 || x > 208) body += line(x, Y(192), x, Y(214), p.sub, 1)
      body += `<ellipse cx="181" cy="${Y(203)}" rx="7" ry="11" fill="${st.accent}" fill-opacity="0.75" stroke="${p.accent}" stroke-width="1.5"/>`
      body += `<ellipse cx="199" cy="${Y(203)}" rx="7" ry="11" fill="${st.accent}" fill-opacity="0.75" stroke="${p.accent}" stroke-width="1.5"/>`
      body += arrow(190, Y(238), 190, Y(220), p.sub, 1.6, 7)
      body += T(190, Y(252), 'CO₂ in', { size: 11, fill: p.sub })
      const anchors = [
        { id: 'cuticle', label: 'Waxy cuticle', side: 'left', x: 124, y: Y(24), aliases: ['waxy_cuticle'] },
        { id: 'upper_epidermis', label: 'Upper epidermis', side: 'left', x: 126, y: Y(40) },
        { id: 'palisade', label: 'Palisade mesophyll', side: 'left', x: 130, y: Y(82), aliases: ['palisade_mesophyll', 'palisade_layer'] },
        { id: 'spongy', label: 'Spongy mesophyll', side: 'left', x: 128, y: Y(150), aliases: ['spongy_mesophyll', 'spongy_layer'] },
        { id: 'lower_epidermis', label: 'Lower epidermis', side: 'left', x: 126, y: Y(204) },
        { id: 'chloroplast', label: 'Chloroplasts', side: 'right', x: 244, y: Y(68), aliases: ['chloroplast'] },
        { id: 'air_space', label: 'Air space', side: 'right', x: 204, y: Y(118), aliases: ['air_spaces'] },
        { id: 'vein', label: 'Vein (xylem and phloem)', side: 'right', x: 208, y: Y(152), aliases: ['vascular_bundle', 'xylem', 'phloem'] },
        { id: 'guard_cells', label: 'Guard cells', side: 'right', x: 204, y: Y(198), aliases: ['guard_cell'] },
        { id: 'stoma', label: 'Stoma', side: 'right', x: 190, y: Y(216), aliases: ['stomata'] },
      ]
      return { body, anchors }
    },
  })
}

// Convenience fields (e.g. "electrolyte":"Copper sulfate solution") become
// label overrides, unless the model also set that anchor in "labels".
function withLabelDefaults(spec, defaults) {
  const labels = { ...(spec.labels && !Array.isArray(spec.labels) ? spec.labels : {}) }
  for (const [anchor, value] of Object.entries(defaults)) {
    if (value != null && String(value).trim() && labels[anchor] === undefined) labels[anchor] = String(value)
  }
  return { ...spec, labels: Array.isArray(spec.labels) ? spec.labels : labels }
}
const liquid = (p, path, st) => `<path d="${path}" fill="${st ? st.water : p.accent}" fill-opacity="${st ? 1 : 0.18}" stroke="none"/>`

// ---------------------------------------------------------------------------
// Titration apparatus: burette in a clamp over a conical flask
// ---------------------------------------------------------------------------
export function titration(spec, p) {
  const s = withLabelDefaults(spec, {
    burette: (spec.buretteLabel || spec.acid) && `Burette — ${spec.buretteLabel || spec.acid}`,
    conical_flask: (spec.flaskLabel || spec.alkali) && `Conical flask — ${spec.flaskLabel || spec.alkali}`,
    solution: spec.indicator ? `Solution + ${spec.indicator}` : spec.solutionLabel,
  })
  return renderLabelledTemplate(s, p, {
    defaultTitle: 'Titration apparatus',
    contentHeight: 284,
    draw: (dy) => {
      const Y = (y) => y + dy
      const st = diagramStyle(p)
      let body = st.defs
      // Retort stand: base and rod behind everything.
      body += `<rect x="146" y="${Y(266)}" width="108" height="8" rx="2" fill="${st.neutral}" filter="${st.shadowSm}"/>`
      body += line(242, Y(266), 242, Y(34), p.text, 3.4)
      // Burette tube with graduations and liquid down to the tap.
      body += `<rect x="186" y="${Y(18)}" width="16" height="134" fill="${st.glass}" stroke="${p.text}" stroke-width="1.8"/>`
      body += `<rect x="188" y="${Y(46)}" width="12" height="106" fill="${st.water}"/>`
      body += `<rect x="189" y="${Y(22)}" width="3" height="124" fill="#ffffff" fill-opacity="0.55"/>`
      body += line(188, Y(46), 200, Y(46), p.accent, 2)
      for (let y = 30; y <= 142; y += 14) body += line(196, Y(y), 202, Y(y), p.sub, 1)
      // Clamp from the rod gripping the burette.
      body += `<rect x="202" y="${Y(60)}" width="40" height="8" fill="${st.neutral}"/>`
      body += `<rect x="183" y="${Y(57)}" width="22" height="14" rx="3" fill="none" stroke="${p.text}" stroke-width="2"/>`
      // Tap and jet, with a falling drop.
      body += `<rect x="182" y="${Y(152)}" width="24" height="10" rx="2" fill="${p.bg}" stroke="${p.text}" stroke-width="1.6"/>`
      body += line(206, Y(157), 218, Y(157), p.text, 3)
      body += `<path d="M 188 ${Y(162)} L 200 ${Y(162)} L 195 ${Y(180)} L 193 ${Y(180)} Z" fill="${p.bg}" stroke="${p.text}" stroke-width="1.6"/>`
      body += `<path d="M 194 ${Y(186)} q 4 6 0 9 q -4 -3 0 -9" fill="${p.accent}"/>`
      // Conical flask on a white tile.
      body += `<path d="M 183 ${Y(196)} L 183 ${Y(210)} L 156 ${Y(252)} L 232 ${Y(252)} L 205 ${Y(210)} L 205 ${Y(196)} Z" fill="${st.glass}" stroke="none"/>`
      body += liquid(p, `M 164 ${Y(234)} L 224 ${Y(234)} L 230 ${Y(252)} L 158 ${Y(252)} Z`, st)
      body += `<path d="M 183 ${Y(196)} L 183 ${Y(210)} L 156 ${Y(252)} L 232 ${Y(252)} L 205 ${Y(210)} L 205 ${Y(196)}" fill="none" stroke="${p.text}" stroke-width="1.9" stroke-linejoin="round"/>`
      body += `<path d="M 188 ${Y(214)} L 168 ${Y(246)}" stroke="#ffffff" stroke-opacity="0.65" stroke-width="3" stroke-linecap="round"/>`
      body += line(180, Y(196), 208, Y(196), p.text, 2.4)
      body += line(166, Y(234), 222, Y(234), p.accent, 1.8)
      body += `<rect x="148" y="${Y(254)}" width="92" height="9" fill="${st.neutral}" fill-opacity="0.55" stroke="${p.sub}" stroke-width="1.4" filter="${st.shadowSm}"/>`
      const anchors = [
        { id: 'burette', label: 'Burette', side: 'left', x: 188, y: Y(96) },
        { id: 'tap', label: 'Tap', side: 'left', x: 184, y: Y(157), aliases: ['stopcock'] },
        { id: 'conical_flask', label: 'Conical flask', side: 'left', x: 164, y: Y(228), aliases: ['flask'] },
        { id: 'solution', label: 'Solution + indicator', side: 'left', x: 178, y: Y(244), aliases: ['indicator', 'alkali'] },
        { id: 'clamp', label: 'Clamp', side: 'right', x: 222, y: Y(64) },
        { id: 'stand', label: 'Retort stand', side: 'right', x: 243, y: Y(128), aliases: ['retort_stand'] },
        { id: 'white_tile', label: 'White tile', side: 'right', x: 234, y: Y(258), aliases: ['tile'] },
      ]
      return { body, anchors }
    },
  })
}

// ---------------------------------------------------------------------------
// Simple distillation apparatus
// ---------------------------------------------------------------------------
export function distillation(spec, p) {
  const s = withLabelDefaults(spec, {
    distillation_flask: (spec.mixtureLabel || spec.mixture) && `Distillation flask — ${spec.mixtureLabel || spec.mixture}`,
    receiving_flask: (spec.distillateLabel || spec.distillate) && `Receiving flask — ${spec.distillateLabel || spec.distillate}`,
  })
  return renderLabelledTemplate(s, p, {
    defaultTitle: 'Simple distillation apparatus',
    contentHeight: 284,
    draw: (dy) => {
      const Y = (y) => y + dy
      const st = diagramStyle(p)
      const flame = st.sphereFor('#f59e0b')
      let body = st.defs + flame.def
      // Round-bottom flask with mixture, heated from below.
      body += `<circle cx="158" cy="${Y(198)}" r="34" fill="${st.glass}" stroke="none"/>`
      body += liquid(p, `M 128 ${Y(206)} A 34 34 0 0 0 188 ${Y(206)} Z`, st)
      body += `<circle cx="158" cy="${Y(198)}" r="34" fill="none" stroke="${p.text}" stroke-width="1.9"/>`
      body += `<path d="M 136 ${Y(182)} A 30 30 0 0 1 152 ${Y(168)}" fill="none" stroke="#ffffff" stroke-opacity="0.7" stroke-width="3.4" stroke-linecap="round"/>`
      body += line(128, Y(206), 188, Y(206), p.accent, 1.8)
      body += ribosomes(p, [[146, Y(222)], [158, Y(226)], [170, Y(222)]])
      body += `<path d="M 148 ${Y(168)} L 148 ${Y(122)} L 168 ${Y(122)} L 168 ${Y(168)}" fill="none" stroke="${p.text}" stroke-width="1.9"/>`
      // Thermometer, bulb level with the side arm.
      body += line(158, Y(66), 158, Y(128), p.text, 2.6)
      body += `<circle cx="158" cy="${Y(128)}" r="4" fill="${p.accent}"/>`
      for (let y = 74; y <= 118; y += 11) body += line(158, Y(y), 164, Y(y), p.sub, 1)
      // Heat source under the flask.
      body += `<path d="M 158 ${Y(236)} q 13 15 4 28 q -4 6 -8 0 q -9 -13 4 -28" fill="${flame.fill}" stroke="#d97706" stroke-width="1.4" filter="${st.shadowSm}"/>`
      body += line(132, Y(270), 184, Y(270), p.text, 3)
      // Condenser: jacketed diagonal tube, water in at the low end, out at
      // the high end (so the jacket stays full).
      const a = [168, Y(130)]
      const b = [246, Y(200)]
      const dx = b[0] - a[0]
      const dyy = b[1] - a[1]
      const len = Math.hypot(dx, dyy)
      const nx = (-dyy / len) * 11
      const ny = (dx / len) * 11
      body += `<polygon points="${r1(a[0] + nx)},${r1(a[1] + ny)} ${r1(b[0] + nx)},${r1(b[1] + ny)} ${r1(b[0] - nx)},${r1(b[1] - ny)} ${r1(a[0] - nx)},${r1(a[1] - ny)}" fill="${st.water}" fill-opacity="0.55" stroke="${p.text}" stroke-width="1.7"/>`
      body += line(a[0], a[1], b[0] + 4, b[1] + 4, p.text, 2.2)
      body += arrow(191, Y(136), 205, Y(121), p.accent, 2, 7)
      body += arrow(213, Y(213), 227, Y(198), p.accent, 2, 7)
      // Receiving flask catching the distillate.
      body += `<path d="M 238 ${Y(222)} L 238 ${Y(234)} L 224 ${Y(264)} L 266 ${Y(264)} L 252 ${Y(234)} L 252 ${Y(222)} Z" fill="${st.glass}" stroke="none"/>`
      body += liquid(p, `M 232 ${Y(252)} L 258 ${Y(252)} L 262 ${Y(264)} L 228 ${Y(264)} Z`, st)
      body += `<path d="M 238 ${Y(222)} L 238 ${Y(234)} L 224 ${Y(264)} L 266 ${Y(264)} L 252 ${Y(234)} L 252 ${Y(222)}" fill="none" stroke="${p.text}" stroke-width="1.8" stroke-linejoin="round"/>`
      body += `<path d="M 245 ${Y(210)} q 4 6 0 9 q -4 -3 0 -9" fill="${p.accent}"/>`
      const anchors = [
        { id: 'thermometer', label: 'Thermometer', side: 'left', x: 154, y: Y(92) },
        { id: 'distillation_flask', label: 'Distillation flask', side: 'left', x: 130, y: Y(192), aliases: ['flask', 'mixture'] },
        { id: 'heat_source', label: 'Heat source', side: 'left', x: 148, y: Y(254), aliases: ['bunsen', 'bunsen_burner', 'heat'] },
        { id: 'water_out', label: 'Water out', side: 'right', x: 205, y: Y(121) },
        { id: 'condenser', label: 'Condenser', side: 'right', x: 222, y: Y(168), aliases: ['liebig_condenser'] },
        { id: 'water_in', label: 'Water in', side: 'right', x: 213, y: Y(213) },
        { id: 'receiving_flask', label: 'Receiving flask', side: 'right', x: 260, y: Y(248), aliases: ['distillate', 'conical_flask'] },
      ]
      return { body, anchors }
    },
  })
}

// ---------------------------------------------------------------------------
// Electrolysis apparatus: two electrodes in an electrolyte, DC supply
// ---------------------------------------------------------------------------
export function electrolysis(spec, p) {
  const s = withLabelDefaults(spec, {
    electrolyte: spec.electrolyteLabel || spec.electrolyte,
    anode: spec.anodeGas ? `Anode (+) — ${spec.anodeGas}` : spec.anodeLabel,
    cathode: spec.cathodeGas ? `Cathode (-) — ${spec.cathodeGas}` : spec.cathodeLabel,
  })
  return renderLabelledTemplate(s, p, {
    defaultTitle: 'Electrolysis apparatus',
    contentHeight: 276,
    draw: (dy) => {
      const Y = (y) => y + dy
      const st = diagramStyle(p)
      let body = st.defs
      // DC power supply with + on the anode side, − on the cathode side.
      body += `<rect x="158" y="${Y(18)}" width="64" height="32" rx="5" fill="${st.accentSoft}" stroke="${p.text}" stroke-width="1.9" filter="${st.shadowSm}"/>`
      body += T(176, Y(40), '+', { size: 17, weight: 700, fill: p.accent })
      body += T(204, Y(40), '-', { size: 17, weight: 700, fill: p.text })
      body += `<path d="M 172 ${Y(50)} L 172 ${Y(66)} L 150 ${Y(66)} L 150 ${Y(92)}" fill="none" stroke="${p.text}" stroke-width="1.8"/>`
      body += `<path d="M 208 ${Y(50)} L 208 ${Y(66)} L 230 ${Y(66)} L 230 ${Y(92)}" fill="none" stroke="${p.text}" stroke-width="1.8"/>`
      // Beaker of electrolyte.
      body += `<path d="M 124 ${Y(112)} L 132 ${Y(244)} L 248 ${Y(244)} L 256 ${Y(112)} Z" fill="${st.glass}" stroke="none"/>`
      body += `<rect x="128" y="${Y(146)}" width="124" height="98" fill="${st.water}"/>`
      body += `<path d="M 124 ${Y(112)} L 132 ${Y(244)} L 248 ${Y(244)} L 256 ${Y(112)}" fill="none" stroke="${p.text}" stroke-width="1.9" stroke-linejoin="round"/>`
      body += `<path d="M 138 ${Y(124)} L 143 ${Y(232)}" stroke="#ffffff" stroke-opacity="0.55" stroke-width="4" stroke-linecap="round"/>`
      body += line(128, Y(146), 252, Y(146), p.accent, 1.8)
      // Graphite electrodes dipping into the electrolyte, bubbles rising.
      body += `<rect x="145" y="${Y(92)}" width="10" height="118" fill="${st.neutral}" stroke="${p.text}" stroke-width="0.8"/>`
      body += `<rect x="225" y="${Y(92)}" width="10" height="118" fill="${st.neutral}" stroke="${p.text}" stroke-width="0.8"/>`
      const bubbles = [[136, 182], [162, 182], [140, 166], [160, 156], [218, 190], [242, 176], [220, 162], [240, 154]]
      for (const [cx, cy] of bubbles) body += `<circle cx="${cx}" cy="${Y(cy)}" r="3.4" fill="#ffffff" fill-opacity="0.45" stroke="${p.accent}" stroke-width="1.3"/><circle cx="${cx - 1.2}" cy="${Y(cy - 1.2)}" r="1" fill="#ffffff"/>`
      const anchors = [
        { id: 'anode', label: 'Anode (+)', side: 'left', x: 147, y: Y(122), aliases: ['positive_electrode'] },
        { id: 'electrolyte', label: 'Electrolyte', side: 'left', x: 142, y: Y(212), aliases: ['solution'] },
        { id: 'beaker', label: 'Beaker', side: 'left', x: 132, y: Y(238) },
        { id: 'power_supply', label: 'DC power supply', side: 'right', x: 218, y: Y(34), aliases: ['battery', 'power_pack', 'cell'] },
        { id: 'cathode', label: 'Cathode (-)', side: 'right', x: 233, y: Y(122), aliases: ['negative_electrode'] },
        { id: 'gas_bubbles', label: 'Gas bubbles', side: 'right', x: 240, y: Y(172), aliases: ['bubbles', 'gas'] },
      ]
      return { body, anchors }
    },
  })
}

export { arrow as templateArrow, line as templateLine, T as templateText, wrap as templateWrap, trunc as templateTrunc, W as TEMPLATE_W }
