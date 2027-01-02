// Cross-section / elevation-profile diagrams (Phase 3).
//
// The model supplies only the numbers and labels it was given: distance /
// elevation points along a transect, optional labelled layers under the
// surface (soil horizons, rock strata) and optional features on the line
// (river, town, peak, sea...). Everything is plotted here in code, so the
// profile shape is exactly the data. Layers are drawn as proportional bands
// under the surface (school cross-sections are schematic vertically), and
// the caption states the vertical exaggeration when the units allow it to
// be worked out, so students are never misled about the scale.

const FONT = "system-ui, -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif"
const W = 380

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))
const r1 = (n) => Math.round(n * 10) / 10
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const num = (v) => {
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}
const fmt = (v) => {
  if (!Number.isFinite(v)) return '?'
  if (Math.abs(v) < 1e-9) return '0'
  return String(Number(v.toPrecision(4)))
}

function T(x, y, label, { size = 12, anchor = 'middle', weight = 400, fill, italic, halo } = {}) {
  const attrs = `x="${r1(clamp(x, 2, W - 2))}" y="${r1(y)}" text-anchor="${anchor}" font-size="${size}" font-weight="${weight}"${italic ? ' font-style="italic"' : ''} font-family="${FONT}"`
  // Halo as a stroked copy underneath (paint-order is not honoured by
  // every SVG renderer, and a stroke painted over the fill hides the text).
  const under = halo ? `<text ${attrs} stroke="${halo}" stroke-width="3.6" stroke-linejoin="round" fill="${halo}">${esc(label)}</text>` : ''
  return `${under}<text ${attrs} fill="${fill}">${esc(label)}</text>`
}
const line = (x1, y1, x2, y2, stroke, w = 1.5, dash) =>
  `<line x1="${r1(x1)}" y1="${r1(y1)}" x2="${r1(x2)}" y2="${r1(y2)}" stroke="${stroke}" stroke-width="${w}" stroke-linecap="round"${dash ? ` stroke-dasharray="${dash}"` : ''}/>`

// Distance/elevation points from the spec, in the shapes a model naturally
// writes. Sorted by distance; duplicate distances keep the last value.
// Values are only ever the spec's own numbers — nothing is invented here.
export function profilePoints(spec) {
  const raw = Array.isArray(spec?.points) ? spec.points
    : Array.isArray(spec?.profile) ? spec.profile
      : Array.isArray(spec?.elevations) ? spec.elevations : []
  const byDistance = new Map()
  for (const item of raw.slice(0, 40)) {
    let d = null
    let e = null
    let label = ''
    if (Array.isArray(item)) {
      d = num(item[0]); e = num(item[1]); label = String(item[2] || '')
    } else if (item && typeof item === 'object') {
      d = num(item.d ?? item.distance ?? item.x ?? item.km)
      e = num(item.e ?? item.elevation ?? item.height ?? item.y ?? item.m)
      label = String(item.label || item.name || '')
    }
    if (d === null || e === null) continue
    byDistance.set(d, { d, e, label: label.slice(0, 32) })
  }
  return [...byDistance.values()].sort((a, b) => a.d - b.d)
}

// Labelled layers under the surface. "thickness" is the band thickness;
// "depth" is read as the depth of the band's bottom. Only the proportions
// are used for drawing (see header), so any consistent unit works.
export function profileLayers(spec) {
  const raw = Array.isArray(spec?.layers) ? spec.layers
    : Array.isArray(spec?.strata) ? spec.strata
      : Array.isArray(spec?.horizons) ? spec.horizons : []
  const layers = []
  let cumulative = 0
  for (const item of raw.slice(0, 8)) {
    const label = String(typeof item === 'string' ? item : item?.label || item?.name || '').trim().slice(0, 36)
    if (!label) continue
    let thickness = typeof item === 'object' && item ? num(item.thickness ?? item.thick) : null
    if (thickness === null && typeof item === 'object' && item) {
      const depth = num(item.depth ?? item.bottom)
      if (depth !== null && depth > cumulative) thickness = depth - cumulative
    }
    if (thickness === null || thickness <= 0) thickness = 1
    cumulative += thickness
    layers.push({ label, thickness, pattern: String(item?.pattern || '').toLowerCase() })
  }
  return layers
}

