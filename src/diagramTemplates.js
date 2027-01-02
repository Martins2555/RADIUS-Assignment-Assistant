// Labelled-template diagrams (Phase 2): a fixed outline drawn in code with
// named anchor points. The model only assigns label text to anchors (or picks
// from the built-in label bank); leader lines and label slots are laid out in
// code, so labels can never overlap each other or leave the canvas the way
// free-form sketch/SVG coordinates do. Simple line art in theme colours,
// sized for a phone: labels sit in left/right columns either side of the
// drawing, at most two short lines each.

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
  return `<text x="${r1(clamp(x, 2, W - 2))}" y="${r1(y)}" text-anchor="${anchor}" font-size="${size}" font-weight="${weight}"${italic ? ' font-style="italic"' : ''}${halo ? ` stroke="${halo}" stroke-width="4" stroke-linejoin="round" paint-order="stroke"` : ''} fill="${fill}" font-family="${FONT}">${esc(label)}</text>`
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
  return shown.map((a) => ({ ...a, text: text.get(a.id), lines: wrapLabel(text.get(a.id)) }))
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
const mitochondria = (p, cx, cy, rot = 0) =>
  `<g transform="rotate(${rot} ${cx} ${cy})"><ellipse cx="${cx}" cy="${cy}" rx="13" ry="7" fill="${p.accent}" fill-opacity="0.14" stroke="${p.text}" stroke-width="1.4"/>` +
  `<path d="M ${cx - 9} ${cy} q 4 -5 8 0 q 4 5 8 0" fill="none" stroke="${p.sub}" stroke-width="1.2"/></g>`
const chloroplast = (p, cx, cy, rot = 0) =>
  `<g transform="rotate(${rot} ${cx} ${cy})"><ellipse cx="${cx}" cy="${cy}" rx="17" ry="9" fill="${p.accent}" fill-opacity="0.35" stroke="${p.accent}" stroke-width="1.5"/>` +
  [-8, 0, 8].map((dx) => line(cx + dx, cy - 5, cx + dx, cy + 5, p.accent, 1.2)).join('') + '</g>'
const ribosomes = (p, pts) => pts.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="2.2" fill="${p.sub}"/>`).join('')
const nucleusShape = (p, cx, cy, r) =>
  `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${p.accent}" fill-opacity="0.12" stroke="${p.text}" stroke-width="1.7"/>` +
  `<circle cx="${cx}" cy="${cy}" r="${r1(r * 0.82)}" fill="none" stroke="${p.sub}" stroke-width="1" stroke-dasharray="3 3"/>` +
  `<circle cx="${cx + r * 0.18}" cy="${cy - r * 0.1}" r="${r1(r * 0.3)}" fill="${p.accent}"/>`