const FEATURE_KINDS = [
  [/river|stream/i, 'river'], [/sea|ocean|coast|shore/i, 'sea'], [/lake/i, 'lake'],
  [/town|city|village|settlement/i, 'town'], [/peak|summit|mountain|hill/i, 'peak'],
  [/forest|wood/i, 'forest'], [/fault/i, 'fault'], [/valley/i, 'valley'],
  [/cliff/i, 'cliff'], [/road/i, 'road'], [/mine|quarry/i, 'mine'],
]
export function profileFeatures(spec) {
  const raw = Array.isArray(spec?.features) ? spec.features : []
  const out = []
  for (const item of raw.slice(0, 10)) {
    if (!item || typeof item !== 'object') continue
    const at = num(item.at ?? item.d ?? item.distance ?? item.x)
    const label = String(item.label || item.name || '').trim().slice(0, 34)
    if (at === null || !label) continue
    const kindText = String(item.kind || label)
    const kind = FEATURE_KINDS.find(([re]) => re.test(kindText))?.[1] || 'marker'
    out.push({ at, label, kind })
  }
  return out.sort((a, b) => a.at - b.at)
}

// Vertical exaggeration, when both units are lengths we can convert:
// (pixels per metre vertically) / (pixels per metre horizontally).
const UNIT_METRES = { m: 1, metre: 1, metres: 1, meter: 1, meters: 1, km: 1000, kilometre: 1000, kilometres: 1000, kilometer: 1000, kilometers: 1000, cm: 0.01, mm: 0.001 }
export function verticalExaggeration(spec, plotW, plotH, dRange, eRange) {
  const du = UNIT_METRES[String(spec?.distanceUnit || spec?.xunit || '').trim().toLowerCase()]
  const eu = UNIT_METRES[String(spec?.elevationUnit || spec?.yunit || spec?.unit || '').trim().toLowerCase()]
  if (!du || !eu || !(dRange > 0) || !(eRange > 0) || !(plotW > 0) || !(plotH > 0)) return null
  const ve = (plotH / (eRange * eu)) / (plotW / (dRange * du))
  return Number.isFinite(ve) && ve > 0 ? ve : null
}

function niceTicks(min, max, count = 5) {
  if (!(max > min)) return [min]
  const rawStep = (max - min) / count
  const mag = 10 ** Math.floor(Math.log10(rawStep))
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= rawStep) || 10 * mag
  const ticks = []
  for (let v = Math.ceil(min / step) * step; v <= max + step * 1e-9 && ticks.length < 9; v += step) {
    ticks.push(Math.round(v / step) * step)
  }
  return ticks.length ? ticks : [min, max]
}

let profileSequence = 0
const PATTERNS = ['dots', 'diagonal', 'cross', 'horizontal', 'bricks', 'waves']
function patternDef(id, kind, colour) {
  const stroke = `stroke="${colour}" stroke-opacity="0.45" stroke-width="1"`
  const inner = {
    dots: `<circle cx="3" cy="3" r="1.3" fill="${colour}" fill-opacity="0.5"/><circle cx="10" cy="10" r="1.3" fill="${colour}" fill-opacity="0.5"/>`,
    diagonal: `<path d="M -3 3 L 3 -3 M 0 13 L 13 0 M 10 16 L 16 10" fill="none" ${stroke}/>`,
    cross: `<path d="M 0 6.5 L 13 6.5 M 6.5 0 L 6.5 13" fill="none" ${stroke}/>`,
    horizontal: `<path d="M 0 3.5 L 14 3.5 M 0 10.5 L 14 10.5" fill="none" ${stroke}/>`,
    bricks: `<path d="M 0 0 L 16 0 M 0 7 L 16 7 M 0 14 L 16 14 M 8 0 L 8 7 M 0 7 L 0 14 M 16 7 L 16 14" fill="none" ${stroke}/>`,
    waves: `<path d="M 0 7 q 4 -5 8 0 q 4 5 8 0" fill="none" ${stroke}/>`,
  }[kind] || ''
  const size = kind === 'bricks' ? 16 : kind === 'waves' ? 16 : 13
  return `<pattern id="${id}" width="${size}" height="${size}" patternUnits="userSpaceOnUse">${inner}</pattern>`
}

function featureIcon(kind, x, y, p) {
  switch (kind) {
    case 'river':
    case 'lake':
      return `<path d="M ${r1(x - 11)} ${r1(y + 3)} q 5.5 -6 11 0 q 5.5 6 11 0" fill="none" stroke="${p.accent}" stroke-width="2.4" stroke-linecap="round"/>`
    case 'sea':
      return [0, 6].map((dy) => `<path d="M ${r1(x - 13)} ${r1(y + dy)} q 6.5 -6 13 0 q 6.5 6 13 0" fill="none" stroke="${p.accent}" stroke-width="2.2" stroke-linecap="round"/>`).join('')
    case 'town':
      return `<rect x="${r1(x - 9)}" y="${r1(y - 9)}" width="8" height="9" fill="${p.sub}" fill-opacity="0.75"/><rect x="${r1(x + 1)}" y="${r1(y - 13)}" width="8" height="13" fill="${p.text}" fill-opacity="0.8"/>`
    case 'peak':
      return `<polygon points="${r1(x)},${r1(y - 13)} ${r1(x - 9)},${r1(y)} ${r1(x + 9)},${r1(y)}" fill="${p.sub}" fill-opacity="0.55" stroke="${p.text}" stroke-width="1.2" stroke-linejoin="round"/><polygon points="${r1(x)},${r1(y - 13)} ${r1(x - 3.4)},${r1(y - 7.5)} ${r1(x + 3.4)},${r1(y - 7.5)}" fill="${p.bg}"/>`
    case 'forest':
      return [-9, 0, 9].map((dx, i) => `<polygon points="${r1(x + dx)},${r1(y - 12 - (i === 1 ? 3 : 0))} ${r1(x + dx - 5)},${r1(y)} ${r1(x + dx + 5)},${r1(y)}" fill="${p.accent}" fill-opacity="0.75"/>`).join('')
    case 'fault':
      return line(x, y, x + 12, y + 52, p.text, 1.8, '5 4')
    case 'cliff':
      return line(x, y, x, y + 26, p.text, 2.4) + [6, 14, 22].map((dy) => line(x, y + dy, x + 7, y + dy - 3, p.sub, 1.2)).join('')
    case 'mine':
      return `<polygon points="${r1(x)},${r1(y - 10)} ${r1(x - 8)},${r1(y)} ${r1(x + 8)},${r1(y)}" fill="none" stroke="${p.text}" stroke-width="1.6" stroke-linejoin="round"/>` + line(x, y - 10, x, y, p.sub, 1.2)
    case 'road':
      return line(x - 10, y + 2, x + 10, y + 2, p.text, 3) + line(x - 10, y + 2, x + 10, y + 2, p.bg, 1.1, '4 3')
    default:
      return `<circle cx="${r1(x)}" cy="${r1(y)}" r="4" fill="${p.accent}" stroke="${p.bg}" stroke-width="1.8"/>`
  }
}

// ---------------------------------------------------------------------------
// Schematic river-valley cross-section. When the question names valley
// features (floodplain, levees, terraces...) but gives no numeric transect
// data, the drawing must be a labelled schematic — never a profile with
// invented elevations, and never a straight slope missing the floodplain.
// This fixed template puts every named feature in its correct relative
// position: terraces as benches on the valley sides above the floodplain,
// levees as raised banks beside the channel, the flat floodplain between
// them, and the river channel at the lowest point. Axes carry no numbers.
// ---------------------------------------------------------------------------
const VALLEY_FEATURES = [
  [/\bterraces?\b/i, 'Terrace'],
  [/\bflood[-\s]?plain\b/i, 'Floodplain'],
  [/\blevees?\b|\blevées?\b/i, 'Levee'],
  [/\b(?:river\s+)?channel\b/i, 'River channel'],
  [/\bvalley\s+(?:side|slope|wall)\b|\bbluff\b/i, 'Valley side'],
  [/\bmeander\b/i, 'Meander'],
  [/\boxbow\b/i, 'Oxbow lake'],
  [/\balluvium\b|\balluvial\b/i, 'Alluvium'],
]

export function valleyFeaturesNamed(text) {
  const found = []
  for (const [re, label] of VALLEY_FEATURES) {
    if (re.test(String(text || '')) && !found.includes(label)) found.push(label)
  }
  return found
}

function specValleyText(spec) {
  const bits = [spec?.title, spec?.template, spec?.kind]
  for (const f of Array.isArray(spec?.features) ? spec.features : []) {
    bits.push(typeof f === 'string' ? f : f?.label || f?.name || f?.kind)
  }
  for (const l of Array.isArray(spec?.labels) ? spec.labels : []) bits.push(typeof l === 'string' ? l : l?.label || l?.name)
  return bits.filter(Boolean).join(' ')
}

export function isRiverValleySpec(spec) {
  if (!spec || typeof spec !== 'object') return false
  if (/river[_\s-]?valley|valley[_\s-]?cross/i.test(String(spec.template || spec.kind || ''))) return true
  const named = valleyFeaturesNamed(specValleyText(spec))
  const core = named.filter((n) => ['Terrace', 'Floodplain', 'Levee'].includes(n))
  return core.length >= 2 || (core.length >= 1 && /\bvalley\b/i.test(specValleyText(spec)))
}

// A believable valley profile: lowest near the middle, both ends clearly
// higher. A monotonic slope (the invented-elevation failure) is not one.
export function profileShapeIsValley(points) {
  if (!Array.isArray(points) || points.length < 3) return false
  const es = points.map((q) => q.e)
  const range = Math.max(...es) - Math.min(...es)
  if (!(range > 0)) return false
  const minAt = es.indexOf(Math.min(...es))
  const frac = minAt / (points.length - 1)
  if (frac < 0.15 || frac > 0.85) return false
  const leftHigh = Math.max(...es.slice(0, minAt + 1))
  const rightHigh = Math.max(...es.slice(minAt))
  return leftHigh - Math.min(...es) >= range * 0.35 && rightHigh - Math.min(...es) >= range * 0.35
}