// ---------------------------------------------------------------------------
// Plant cell
// ---------------------------------------------------------------------------
export function plantCell(spec, p) {
  return renderLabelledTemplate(spec, p, {
    defaultTitle: 'Plant cell',
    contentHeight: 252,
    draw: (dy) => {
      const Y = (y) => y + dy
      let body = ''
      body += `<rect x="124" y="${Y(16)}" width="132" height="220" rx="28" fill="${p.accent}" fill-opacity="0.05" stroke="${p.text}" stroke-width="2.4"/>`
      body += `<rect x="132" y="${Y(24)}" width="116" height="204" rx="23" fill="none" stroke="${p.sub}" stroke-width="1.3"/>`
      // Large central vacuole, nucleus pushed to one side.
      body += `<ellipse cx="183" cy="${Y(132)}" rx="33" ry="64" fill="${p.accent}" fill-opacity="0.13" stroke="${p.accent}" stroke-width="1.6"/>`
      body += nucleusShape(p, 226, Y(74), 20)
      body += chloroplast(p, 150, Y(54), -28)
      body += chloroplast(p, 148, Y(202), 24)
      body += chloroplast(p, 224, Y(198), -18)
      body += mitochondria(p, 141, Y(128), 18)
      body += mitochondria(p, 230, Y(138), -24)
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
      let body = ''
      // Irregular rounded outline: only a membrane, no rigid wall.
      body += `<path d="M 190 ${Y(22)} C 232 ${Y(20)} 260 ${Y(58)} 258 ${Y(104)} C 256 ${Y(150)} 244 ${Y(196)} 208 ${Y(220)} C 176 ${Y(240)} 134 ${Y(228)} 124 ${Y(186)} C 114 ${Y(144)} 120 ${Y(92)} 140 ${Y(56)} C 154 ${Y(32)} 168 ${Y(24)} 190 ${Y(22)} Z" fill="${p.accent}" fill-opacity="0.05" stroke="${p.text}" stroke-width="2"/>`
      body += nucleusShape(p, 190, Y(118), 30)
      body += mitochondria(p, 148, Y(74), -20)
      body += mitochondria(p, 226, Y(170), 26)
      body += `<circle cx="236" cy="${Y(82)}" r="10" fill="${p.accent}" fill-opacity="0.18" stroke="${p.text}" stroke-width="1.3"/>` +
        ribosomes(p, [[232, Y(79)], [240, Y(85)], [235, Y(87)]])
      body += `<ellipse cx="234" cy="${Y(132)}" rx="11" ry="9" fill="${p.accent}" fill-opacity="0.13" stroke="${p.accent}" stroke-width="1.4"/>`
      // Golgi body: stacked curved membranes.
      body += [0, 7, 14].map((o) => `<path d="M ${132 + o / 2} ${Y(188 + o)} q 18 10 36 0" fill="none" stroke="${p.sub}" stroke-width="1.6"/>`).join('')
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
      let body = ''
      // Waxy cuticle + upper epidermis.
      body += line(x0, Y(24), x1, Y(24), p.accent, 3.4)
      body += `<rect x="${x0}" y="${Y(28)}" width="${x1 - x0}" height="22" fill="none" stroke="${p.text}" stroke-width="1.6"/>`
      for (let x = x0 + 18; x < x1; x += 18) body += line(x, Y(28), x, Y(50), p.sub, 1)
      // Palisade mesophyll: tall cells packed with chloroplasts.
      body += `<rect x="${x0}" y="${Y(50)}" width="${x1 - x0}" height="62" fill="${p.accent}" fill-opacity="0.07" stroke="${p.text}" stroke-width="1.4"/>`
      for (let x = x0 + 16; x < x1; x += 16) body += line(x, Y(50), x, Y(112), p.sub, 1)
      for (let x = x0 + 8; x < x1; x += 16) {
        body += `<circle cx="${x - 3}" cy="${Y(66)}" r="3" fill="${p.accent}"/><circle cx="${x + 3}" cy="${Y(84)}" r="3" fill="${p.accent}"/><circle cx="${x - 3}" cy="${Y(100)}" r="3" fill="${p.accent}"/>`
      }
      // Spongy mesophyll: loose round cells with air spaces, vein in the middle.
      body += `<rect x="${x0}" y="${Y(112)}" width="${x1 - x0}" height="80" fill="none" stroke="${p.text}" stroke-width="1.4"/>`
      const spongy = [[136, 132], [158, 124], [224, 126], [246, 138], [134, 162], [156, 176], [228, 174], [248, 166], [140, 186], [240, 188]]
      for (const [cx, cy] of spongy) {
        body += `<circle cx="${cx}" cy="${Y(cy)}" r="11" fill="${p.accent}" fill-opacity="0.1" stroke="${p.sub}" stroke-width="1.2"/>`
        body += `<circle cx="${cx - 3}" cy="${Y(cy - 2)}" r="2.4" fill="${p.accent}"/><circle cx="${cx + 4}" cy="${Y(cy + 3)}" r="2.4" fill="${p.accent}"/>`
      }
      // Vein (vascular bundle): xylem above, phloem below.
      body += `<circle cx="190" cy="${Y(152)}" r="21" fill="${p.bg}" stroke="${p.text}" stroke-width="1.6"/>`
      body += [[182, 142], [194, 140], [188, 150]].map(([cx, cy]) => `<circle cx="${cx}" cy="${Y(cy)}" r="5.5" fill="none" stroke="${p.accent}" stroke-width="1.6"/>`).join('')
      body += [[182, 162], [194, 164], [188, 170]].map(([cx, cy]) => `<circle cx="${cx}" cy="${Y(cy)}" r="4" fill="${p.accent}" fill-opacity="0.4" stroke="${p.sub}" stroke-width="1"/>`).join('')
      // Lower epidermis with a stoma between two guard cells.
      body += `<rect x="${x0}" y="${Y(192)}" width="${x1 - x0}" height="22" fill="${p.accent}" fill-opacity="0.06"/>`
      body += line(x0, Y(192), x0, Y(214), p.text, 1.6) + line(x1, Y(192), x1, Y(214), p.text, 1.6)
      body += line(x0, Y(192), 176, Y(192), p.text, 1.6) + line(204, Y(192), x1, Y(192), p.text, 1.6)
      body += line(x0, Y(214), 176, Y(214), p.text, 1.6) + line(204, Y(214), x1, Y(214), p.text, 1.6)
      for (let x = x0 + 18; x < x1; x += 18) if (x < 172 || x > 208) body += line(x, Y(192), x, Y(214), p.sub, 1)
      body += `<ellipse cx="181" cy="${Y(203)}" rx="7" ry="11" fill="${p.accent}" fill-opacity="0.3" stroke="${p.accent}" stroke-width="1.5"/>`
      body += `<ellipse cx="199" cy="${Y(203)}" rx="7" ry="11" fill="${p.accent}" fill-opacity="0.3" stroke="${p.accent}" stroke-width="1.5"/>`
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

export { arrow as templateArrow, line as templateLine, T as templateText, wrap as templateWrap, trunc as templateTrunc, W as TEMPLATE_W }