function riverValleySection(spec, p) {
  const named = valleyFeaturesNamed(specValleyText(spec))
  const show = new Set(named.length ? named : ['Terrace', 'Floodplain', 'Levee', 'River channel'])
  show.add('River channel')
  const title = String(spec.title || 'Cross-section of a river valley').slice(0, 70)
  const titleLines = title.length <= 46 ? [title] : [title.slice(0, 46).trimEnd(), title.slice(46, 92).trim()]
  const top = 40 + (titleLines.length - 1) * 17
  const H = top + 252
  const uid = `radius-valley-${++profileSequence}`
  // Surface from left plateau to right plateau (x, y; y down). Terraces are
  // flat benches part-way down each side (different heights, as in real
  // valleys), then the flat floodplain, a raised levee bank, and the
  // channel cut below floodplain level at the centre.
  const surface = [
    [42, 82], [72, 82], [90, 106], [124, 106], [146, 150], [162, 150],
    [170, 139], [180, 139], [186, 166], [198, 166], [204, 139], [214, 139],
    [222, 150], [238, 150], [256, 124], [290, 124], [308, 94], [342, 94],
  ].map(([x, y]) => [x, y + top - 40])
  const bottom = top + 196
  const surfacePath = surface.map(([x, y], i) => `${i ? 'L' : 'M'} ${x} ${r1(y)}`).join(' ')
  const bodyPath = `${surfacePath} L 342 ${bottom} L 42 ${bottom} Z`
  const at = (i) => surface[i]
  let body = titleLines.map((t, i) => T(W / 2, 22 + i * 17, t, { size: 14, weight: 700, fill: p.text })).join('')
  body += `<defs><linearGradient id="${uid}-terrain" x1="0" y1="0" x2="0" y2="1">`
    + `<stop offset="0" stop-color="${p.accent}" stop-opacity="0.45"/>`
    + `<stop offset="0.5" stop-color="${p.accent}" stop-opacity="0.22"/>`
    + `<stop offset="1" stop-color="${p.sub}" stop-opacity="0.32"/></linearGradient>`
    + `<clipPath id="${uid}-clip"><path d="${bodyPath}"/></clipPath></defs>`
  // Schematic axes: arrows and words only, no invented numbers.
  body += line(42, bottom, 342, bottom, p.text, 1.6)
  body += line(42, top + 18, 42, bottom, p.text, 1.2)
  body += `<polygon points="42,${top + 12} 38,${top + 22} 46,${top + 22}" fill="${p.text}"/>`
  body += `<text x="16" y="${r1(top + 108)}" text-anchor="middle" font-size="11" font-weight="600" fill="${p.text}" font-family="${FONT}" transform="rotate(-90 16 ${r1(top + 108)})">Height (schematic)</text>`
  body += T(192, bottom + 20, 'Distance across the valley (schematic — not to scale)', { size: 11, weight: 600, fill: p.text })
  // Terrain, floodplain alluvium tint, and water in the channel.
  body += `<path d="${bodyPath}" fill="url(#${uid}-terrain)"/>`
  const fpY = at(4)[1]
  body += `<g clip-path="url(#${uid}-clip)"><rect x="140" y="${r1(fpY)}" width="104" height="${r1(bottom - fpY)}" fill="${p.accent}" fill-opacity="0.16"/></g>`
  const waterY = at(8)[1] - 7
  body += `<path d="M ${at(7)[0] + 3} ${r1(waterY)} L ${at(10)[0] - 3} ${r1(waterY)} L ${at(9)[0]} ${r1(at(9)[1])} L ${at(8)[0]} ${r1(at(8)[1])} Z" fill="${p.accent}" fill-opacity="0.75"/>`
  body += `<path d="M ${at(7)[0] + 4} ${r1(waterY - 2)} q 5 -4 10 0 q 5 4 10 0" fill="none" stroke="${p.accent}" stroke-width="2" stroke-linecap="round"/>`
  body += `<path d="${surfacePath}" fill="none" stroke="${p.text}" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round"/>`
  // Labels with leader lines, fixed clear positions (never overlapping).
  const label = (x, y, text, anchorX, anchorY) => {
    body += line(anchorX, anchorY, x, y + 4, p.sub, 1)
    body += `<circle cx="${anchorX}" cy="${anchorY}" r="2.4" fill="${p.text}"/>`
    body += T(x, y, text, { size: 11.5, weight: 700, fill: p.text, halo: p.bg })
  }
  if (show.has('Terrace')) {
    label(104, top + 34, 'Terrace', 106, at(2)[1])
    label(276, top + 58, 'Terrace', 272, at(14)[1])
  }
  if (show.has('Valley side')) label(66, top + 128, 'Valley side', 82, at(1)[1] + 12)
  if (show.has('Floodplain')) label(122, top + 142, 'Floodplain', 154, fpY)
  if (show.has('Levee')) label(248, top + 98, 'Levee', 209, at(10)[1])
  if (show.has('Alluvium')) label(238, top + 168, 'Alluvium', 230, fpY + 22)
  if (show.has('Oxbow lake')) label(112, top + 168, 'Oxbow lake', 140, fpY + 16)
  // River channel label under the channel, leader up to the water.
  body += line(192, at(8)[1] + 2, 192, bottom - 26, p.sub, 1)
  body += T(192, bottom - 12, 'River channel', { size: 11.5, weight: 700, fill: p.text, halo: p.bg })
  return {
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${Math.round(H)}" width="100%" role="img" font-family="${FONT}">${body}</svg>`,
    width: W,
    height: H,
    schematicValley: true,
  }
}

export function crossSection(spec, p) {
  const points = profilePoints(spec)
  // Named valley features without a believable numeric valley profile get
  // the deterministic schematic template: a monotonic slope or invented
  // elevations must never stand in for a floodplain/levee/terrace valley.
  // An exact profile with units and a real valley shape is kept unchanged.
  if (isRiverValleySpec(spec)) {
    const hasUnits = !!(spec.distanceUnit || spec.elevationUnit || spec.xunit || spec.yunit || spec.unit)
    if (points.length < 2 || !profileShapeIsValley(points) || !hasUnits) {
      return riverValleySection(spec, p)
    }
  }
  const layers = profileLayers(spec)
  const features = profileFeatures(spec)
  if (points.length < 2 && !layers.length) {
    throw new Error('A cross-section needs distance/elevation points or labelled layers.')
  }
  const layersOnly = points.length < 2
  const title = String(spec.title || (layersOnly ? 'Cross-section' : 'Cross-section profile')).slice(0, 70)
  const titleLines = title.length <= 46 ? [title] : [title.slice(0, 46).trimEnd(), title.slice(46, 92).trim()]
  const top = 34 + (titleLines.length - 1) * 17
  const plotH = 196
  const bottom = top + plotH
  const left = layersOnly ? 34 : 52
  const rightMargin = layers.length ? 96 : 18
  const plotW = W - left - rightMargin
  const H = bottom + 46
  const uid = `radius-profile-${++profileSequence}`

  const dMin = layersOnly ? 0 : points[0].d
  const dMax = layersOnly ? 1 : points[points.length - 1].d
  let eMin = layersOnly ? 0 : Math.min(...points.map((q) => q.e))
  let eMax = layersOnly ? 1 : Math.max(...points.map((q) => q.e))
  if (eMax === eMin) { eMax += 1; eMin -= 1 }
  const ePad = (eMax - eMin) * 0.14
  eMax += ePad
  eMin -= ePad * 1.6
  const X = (d) => left + ((d - dMin) / Math.max(1e-9, dMax - dMin)) * plotW
  const Y = (e) => layersOnly ? top : bottom - ((e - eMin) / (eMax - eMin)) * plotH
  const surfaceAt = (d) => {
    if (layersOnly) return top
    if (d <= points[0].d) return Y(points[0].e)
    for (let i = 1; i < points.length; i++) {
      if (d <= points[i].d) {
        const a = points[i - 1]
        const b = points[i]
        const t = (d - a.d) / Math.max(1e-9, b.d - a.d)
        return Y(a.e + (b.e - a.e) * t)
      }
    }
    return Y(points[points.length - 1].e)
  }
  const surfacePts = layersOnly
    ? [[left, top], [left + plotW, top]]
    : points.map((q) => [X(q.d), Y(q.e)])
  const surfacePath = surfacePts.map(([x, y], i) => `${i ? 'L' : 'M'} ${r1(x)} ${r1(y)}`).join(' ')
  const bodyPath = `${surfacePath} L ${r1(left + plotW)} ${r1(bottom)} L ${r1(left)} ${r1(bottom)} Z`

  let defs = `<linearGradient id="${uid}-terrain" x1="0" y1="0" x2="0" y2="1">`
    + `<stop offset="0" stop-color="${p.accent}" stop-opacity="0.5"/>`
    + `<stop offset="0.45" stop-color="${p.accent}" stop-opacity="0.24"/>`
    + `<stop offset="1" stop-color="${p.sub}" stop-opacity="0.3"/></linearGradient>`
    + `<clipPath id="${uid}-clip"><path d="${bodyPath}"/></clipPath>`
  layers.forEach((layer, i) => {
    const kind = PATTERNS.includes(layer.pattern) ? layer.pattern : PATTERNS[i % PATTERNS.length]
    defs += patternDef(`${uid}-pat-${i}`, kind, p.text)
  })

  let body = titleLines.map((t, i) => T(W / 2, 22 + i * 17, t, { size: 14, weight: 700, fill: p.text })).join('')
  body += `<defs>${defs}</defs>`

  // Grid + axes (skipped for a layers-only soil/strata column).
  if (!layersOnly) {
    for (const tick of niceTicks(eMin, eMax, 5)) {
      const y = Y(tick)
      if (y < top - 2 || y > bottom + 2) continue
      body += line(left, y, left + plotW, y, p.grid, 1)
      body += T(left - 6, y + 4, fmt(tick), { size: 10, anchor: 'end', fill: p.sub })
    }
    for (const tick of niceTicks(dMin, dMax, 6)) {
      const x = X(tick)
      if (x < left - 2 || x > left + plotW + 2) continue
      body += line(x, top, x, bottom, p.grid, 0.7)
      body += T(x, bottom + 16, fmt(tick), { size: 10, fill: p.sub })
    }
    const distanceUnit = String(spec.distanceUnit || spec.xunit || '').trim()
    const elevationUnit = String(spec.elevationUnit || spec.yunit || spec.unit || '').trim()
    body += T(left + plotW / 2, bottom + 34, spec.xlabel || `Distance${distanceUnit ? ` (${distanceUnit})` : ''}`, { size: 11.5, weight: 600, fill: p.text })
    body += `<text x="14" y="${r1(top + plotH / 2)}" text-anchor="middle" font-size="11.5" font-weight="600" fill="${p.text}" font-family="${FONT}" transform="rotate(-90 14 ${r1(top + plotH / 2)})">${esc(spec.ylabel || `Elevation${elevationUnit ? ` (${elevationUnit})` : ''}`)}</text>`
  }

  // Terrain body, then proportional layer bands clipped inside it.
  body += `<path d="${bodyPath}" fill="url(#${uid}-terrain)"/>`
  if (layers.length) {
    const total = layers.reduce((s, l) => s + l.thickness, 0)
    // Boundaries follow the surface, compressed near it (fraction^1.5) so a
    // thin topsoil stays a skin instead of a third of the hillside.
    const depthFraction = (f) => Math.pow(f, 1.5)
    let used = 0
    let bands = ''
    const labelItems = []
    layers.forEach((layer, i) => {
      const from = depthFraction(used / total)
      used += layer.thickness
      const to = depthFraction(used / total)
      const topPts = surfacePts.map(([x, y]) => [x, y + from * (bottom - y)])
      const botPts = surfacePts.map(([x, y]) => [x, y + to * (bottom - y)]).reverse()
      const d = [...topPts, ...botPts].map(([x, y], j) => `${j ? 'L' : 'M'} ${r1(x)} ${r1(y)}`).join(' ') + ' Z'
      bands += `<path d="${d}" fill="${i % 2 ? p.sub : p.accent}" fill-opacity="${r1(0.34 - i * 0.03)}"/>`
      bands += `<path d="${d}" fill="url(#${uid}-pat-${i})"/>`
      if (i > 0) {
        bands += `<path d="${topPts.map(([x, y], j) => `${j ? 'L' : 'M'} ${r1(x)} ${r1(y)}`).join(' ')}" fill="none" stroke="${p.text}" stroke-opacity="0.55" stroke-width="1.2"/>`
      }
      // Leader anchor: the band's middle near the right side of the plot.
      const sampleD = dMin + (dMax - dMin) * 0.86
      const surfY = surfaceAt(sampleD)
      const bandY = surfY + ((from + to) / 2) * (bottom - surfY)
      labelItems.push({ label: layer.label, bandY })
    })
    // Labels in the right margin, de-collided with a minimum gap.
    const sorted = [...labelItems].sort((a, b) => a.bandY - b.bandY)
    let cursor = top + 10
    for (const item of sorted) {
      item.labelY = clamp(Math.max(item.bandY, cursor), top + 10, bottom - 6)
      cursor = item.labelY + 27
    }
    for (let i = sorted.length - 2; i >= 0; i--) {
      if (sorted[i].labelY > sorted[i + 1].labelY - 27) sorted[i].labelY = sorted[i + 1].labelY - 27
    }
    let labels = ''
    for (const item of labelItems) {
      labels += line(left + plotW + 2, clamp(item.bandY, top + 4, bottom - 2), left + plotW + 12, item.labelY - 3, p.sub, 1)
      const words = item.label.split(/\s+/)
      const lines = []
      let cur = ''
      for (const word of words) {
        if (cur && (cur + ' ' + word).length > 13) { lines.push(cur); cur = word } else cur = cur ? cur + ' ' + word : word
        if (lines.length === 2) break
      }
      if (lines.length < 2 && cur) lines.push(cur)
      lines.slice(0, 2).forEach((ln, j) => {
        labels += T(left + plotW + 15, item.labelY + j * 12 - (lines.length - 1) * 6, ln, { size: 10.5, weight: 600, anchor: 'start', fill: p.text })
      })
    }
    body += `<g clip-path="url(#${uid}-clip)">${bands}</g>${labels}`
  }

  // Sea level, when the profile crosses or touches it.
  const seaLevel = num(spec.seaLevel)
  if (!layersOnly && (seaLevel !== null || Math.min(...points.map((q) => q.e)) <= 0)) {
    const y = Y(seaLevel ?? 0)
    if (y > top && y < bottom) {
      body += line(left, y, left + plotW, y, p.accent, 1.6, '6 4')
      body += T(left + 5, y - 5, 'Sea level', { size: 10, weight: 600, anchor: 'start', fill: p.accent, halo: p.bg })
    }
  }

  // Surface line + data points + point labels.
  body += `<path d="${surfacePath}" fill="none" stroke="${p.text}" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round"/>`
  if (!layersOnly) {
    let lastLabelX = -Infinity
    let stagger = 0
    for (const q of points) {
      const x = X(q.d)
      const y = Y(q.e)
      body += `<circle cx="${r1(x)}" cy="${r1(y)}" r="3.2" fill="${p.bg}" stroke="${p.text}" stroke-width="1.8"/>`
      if (q.label) {
        stagger = x - lastLabelX < 64 ? stagger + 1 : 0
        lastLabelX = x
        body += T(clamp(x, left + 12, left + plotW - 12), Math.max(top + 10, y - 10 - (stagger % 2) * 14), q.label, { size: 10.5, weight: 600, fill: p.text, halo: p.bg })
      }
    }
  }

  // Features on the line, labels staggered so neighbours never collide.
  let lastFeatureX = -Infinity
  let featureRow = 0
  for (const feature of features) {
    if (!layersOnly && (feature.at < dMin || feature.at > dMax)) continue
    const x = layersOnly ? left + plotW / 2 : X(feature.at)
    const y = surfaceAt(feature.at)
    body += featureIcon(feature.kind, x, y, p)
    featureRow = x - lastFeatureX < 78 ? featureRow + 1 : 0
    lastFeatureX = x
    const labelY = Math.max(top + 10, y - 20 - (featureRow % 2) * 15)
    body += T(clamp(x, left + 30, left + plotW - 30), labelY, feature.label, { size: 10.5, weight: 700, fill: p.text, halo: p.bg })
  }

  body += line(left, bottom, left + plotW, bottom, p.text, 1.6)
  if (!layersOnly) body += line(left, top, left, bottom, p.text, 1.2)
  return {
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${Math.round(H)}" width="100%" role="img" font-family="${FONT}">${body}</svg>`,
    width: W,
    height: H,
    // For the caption: exact plot geometry so exaggeration can be stated.
    plot: { plotW, plotH, dRange: dMax - dMin, eRange: eMax - eMin },
  }
}

// ---------------------------------------------------------------------------
// Deterministic fallback: a cross-section worked out exactly from the
// student's own words. Only explicit distance/elevation pairs, or layer
// names the student listed in order, are used — values are never invented.
// Verb forms count (profiling, cross-sectioning, transecting), the Phase 2
// lesson. A leaf cross-section is a different template and never hijacked.
// ---------------------------------------------------------------------------
const PROFILE_WORDS = /\b(cross[-\s]?section\w*|profil\w*|transect\w*|long\s+profile|relief\s+profile|elevation\s+profile)\b/i
const SOIL_LAYERS = ['humus', 'topsoil', 'subsoil', 'weathered rock', 'parent material', 'bedrock']
const ROCK_LAYERS = ['sandstone', 'limestone', 'shale', 'mudstone', 'granite', 'basalt', 'clay', 'sand', 'gravel', 'coal', 'chalk', 'slate', 'marble', 'igneous rock', 'sedimentary rock', 'metamorphic rock']

export function profileFromQuestion(question) {
  const q = String(question || '')
  if (!q.trim() || /\bleaf\b/i.test(q)) return null
  if (!PROFILE_WORDS.test(q) && !/\bsoil\s+profile\b|\brock\s+layers?\b|\bstrata\b/i.test(q)) return null

  const distanceUnit = /\bkm\b|kilometres?|kilometers?/i.test(q) ? 'km' : /\bmiles?\b/i.test(q) ? 'miles' : ''
  const elevationUnit = /\bmetres?\b|\bmeters?\b|\bm\b/i.test(q) ? 'm' : /\bfeet\b|\bft\b/i.test(q) ? 'ft' : ''

  // "(0, 120), (5, 340), (10, 260)" style pairs.
  let pairs = [...q.matchAll(/\(\s*(-?\d+(?:\.\d+)?)\s*(?:km|m|miles?)?\s*[,;]\s*(-?\d+(?:\.\d+)?)\s*(?:km|m|ft|feet)?\s*\)/gi)]
    .map((m) => [Number(m[1]), Number(m[2])])
  // "0 km: 120 m, 5 km: 340 m" / "at 0 km, 120 m" style pairs.
  if (pairs.length < 3) {
    const colon = [...q.matchAll(/(?:^|[\s;,(])(\d+(?:\.\d+)?)\s*(?:km|miles?)\s*[:=]\s*(-?\d+(?:\.\d+)?)\s*(?:m|metres?|meters?|ft|feet)?\b/gi)]
      .map((m) => [Number(m[1]), Number(m[2])])
    if (colon.length >= 3) pairs = colon
  }
  // "distances 0, 5, 10 km and elevations 120, 340, 260 m" two lists.
  if (pairs.length < 3) {
    const dList = /distances?\s*(?:of|:|=)?\s*([\d.,\s]+?)\s*(?:km|miles?|m)\b/i.exec(q)
    const eList = /elevations?\s*(?:of|:|=)?\s*([\d.,\s-]+?)\s*(?:m|metres?|meters?|ft|feet)\b/i.exec(q)
    if (dList && eList) {
      const ds = dList[1].split(/[,\s]+/).filter(Boolean).map(Number).filter(Number.isFinite)
      const es = eList[1].split(/[,\s]+/).filter(Boolean).map(Number).filter(Number.isFinite)
      if (ds.length >= 3 && ds.length === es.length) pairs = ds.map((d, i) => [d, es[i]])
    }
  }
  const clean = pairs.filter(([d, e]) => Number.isFinite(d) && Number.isFinite(e))
  const monotonic = clean.every((pair, i) => i === 0 || pair[0] > clean[i - 1][0])
  if (clean.length >= 3 && monotonic) {
    return {
      type: 'cross_section',
      title: 'Cross-section profile',
      points: clean.slice(0, 40).map(([d, e]) => ({ d, e })),
      ...(distanceUnit ? { distanceUnit } : {}),
      ...(elevationUnit ? { elevationUnit } : {}),
    }
  }

  // Named river-valley features with no numeric transect data: the
  // deterministic schematic valley (terraces, floodplain, levees, channel
  // in their correct positions, no invented elevations). Numeric pairs
  // above win, so an exact-data cross-section is never replaced.
  const valleyNamed = valleyFeaturesNamed(q)
  const valleyCore = valleyNamed.filter((n) => ['Terrace', 'Floodplain', 'Levee'].includes(n))
  if (valleyCore.length >= 2 || (valleyCore.length >= 1 && /\bvalley\b/i.test(q))) {
    return {
      type: 'cross_section',
      template: 'river_valley',
      title: 'Cross-section of a river valley',
      features: valleyNamed.map((label) => ({ label })),
      caption: `Schematic cross-section of a river valley showing ${valleyNamed.map((n) => n.toLowerCase()).join(', ')} in their correct relative positions. It is not to scale and no elevations are given, so no heights are invented.`,
    }
  }

  // Layers named in order: "soil profile showing topsoil, subsoil and
  // bedrock" / "cross-section of sandstone over limestone over shale".
  const lower = q.toLowerCase()
  const named = [...SOIL_LAYERS, ...ROCK_LAYERS]
    .map((name) => ({ name, at: lower.indexOf(name) }))
    .filter((hit) => hit.at >= 0)
    .sort((a, b) => a.at - b.at)
  const unique = [...new Map(named.map((hit) => [hit.name, hit])).values()]
  if (unique.length >= 2) {
    return {
      type: 'cross_section',
      title: /\bsoil\b/i.test(q) ? 'Soil profile' : 'Geological cross-section',
      layers: unique.slice(0, 8).map((hit) => ({ label: hit.name.replace(/^./, (c) => c.toUpperCase()) })),
    }
  }
  return null
}

// Vertical exaggeration for the caption, using the same plot geometry as
// the renderer above (kept in step by the tests).
export function exaggerationFor(spec) {
  const points = profilePoints(spec)
  if (points.length < 2) return null
  const layers = profileLayers(spec)
  const left = 52
  const plotW = W - left - (layers.length ? 96 : 18)
  const plotH = 196
  let eMin = Math.min(...points.map((q) => q.e))
  let eMax = Math.max(...points.map((q) => q.e))
  if (eMax === eMin) { eMax += 1; eMin -= 1 }
  const ePad = (eMax - eMin) * 0.14
  eMax += ePad
  eMin -= ePad * 1.6
  return verticalExaggeration(spec, plotW, plotH, points[points.length - 1].d - points[0].d, eMax - eMin)
}
