// One place that turns whatever the AI wrote for a drawing into a clean,
// canonical block, and makes sure the student NEVER sees raw JSON, a stuck
// "Drawing..." card or an error message. It runs on the server (final pass,
// before the reply is sent) and in the app (while the reply streams in).
//
// It finds the drawing however it was written: a ```diagram fence, a fence
// with another language name, single backticks, a leading word "diagram",
// no wrapper at all, pretty-printed, one line, or cut off half way. Every
// drawing is checked by really drawing it. The output is always:
//     ```diagram  <one line of valid JSON>  ```      (or ```graph)
//
// Final pass extras (the server):
//   - a cut-off drawing is repaired when possible;
//   - a drawing that cannot be drawn is replaced by a safe one worked out from
//     the question (a Miller plane, a plotted equation) or removed quietly;
//   - if the student asked for a drawing and none came, one is added when it
//     can be worked out exactly (see autoDraw).
import { inferType, renderDiagram } from './diagrams.js'
import { aliasFor, KNOWN_TYPES, FALLBACK_ORDER } from './diagramRegistry.js'
import { renderGraph, compileExpr } from './graphs.js'
import { mapFromQuestion } from './diagramMaps.js'
import { profileFromQuestion } from './diagramProfile.js'
import { parseLoose } from './jsonLoose.js'

const KNOWN = KNOWN_TYPES
const PLAIN = new Set(['', 'json', 'jsonc', 'json5', 'javascript', 'js', 'text', 'plaintext', 'txt', 'diagram', 'graph', 'draw', 'drawing'])
const CODE_LANGS = new Set(['python', 'py', 'java', 'c', 'cpp', 'c++', 'csharp', 'cs', 'go', 'rust', 'php', 'ruby', 'sql', 'bash', 'sh', 'shell', 'html', 'css', 'xml', 'yaml', 'yml', 'matlab', 'r', 'kotlin', 'swift', 'latex', 'tex', 'markdown', 'md', 'ts', 'typescript', 'tsx', 'jsx', 'scala', 'dart', 'lua', 'perl'])
// First keys that can start a drawing object written without a fence. Graph
// specs often start with "title", which used to slip past detection entirely
// and reach the student as raw JSON text. Widening this is safe: readRegion
// still checks isDrawingSpec and leaves non-drawings untouched.
const KEYS = 'type|layout|parts|source|supports|loads|forces|curves|series|functions|title|points|xlabel|ylabel|events|steps|stages|sets|parents|parent1|root|segments|angles|circles|bearings|bins|groups|demand|supply|frontier|layers|overlay|routes'
const DRAWING_START = new RegExp('["\']?(?:' + KEYS + ')["\']?\\s*:')
// Same colours the exported image uses; only used to test that a drawing works.
const CHECK_PAL = { text: '#111827', sub: '#4b5563', accent: '#16a34a', bg: '#ffffff', grid: '#d1d5db' }

export function isDrawingSpec(o) {
  if (!o || typeof o !== 'object' || Array.isArray(o)) return false
  return KNOWN.has(inferType(o))
}

// ---------------------------------------------------------------------------
// Reading a spec: friendly names and shapes the AI sometimes uses
// ---------------------------------------------------------------------------
const toBar = (s) => String(s)
  .replace(/\\(?:bar|overline|underline)\s*\{\s*(\d)\s*\}/g, '-$1')
  .replace(/(\d)\u0305/g, '-$1')

// "(3 2 3)", "323", "3,-2,3", "3\;2\;\bar{3}" -> [3, 2, 3]
export function parseTriplet(str) {
  let t = toBar(str)
    .replace(/\\(?:left|right|quad|qquad|;|,|:|!|\s)/g, ' ')
    .replace(/[~{}()[\]]/g, ' ')
    .replace(/[\u2212\u2013\u2014]/g, '-')
    .trim()
  if (!t || /[/.]/.test(t)) return null
  let parts = t.split(/[\s,;]+/).filter(Boolean)
  if (parts.length === 1 && /^-?\d{3}$/.test(parts[0])) parts = parts[0].split('')
  if (parts.length === 1 && /^\d{3}$/.test(parts[0]) === false && /^(?:-?\d){3}$/.test(parts[0])) parts = parts[0].match(/-?\d/g)
  if (parts.length !== 3 || !parts.every((x) => /^-?\d$/.test(x))) return null
  const v = parts.map(Number)
  if (v.every((n) => n === 0)) return null
  return v
}

export function normalizeSpec(spec) {
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) return spec
  const o = { ...spec }
  if (typeof o.type === 'string') {
    const alias = aliasFor(o.type)
    if (alias) {
      if (alias.kind && !o.kind) o.kind = alias.kind
      o.type = alias.id
    } else {
      o.type = o.type.trim().toLowerCase().replace(/[\s-]+/g, '_')
    }
  }
  const isMiller = inferType(o) === 'miller_plane' || inferType(o) === 'miller'
  if (isMiller) {
    let hkl = null
    for (const key of ['indices', 'hkl', 'miller', 'plane']) {
      const v = o[key]
      if (hkl || v == null) continue
      hkl = Array.isArray(v) ? parseTriplet(v.join(' ')) : parseTriplet(String(v))
    }
    if (hkl) { o.h = hkl[0]; o.k = hkl[1]; o.l = hkl[2] }
    for (const key of ['h', 'k', 'l']) if (o[key] != null && o[key] !== '') o[key] = Number(String(o[key]).replace(/[\u2212\u2013]/g, '-'))
  }
  return o
}

// Throws when the drawing cannot really be drawn. Returns the cleaned spec.
function validate(spec) {
  const o = normalizeSpec(spec)
  if (!isDrawingSpec(o)) throw new Error('not a drawing')
  const t = inferType(o)
  // A missing index must never be guessed: that would draw the wrong plane.
  if ((t === 'miller_plane' || t === 'miller') && !['h', 'k', 'l'].every((k) => Number.isFinite(o[k]))) throw new Error('missing index')
  if (t === 'graph') renderGraph(o, CHECK_PAL)
  else if (t === 'country_map' || t === 'map') {
    if (typeof (o.country || o.name) !== 'string' || !(o.country || o.name).trim()) throw new Error('country map needs a country name')
    if (o.locations !== undefined && !Array.isArray(o.locations)) throw new Error('country map locations must be a list')
  } else {
    const out = renderDiagram(o, CHECK_PAL)
    // Quality gate: a drawing with non-finite geometry or a broken canvas
    // must never reach the student; treat it as undrawable so the fallback /
    // retry path takes over instead.
    if (!out || typeof out.svg !== 'string' || !out.svg.startsWith('<svg')) throw new Error('drawing did not render')
    if (!Number.isFinite(out.width) || !Number.isFinite(out.height) || out.width <= 0 || out.height <= 0) throw new Error('drawing has no size')
    if (/(?:x|y|x1|y1|x2|y2|cx|cy|r|rx|ry|width|height)="(?:[^"]*\b)?(?:NaN|Infinity|-Infinity)\b/.test(out.svg)) throw new Error('drawing has non-finite geometry')
    if (/points="[^"]*\b(?:NaN|Infinity)\b/.test(out.svg)) throw new Error('drawing has non-finite geometry')
  }
  return o
}

// For the server: returns the cleaned spec, or throws when it cannot be drawn.
export function checkSpec(spec) { return validate(spec) }

const fenceFor = (spec) => (inferType(spec) === 'graph' ? 'graph' : 'diagram')
export const drawingBlock = (spec) => '\n\n```' + fenceFor(spec) + '\n' + JSON.stringify(spec) + '\n```\n\n'

// ---------------------------------------------------------------------------
// Finding drawings in text
// ---------------------------------------------------------------------------
// Index just after the closing brace of the object that starts at s, or -1.
function objectEnd(t, s) {
  let depth = 0
  let q = ''
  for (let i = s; i < t.length; i++) {
    const ch = t[i]
    if (q) {
      if (ch === '\\') i++
      else if (ch === q) q = ''
      continue
    }
    if (ch === '"') q = '"'
    else if (ch === "'" && /[{[,:]\s*$/.test(t.slice(Math.max(0, i - 3), i))) q = "'"
    else if (ch === '{') depth++
    else if (ch === '}') { depth--; if (depth === 0) return i + 1 }
  }
  return -1
}

// Reads a raw JSON-ish string. Returns { spec } | { failed: true } | { other: true }.
// A model drawing that must not stand: sketch used where a preset fits
// (supply/demand shift, a determinable triangle), a supply/demand spec that
// forgot the shift, or a venn missing the total/neither from the question.
function transformSpec(spec, ctx) {
  if (!ctx.question) return spec
  const o = normalizeSpec(spec)
  const type = inferType(o)
  const forced = ctx.forcedSpec()
  if (type === 'sketch' && forced) {
    ctx.replaced = true
    // Apparatus sketches keep NOTHING of the model's: its label words were
    // the wrong/overlapping part, and a labels array would override the
    // burette/flask/indicator fields parsed from the question. The fixed
    // template with its label bank replaces the whole sketch.
    if (['titration', 'distillation', 'electrolysis'].includes(forced.type)) return forced
    // A sketch of a labelled cell/leaf template keeps the model's own label
    // words: they are matched to the template's anchors and the fixed
    // outline replaces the free-form coordinates.
    if (['plant_cell', 'animal_cell', 'leaf_section'].includes(forced.type) && Array.isArray(o.items)) {
      const texts = o.items.filter((i) => i && i.k === 'text' && i.text).map((i) => String(i.text))
      if (texts.length) return { ...forced, labels: texts, caption: o.caption || forced.caption }
    }
    return forced
  }
  // Right template, wrong details: fields worked out from the student's own
  // words (burette/flask contents, indicator, element, prism numbers) win
  // over the model's, so a swapped acid/alkali or a Bohr spec with only
  // "electrons: 20" for calcium still draws correctly.
  if (forced && type === forced.type) {
    // A known historical preset (trans-Saharan routes / Mali Empire) is
    // canonical: the model's invented route/region coordinates are the
    // inconsistent part, so the preset replaces the whole map spec.
    if (type === 'country_map' && forced.overlay) { ctx.replaced = true; return forced }
    // Likewise a schematic river-valley template: the model's invented
    // elevations / wrong profile shape are replaced whole.
    if (type === 'cross_section' && forced.template === 'river_valley') { ctx.replaced = true; return forced }
    const keys = {
      titration: ['buretteLabel', 'flaskLabel', 'indicator'],
      distillation: ['mixtureLabel', 'distillateLabel'],
      electrolysis: ['electrolyte'],
      bohr: ['element', 'atomicNumber'],
      prism: ['angle', 'incidence', 'n', 'kind'],
      country_map: ['highlightStates', 'states', 'labels'],
      cross_section: ['points', 'layers'],
    }[type] || []
    const merged = { ...o }
    let changed = false
    for (const k of keys) {
      // Map fields only fill gaps: a model map may legitimately highlight
      // more states than the question named outright.
      if (type === 'country_map' && merged[k] !== undefined) continue
      if (forced[k] !== undefined && merged[k] !== forced[k]) { merged[k] = forced[k]; changed = true }
    }
    if (changed) { ctx.replaced = true; return merged }
  }
  if (type === 'supply_demand' && forced?.type === 'supply_demand' && forced.shift && !o.shift) {
    return { ...o, shift: forced.shift, caption: o.caption || forced.caption }
  }
  if (type === 'geometry' && forced?.type === 'geometry') {
    const pts = Object.keys(o.points || {})
    if (pts.length < 3 || !(o.angles || []).length) { ctx.replaced = true; return forced }
  }
  if (type === 'venn') return vennAugment(o, ctx.question, ctx.reply)
  return spec
}

function readRegion(raw, ctx, canRepair) {
  let o = null
  try { o = parseLoose(raw) } catch (e) {
    if (canRepair) { try { o = parseLoose(raw, { partial: true }) } catch (e2) { o = null } }
  }
  if (o === null) return DRAWING_START.test(raw.slice(0, 300)) ? { failed: true } : { other: true }
  if (!isDrawingSpec(normalizeSpec(o))) return { other: true }
  o = transformSpec(o, ctx)
  if (!ctx.check) return { spec: normalizeSpec(o) }
  try { return { spec: validate(o) } } catch (e) { return { failed: true, type: inferType(normalizeSpec(o)) || 'unknown' } }
}

// What goes in the place of a drawing that could not be read or drawn.
function replacement(ctx, hintType) {
  if (ctx.fallback && !ctx.usedFallback) {
    try {
      const spec = validate(ctx.fallback)
      ctx.usedFallback = true
      ctx.drawn++
      ctx.events.push({ type: inferType(spec) || 'unknown', source: 'fallback' })
      return drawingBlock(spec)
    } catch (e) { /* fall through */ }
  }
  ctx.dropped++
  ctx.events.push({ type: hintType || 'unknown', source: 'dropped' })
  return '\n\n'
}

function processFence(seg, ctx) {
  const keep = [seg.open, ...(seg.bodyLines || []), ...(seg.closed ? [seg.close] : [])].join('\n')
  const lang = seg.lang
  // The AI sometimes labels the block with the drawing's own name (```beam, ```circuit...). Any block that
  // really holds a drawing is drawn; real programming code is left alone.
  if (lang === 'svg') {
    // Free-form SVG is withheld where a preset fits the question, exactly
    // like a sketch: the deterministic template replaces it.
    const forced = ctx.forcedSpec()
    if (forced) {
      ctx.drawn++
      ctx.events.push({ type: inferType(forced) || 'unknown', source: 'fallback' })
      return drawingBlock(forced)
    }
    return keep
  }
  if (CODE_LANGS.has(lang)) return keep
  const raw = seg.bodyLines.join('\n').trim()
  if (!raw.startsWith('{')) return keep
  const r = readRegion(raw, ctx, ctx.final || seg.closed)
  if (r.spec) { ctx.drawn++; ctx.events.push({ type: inferType(r.spec) || 'unknown', source: ctx.replaced ? 'fallback' : 'model' }); ctx.replaced = false; return drawingBlock(r.spec) }
  if (r.failed) {
    if (!ctx.final && !seg.closed) return '\n\n```diagram\n' + raw // still streaming: the app shows a placeholder
    return replacement(ctx, r.type)
  }
  return keep
}

const RE_BEFORE_TICK = /`+[ \t]*(?:(?:diagram|graph|json|drawing)\b[ \t]*:?[ \t]*)?$/i
const RE_BEFORE_LINE = /(?:^|\n)[ \t]*(?:diagram|graph|json|drawing)\b[ \t]*:?[ \t]*$/i

function processText(text, ctx) {
  if (!text.includes('{')) return text
  const start = new RegExp('\\{\\s*["\']?(?:' + KEYS + ')["\']?\\s*:', 'g')
  let out = ''
  let pos = 0
  let m
  while ((m = start.exec(text))) {
    const s = m.index
    if (s < pos) continue
    let e = objectEnd(text, s)
    let raw
    let cutOff = false
    if (e < 0) {
      // Never closed. In the final pass, take the paragraph the object sits in.
      if (!ctx.final) {
        const before = text.slice(pos, s)
        const dm = RE_BEFORE_TICK.exec(before) || RE_BEFORE_LINE.exec(before)
        const cut = dm ? dm.index + (dm[0].startsWith('\n') ? 1 : 0) : before.length
        return out + before.slice(0, cut) + '\n\n```diagram\n' + text.slice(s).replace(/`+\s*$/, '')
      }
      const brk = text.indexOf('\n\n', s)
      e = brk < 0 ? text.length : brk
      raw = text.slice(s, e).replace(/[\s`]+$/, '')
      cutOff = true
    } else raw = text.slice(s, e)

    const r = readRegion(raw, ctx, ctx.final || cutOff)
    if (r.other) { out += text.slice(pos, e); pos = e; continue }

    const before = text.slice(pos, s)
    const dm = RE_BEFORE_TICK.exec(before) || RE_BEFORE_LINE.exec(before)
    const cut = dm ? dm.index + (dm[0].startsWith('\n') ? 1 : 0) : before.length
    out += before.slice(0, cut)
    const tail = /^[ \t]*`+/.exec(text.slice(e))
    if (tail) e += tail[0].length
    if (r.spec) { ctx.drawn++; ctx.events.push({ type: inferType(r.spec) || 'unknown', source: ctx.replaced ? 'fallback' : 'model' }); ctx.replaced = false; out += drawingBlock(r.spec) } else out += replacement(ctx, r.type)
    pos = e
  }
  return out + text.slice(pos)
}

// Two ways the AI writes a drawing fence that would otherwise be shown as literal code:
//   - the opener glued to the end of a sentence:  "Here is the diagram: ```diagram"
//   - the closer glued to the end of the JSON:    {"type":"sfd",...}```
// Each is put on its own line so it is read as a normal fence.
function splitGluedFences(text) {
  if (!/`{3,}/.test(text)) return text
  return text
    .split('\n')
    .map((line) => {
      let l = line
      const open = /^(.*\S)[ \t]*(`{3,}|~{3,})[ \t]*(diagram|graph)[ \t]*$/i.exec(l)
      if (open && !/`{3,}|~{3,}/.test(open[1])) l = open[1] + '\n' + open[2] + open[3].toLowerCase()
      const close = /^([ \t]*[{[].*[}\]])[ \t]*(`{3,}|~{3,})[ \t]*$/.exec(l)
      if (close) l = close[1] + '\n' + close[2]
      return l
    })
    .join('\n')
}

// A drawing fence written INSIDE another fence (```markdown / ```text / a bare ``` wrapper around
// ```diagram ...```). Markdown would show the inner fence as literal text and every ``` after it
// would pair up the wrong way round. The wrapper is dropped; the drawing is kept.
const WRAP_LANGS = new Set(['', 'text', 'plaintext', 'txt', 'markdown', 'md', 'latex', 'tex', 'json', 'jsonc', 'json5', 'javascript', 'js', 'output', 'code'])
const INNER_OPEN = /^[ \t]*(?:`{3,}|~{3,})[ \t]*(diagram|graph)\b[^\n]*$/i
const BARE_FENCE = /^[ \t]*(?:`{3,}|~{3,})[ \t]*$/

// Splits text into plain stretches and ``` fenced blocks.
function segments(text) {
  const lines = text.split('\n')
  const segs = []
  let buf = []
  const flush = () => { if (buf.length) { segs.push({ fence: false, text: buf.join('\n') }); buf = [] } }
  for (let i = 0; i < lines.length; i++) {
    const m = /^[ \t]*(`{3,}|~{3,})[ \t]*([\w+-]*)(.*)$/.exec(lines[i])
    // A fence that opens and closes on one line is inline code, not a block.
    if (!m || m[3].includes(m[1][0].repeat(3))) { buf.push(lines[i]); continue }
    flush()
    const fence = m[1]
    const bodyLines = []
    const first = m[3].trim()
    if (first) bodyLines.push(first)
    let j = i + 1
    for (; j < lines.length; j++) {
      const c = /^[ \t]*(`{3,}|~{3,})[ \t]*$/.exec(lines[j])
      if (c && c[1][0] === fence[0] && c[1].length >= fence.length) break
      bodyLines.push(lines[j])
    }
    const closed = j < lines.length
    const seg = { fence: true, lang: m[2].toLowerCase(), open: first ? lines[i].slice(0, lines[i].length - m[3].length).trimEnd() : lines[i], bodyLines, closed, close: closed ? lines[j] : '' }
    i = closed ? j : lines.length
    // Wrapper fence around a drawing fence: keep only the drawing.
    if (WRAP_LANGS.has(seg.lang) && !first) {
      const k = bodyLines.findIndex((l) => l.trim())
      const inner = k >= 0 ? INNER_OPEN.exec(bodyLines[k]) : null
      if (inner) {
        const body = bodyLines.slice(k + 1)
        const hadInnerCloser = body.length > 0 && BARE_FENCE.test(body[body.length - 1])
        if (hadInnerCloser) body.pop()
        seg.lang = inner[1].toLowerCase()
        seg.open = bodyLines[k]
        seg.bodyLines = body
        // 3-tick wrapper: the first bare fence line was the drawing's own closer, so the
        // wrapper's closer (if the AI wrote one) is the next bare fence line. Drop it.
        if (closed && !hadInnerCloser && i + 1 < lines.length && BARE_FENCE.test(lines[i + 1])) i++
      }
    }
    segs.push(seg)
  }
  flush()
  return segs
}

// opts: { final, check, fallback, stats }
//  final    - the reply is complete: repair or quietly remove anything unreadable
//  check    - really draw each drawing to be sure it works (default: same as final)
//  fallback - spec used in place of the first drawing that cannot be drawn
//  stats    - object that receives { drawn, dropped }
export function canonicalizeDrawings(text, opts = {}) {
  const src = String(text || '')
  if (!src.includes('{') && !/```svg\b/i.test(src)) { if (opts.stats) { opts.stats.drawn = 0; opts.stats.dropped = 0; opts.stats.events = [] } return src }
  const ctx = { final: !!opts.final, check: opts.check != null ? !!opts.check : !!opts.final, fallback: opts.fallback || null, usedFallback: false, drawn: 0, dropped: 0, events: [], question: opts.question || '', reply: text, replaced: false }
  let forcedCache
  ctx.forcedSpec = () => {
    if (forcedCache === undefined) forcedCache = ctx.final ? (supplyDemandFrom(ctx.question, text) || triangleFrom(ctx.question, text) || templateFrom(ctx.question) || scienceFrom(ctx.question) || profileFromQuestion(ctx.question) || mapFromQuestion(ctx.question)) : null
    return forcedCache
  }
  const out = segments(splitGluedFences(src)).map((seg) => (seg.fence ? processFence(seg, ctx) : processText(seg.text, ctx))).join('\n')
  if (opts.stats) { opts.stats.drawn = ctx.drawn; opts.stats.dropped = ctx.dropped; opts.stats.events = ctx.events }
  return out.replace(/\n{3,}/g, '\n\n')
}

// ---------------------------------------------------------------------------
// Safety net: drawings that can be worked out exactly from the words
// ---------------------------------------------------------------------------
const ASK = /\b(draw|sketch|diagram|plot|graph|illustrate|visuali[sz]e|depict|represent)\b|\bshow(?:\s+(?:me|us))?\s+(?:a\s+)?(?:map|diagram|graph|plot|sketch|figure|drawing|picture)\b|\b(?:map|outline) of\b|\bchoropleth\b|\b(?:highlight\w*|shade\w*|shading|locate\w*|locating|label\w*|mapping)\b[^.?!]{0,60}\b(?:on\s+(?:a\s+|the\s+)?map|\w+\s+states?|states?\s+of\s+nigeria)\b|unit cell/i
const REPLY_SAYS = /^\W*diagram\b|\bdiagram\b\s*[-:\u2013\u2014]|(?:here(?:'s| is)|see|below is|shown (?:in|below))\s+(?:the|a)\s+(?:\w+\s+){0,4}(?:diagram|graph|plot|sketch|figure|drawing)/im

export function wantsDrawing(question, reply, tool) {
  return tool === 'graph' || ASK.test(String(question || '')) || REPLY_SAYS.test(String(reply || ''))
}

function millerFrom(question, reply) {
  const r = toBar(reply || '').replace(/\\(?:left|right)/g, '')
  // The answer's own line, e.g. "(hkl) = (3 2 3)" (last one wins: it is the final answer)
  const fin = [...r.matchAll(/\(\s*h\s*k\s*l\s*\)\s*(?:=|:|\\to|\\rightarrow|is|are)\s*\\?\(?\s*([^()$\n]{3,24}?)\s*\\?\)/g)]
  for (let i = fin.length - 1; i >= 0; i--) { const v = parseTriplet(fin[i][1]); if (v) return v }
  const mi = [...r.matchAll(/miller\s+indices?[^()\n]{0,40}\(\s*([^()$\n]{3,24}?)\s*\)/gi)]
  for (let i = mi.length - 1; i >= 0; i--) { const v = parseTriplet(mi[i][1]); if (v) return v }
  const q = toBar(question || '')
  const a = /\(\s*([^()\n]{3,16}?)\s*\)\s*(?:plane|planes|miller)/i.exec(q) || /miller\s+indices?\s*(?:of|for|are|is|=|:)?\s*\(\s*([^()\n]{3,16}?)\s*\)/i.exec(q)
  return a ? parseTriplet(a[1]) : null
}

function cleanExpr(s) {
  return String(s)
    .replace(/\$/g, '')
    .replace(/[\u2212\u2013\u2014]/g, '-')
    .replace(/[\u00D7\u00B7]/g, '*').replace(/\u00F7/g, '/')
    .replace(/\u00B2/g, '^2').replace(/\u00B3/g, '^3').replace(/\u03C0/g, 'pi')
    .replace(/\\left|\\right/g, '')
    .replace(/\\cdot|\\times/g, '*').replace(/\\pi/g, 'pi')
    .replace(/\\(sin|cos|tan|ln|log|exp|sqrt)/g, '$1')
    .replace(/\\frac\{([^{}]*)\}\{([^{}]*)\}/g, '(($1)/($2))')
    .replace(/\{/g, '(').replace(/\}/g, ')')
    .replace(/(\d)\s*(x|sin|cos|tan|ln|log|exp|sqrt)\b/gi, '$1*$2')
    .replace(/\)\s*(\(|x\b)/g, ')*$1')
    .replace(/\bx\s*\(/g, 'x*(')
    .trim()
}

function curvesFrom(question) {
  const q = String(question || '').replace(/^\[The student is replying to [\s\S]*?"\]\s*/i, '')
  const out = []
  const seen = new Set()
  for (const m of q.matchAll(/(?:^|[\s(,;:])(?:y|f\s*\(\s*x\s*\)|g\s*\(\s*x\s*\))\s*=\s*([^\n]+)/gi)) {
    let e = m[1].split(/\s*(?:,\s|;|\bfor\b|\bwhere\b|\bon\b|\bfrom\b|\bbetween\b|\bover\b|\band\b|\bthen\b|\bwith\b|\bwhen\b|\bat\b|\bin the\b|\bshow\b|\bdraw\b|\bplot\b|\bsketch\b|\bfind\b|\bidentify\b|\blabel\b|\bmark\b|\bincluding\b)/i)[0]
    e = cleanExpr(e.replace(/[.?!:\s]+$/, ''))
    if (!e || seen.has(e)) continue
    try { compileExpr(e, 'x') } catch (err) { continue }
    seen.add(e)
    out.push({ expr: e, label: 'y = ' + e.replace(/\*/g, '') })
    if (out.length >= 3) break
  }
  return out
}

// A block on an incline can be drawn exactly from the question's own numbers
// (angle, mass, friction coefficient), so it is a safe deterministic fallback
// when the model omits the diagram or writes one that cannot be drawn
// (Martins, 2027-01-02: a Regenerate dropped the incline diagram entirely).
// Pulley/hanging-mass and explicit free-body questions are different
// drawings and are left to the model.
export function inclineFrom(question) {
  const q = String(question || '')
  if (!/\b(incline|inclined plane|slope|ramp)\b/i.test(q)) return null
  if (/\b(pulley|hanging|atwood|free.?body|fbd|forces on)\b/i.test(q)) return null
  const ang = /(\d+(?:\.\d+)?)\s*(?:°|degrees?\b)/i.exec(q)
  if (!ang) return null
  const angle = Number(ang[1])
  if (!(angle > 0 && angle < 90)) return null
  const spec = { type: 'incline', angle }
  const mass = /(\d+(?:\.\d+)?)\s*kg\b/i.exec(q)
  if (mass) spec.mass = Number(mass[1])
  const mu = /(?:coefficient[^0-9]{0,40}?|μ\s*[a-z]?\s*=\s*|mu\s*=\s*)(\d+(?:\.\d+)?|\.\d+)/i.exec(q)
  if (mu) spec.mu = Number(mu[1])
  return spec
}


// A Punnett cross stated in the question ("Aa x aa", "AaBb × aabb", "cross
// Aa with aa") can be drawn exactly: the square is computed in code.
export function punnettFrom(question) {
  const q = String(question || '')
  if (!/\b(punnett|genetic\s*cross|monohybrid|dihybrid|cross(?:ed|ing)?|inheritance)\b/i.test(q)) return null
  const valid = (g) => {
    if (!/^[A-Za-z]{2}$/.test(g) && !/^[A-Za-z]{4}$/.test(g)) return false
    for (let i = 0; i < g.length; i += 2) if (g[i].toLowerCase() !== g[i + 1].toLowerCase()) return false
    return true
  }
  const pair = /(\b[A-Za-z]{2}(?:[A-Za-z]{2})?)\s*(?:x|×|✕|with|and)\s*(\b[A-Za-z]{2}(?:[A-Za-z]{2})?)\b/.exec(q)
  if (pair && valid(pair[1]) && valid(pair[2]) && pair[1].length === pair[2].length) {
    return { type: 'punnett', parents: [pair[1], pair[2]] }
  }
  return null
}

// A timeline the answer already lists as "YEAR – event" lines can be drawn
// exactly from those lines (at least 3, only when a timeline was asked for).
export function timelineFrom(question, reply) {
  if (!/\b(timeline|chronolog\w*)\b/i.test(String(question || ''))) return null
  const events = []
  for (const lineText of String(reply || '').split('\n')) {
    const m = /^\s*(?:[-*•]\s*)?(\d{3,4})\s*[-–—:]\s*(.+?)\s*$/.exec(lineText)
    if (m && m[2].length >= 3) events.push({ date: m[1], label: m[2].replace(/\*+/g, '').slice(0, 60) })
    if (events.length >= 10) break
  }
  return events.length >= 3 ? { type: 'timeline', events } : null
}

// ---------------------------------------------------------------------------
// Supply/demand preset from the question words. Live tests showed the model
// drawing three horizontal sketch lines for a cost-increase question, so
// economics shift questions are worked out in code: cost up -> supply shifts
// left/up (S to S'), price up, quantity down; and the mirror cases.
// ---------------------------------------------------------------------------
export function supplyDemandFrom(question, reply = '') {
  const q = String(question || '')
  const econ = /\b(supply|demand|market\s*equilibrium|equilibrium\s*(price|quantity)|costs?\s+of\s+production|production\s+costs?)\b/i.test(q)
  if (!econ) return null
  const shift = (() => {
    if (/\b(costs?|input\s+prices?|wages?|tax\w*|rent|fuel\s+prices?)\b[^.?!]{0,50}\b(increas\w*|rise\w*|rising|higher|up|go(es)?\s+up)\b/i.test(q)
      || /\b(increas\w*|rise\w*|higher)\b[^.?!]{0,50}\b(costs?|input\s+prices?|wages?|tax\w*)\b/i.test(q)
      || /\bsupply\b[^.?!]{0,40}\b(decreas\w*|falls?|falling|shifts?\s+(left|up)|contracts?)\b/i.test(q)
      || /\b(decreas\w*|fall\w*|shift\w*\s+(left|up))\b[^.?!]{0,40}\bsupply\b/i.test(q)) return 'supply-left'
    if (/\b(costs?|input\s+prices?|wages?|tax\w*)\b[^.?!]{0,50}\b(decreas\w*|falls?|falling|lower|down)\b/i.test(q)
      || /\b(subsid\w*|better\s+technology|technological\s+improvement|improved\s+technology)\b/i.test(q)
      || /\bsupply\b[^.?!]{0,40}\b(increas\w*|rises?|rising|shifts?\s+(right|down)|expands?)\b/i.test(q)
      || /\b(increas\w*|rise\w*|shift\w*\s+(right|down))\b[^.?!]{0,40}\bsupply\b/i.test(q)) return 'supply-right'
    if (/\bdemand\b[^.?!]{0,40}\b(increas\w*|rises?|rising|shifts?\s+right|expands?)\b/i.test(q)
      || /\b(increas\w*|rise\w*)\b[^.?!]{0,40}\bdemand\b/i.test(q)
      || /\b(income|population)\b[^.?!]{0,40}\b(increas\w*|rises?|rising|higher)\b/i.test(q)) return 'demand-right'
    if (/\bdemand\b[^.?!]{0,40}\b(decreas\w*|falls?|falling|shifts?\s+left|contracts?)\b/i.test(q)
      || /\b(decreas\w*|fall\w*)\b[^.?!]{0,40}\bdemand\b/i.test(q)
      || /\b(income|population)\b[^.?!]{0,40}\b(decreas\w*|falls?|falling|lower)\b/i.test(q)) return 'demand-left'
    return null
  })()
  // Only force the preset when the question is really about the curves or a
  // shift, not any passing mention of supply/demand in another topic.
  const aboutCurves = shift || /\b(supply\s*(and|&)\s*demand|demand\s*curve|supply\s*curve|equilibrium|surplus|price\s*(ceiling|floor))\b/i.test(q)
  if (!aboutCurves) return null
  const captions = {
    'supply-left': "Higher production costs shift supply left (upward) from S to S′, so equilibrium moves from E to E′: price rises from P to P′ and quantity falls from Q to Q′.",
    'supply-right': "Lower costs shift supply right (downward) from S to S′, so equilibrium moves from E to E′: price falls from P to P′ and quantity rises from Q to Q′.",
    'demand-right': "Demand shifts right from D to D′, so equilibrium moves from E to E′: both price and quantity rise.",
    'demand-left': "Demand shifts left from D to D′, so equilibrium moves from E to E′: both price and quantity fall.",
  }
  return {
    type: 'supply_demand',
    title: shift === 'supply-left' ? 'Supply and demand: cost increase' : 'Supply and demand',
    xlabel: 'Quantity', ylabel: 'Price', schematic: true,
    ...(shift ? { shift } : {}),
    caption: shift ? captions[shift] : 'Demand (D) slopes down and supply (S) slopes up; they cross at equilibrium E, where quantity demanded equals quantity supplied.',
  }
}

// ---------------------------------------------------------------------------
// Triangle from the question words (SSS, SAS or ASA/AAS): exact coordinates
// in code, so vertices are labelled, the angle arc sits at its vertex and
// proportions are true. Live tests showed a sketch with the angle label
// mid-side, unlabelled vertices and arrowheads on every side.
// ---------------------------------------------------------------------------
export function triangleFrom(question, reply = '') {
  const q = String(question || '')
  if (!/\btriangle\b/i.test(q)) return null
  const letters = (() => {
    const m = /\btriangle\s+([A-Z])([A-Z])([A-Z])\b/.exec(q)
    return m ? [m[1], m[2], m[3]] : ['A', 'B', 'C']
  })()
  const [A, B, C] = letters
  const sideKey = (x, y) => [x, y].sort().join('')
  const sides = {}
  const angles = {}
  let unit = ''
  const scan = (text, overwrite) => {
    for (const m of String(text).matchAll(/\b([A-Z])([A-Z])\s*(?:=|≈|is)\s*(\d+(?:\.\d+)?)\s*(cm|mm|km|m)?\b/g)) {
      if (!letters.includes(m[1]) || !letters.includes(m[2]) || m[1] === m[2]) continue
      const key = sideKey(m[1], m[2])
      if (overwrite || sides[key] == null) sides[key] = Number(m[3])
      if (m[4] && !unit) unit = m[4]
    }
    for (const m of String(text).matchAll(/(?:angle|∠)\s*([A-Z])([A-Z])([A-Z])\s*(?:=|≈|is)?\s*(\d+(?:\.\d+)?)\s*(?:°|degrees?)/gi)) {
      const vertex = m[2].toUpperCase()
      if (letters.includes(vertex) && (overwrite || angles[vertex] == null)) angles[vertex] = Number(m[4])
    }
    for (const m of String(text).matchAll(/(?:angle|∠)\s*(?:at\s+)?([A-Z])\b\s*(?:=|≈|is)?\s*(\d+(?:\.\d+)?)\s*(?:°|degrees?)/gi)) {
      const vertex = m[1].toUpperCase()
      if (letters.includes(vertex) && (overwrite || angles[vertex] == null)) angles[vertex] = Number(m[2])
    }
    // "the included angle is 50°" between the two named sides, or a right angle.
    const included = /included\s+angle[^0-9]{0,30}(\d+(?:\.\d+)?)\s*(?:°|degrees?)/i.exec(text)
    if (included) {
      const known = Object.keys(sides)
      if (known.length >= 2) {
        const shared = letters.find((v) => known.filter((k) => k.includes(v)).length >= 2)
        if (shared && angles[shared] == null) angles[shared] = Number(included[1])
      }
    }
    const right = /right[-\s]?angled?\s+(?:at\s+)?([A-Z])\b/i.exec(text)
    if (right && letters.includes(right[1].toUpperCase())) angles[right[1].toUpperCase()] = 90
  }
  scan(q, true)
  // The reply may state the computed side/angle; it only fills gaps.
  scan(String(reply || '').replace(/\$/g, ''), false)
  const ab = sides[sideKey(A, B)]
  const bc = sides[sideKey(B, C)]
  const ca = sides[sideKey(C, A)]
  const knownSides = [ab, bc, ca].filter((v) => v > 0).length
  const knownAngles = Object.values(angles).filter((v) => v > 0 && v < 180).length
  // ASA/AAS: two angles and a side -> all sides by the sine rule.
  let sideAB = ab, sideBC = bc, sideCA = ca
  if (knownSides === 1 && knownAngles >= 2) {
    const vals = letters.map((v) => angles[v])
    if (vals.filter(Boolean).length === 2) {
      const missing = vals.findIndex((v) => !v)
      vals[missing] = 180 - vals.reduce((sum, v) => sum + (v || 0), 0)
      letters.forEach((v, i) => { angles[v] = vals[i] })
    }
    if (letters.every((v) => angles[v] > 0)) {
      const opp = { [A]: sideBC, [B]: sideCA, [C]: sideAB }
      const knownVertex = letters.find((v) => opp[v] > 0)
      const ratio = opp[knownVertex] / Math.sin(angles[knownVertex] * Math.PI / 180)
      sideBC = ratio * Math.sin(angles[A] * Math.PI / 180)
      sideCA = ratio * Math.sin(angles[B] * Math.PI / 180)
      sideAB = ratio * Math.sin(angles[C] * Math.PI / 180)
    }
  }
  let points = null
  const r2 = (n) => Math.round(n * 1000) / 1000
  if (sideAB > 0 && sideBC > 0 && sideCA > 0) {
    // SSS (also covers SAS once the third side is known from the reply).
    const x = (sideCA ** 2 - sideBC ** 2 + sideAB ** 2) / (2 * sideAB)
    const y2 = sideCA ** 2 - x ** 2
    if (!(y2 > 0)) return null
    points = { [A]: [0, 0], [B]: [r2(sideAB), 0], [C]: [r2(x), r2(Math.sqrt(y2))] }
  } else {
    // SAS: two sides around their included angle, placed exactly.
    const sas = [
      { v: A, s1: sideAB, s2: sideCA, p1: B, p2: C },
      { v: B, s1: sideAB, s2: sideBC, p1: A, p2: C },
      { v: C, s1: sideCA, s2: sideBC, p1: A, p2: B },
    ].find(({ v, s1, s2 }) => s1 > 0 && s2 > 0 && angles[v] > 0 && angles[v] < 180)
    if (!sas) return null
    const rad = angles[sas.v] * Math.PI / 180
    points = {
      [sas.v]: [0, 0],
      [sas.p1]: [r2(sas.s1), 0],
      [sas.p2]: [r2(sas.s2 * Math.cos(rad)), r2(sas.s2 * Math.sin(rad))],
    }
    // Fill the third side by the cosine rule for its label.
    const third = Math.sqrt(sas.s1 ** 2 + sas.s2 ** 2 - 2 * sas.s1 * sas.s2 * Math.cos(rad))
    if (sideKey(sas.p1, sas.p2) === sideKey(A, B)) sideAB = third
    if (sideKey(sas.p1, sas.p2) === sideKey(B, C)) sideBC = third
    if (sideKey(sas.p1, sas.p2) === sideKey(C, A)) sideCA = third
  }
  if (!points) return null
  const fmtSide = (v) => `${Number(v.toPrecision(3))}${unit ? ` ${unit}` : ''}`
  const segments = [
    [A, B, sideAB > 0 ? `${A}${B} = ${fmtSide(sideAB)}` : undefined],
    [B, C, sideBC > 0 ? `${B}${C} = ${fmtSide(sideBC)}` : undefined],
    [C, A, sideCA > 0 ? `${C}${A} = ${fmtSide(sideCA)}` : undefined],
  ].map(([x, y, label]) => (label ? [x, y, label] : [x, y]))
  const angleSpecs = letters.filter((v) => angles[v] > 0 && angles[v] < 180).map((v) => {
    const others = letters.filter((x) => x !== v)
    return { at: v, from: others[0], to: others[1], label: `${angles[v]}°` }
  })
  const sideText = segments.map((seg) => seg[2]).filter(Boolean).join(', ')
  const angleText = angleSpecs.map((a) => `angle ${a.at} = ${a.label}`).join(', ')
  return {
    type: 'geometry',
    title: `Triangle ${A}${B}${C}`,
    points, segments, angles: angleSpecs,
    caption: `Triangle ${A}${B}${C} drawn to scale${sideText ? ` with ${sideText}` : ''}${angleText ? ` and ${angleText} marked at its vertex` : ''}.`,
  }
}

// A venn spec that forgot the universal-set total/neither gains them from
// the question/reply words ("40 students", "5 students study neither").
export function vennAugment(spec, question, reply = '') {
  const o = { ...spec }
  if (o.total == null) {
    const m = /\b(\d+)\s+(?:students|people|pupils|members|children|persons|items|elements)\b/i.exec(String(question || ''))
      || /\b(?:total|class|group|survey|sample)\s+of\s+(\d+)\b/i.exec(String(question || ''))
    if (m) o.total = Number(m[1])
  }
  if (o.neither == null && o.outside == null) {
    const m = /\b(\d+)\b[^.?!]{0,40}\bneither\b/i.exec(String(reply || ''))
      || /\bneither\b[^.?!]{0,40}?\b(\d+)\b/i.exec(String(reply || ''))
    if (m) o.neither = Number(m[1])
  }
  return o
}

// Labelled templates named outright in the question ("draw a plant cell",
// "label the leaf cross-section") are unambiguous: the fixed outline with
// its standard labels is exactly the school diagram asked for.
// Chemicals a titration question names outright, with the school-lab role:
// acid goes in the burette, alkali (+ indicator) in the conical flask,
// unless the question places them explicitly. Nothing is invented: a
// chemical not named in the question never appears as a label.
const TITRATION_CHEMICALS = [
  [/\bhydrochloric\s+acid\b|\bHCl\b/, 'Hydrochloric acid', 'acid'],
  [/\b(?:sulfuric|sulphuric)\s+acid\b|\bH2SO4\b/, 'Sulfuric acid', 'acid'],
  [/\bnitric\s+acid\b|\bHNO3\b/, 'Nitric acid', 'acid'],
  [/\b(?:ethanoic|acetic)\s+acid\b/, 'Ethanoic acid', 'acid'],
  [/\bsodium\s+hydroxide\b|\bNaOH\b/, 'Sodium hydroxide', 'alkali'],
  [/\bpotassium\s+hydroxide\b|\bKOH\b/, 'Potassium hydroxide', 'alkali'],
  [/\bcalcium\s+hydroxide\b/, 'Calcium hydroxide', 'alkali'],
  [/\bsodium\s+carbonate\b|\bNa2CO3\b/, 'Sodium carbonate', 'alkali'],
  [/\bammonia(?:\s+solution)?\b/, 'Ammonia solution', 'alkali'],
]
const INDICATORS = ['methyl orange', 'phenolphthalein', 'methyl red', 'bromothymol blue', 'universal indicator', 'litmus']

function titrationFrom(q) {
  const found = []
  for (const [re, label, kind] of TITRATION_CHEMICALS) {
    const m = new RegExp(re.source, 'i').exec(q)
    if (m) found.push({ label, kind, at: m.index, end: m.index + m[0].length })
  }
  found.sort((a, b) => a.at - b.at)
  let burette = null
  let flask = null
  const rest = []
  for (const chem of found) {
    const before = q.slice(Math.max(0, chem.at - 70), chem.at)
    const after = q.slice(chem.end, chem.end + 60)
    const inBurette = /\bburette\b[^.?!]*$/i.test(before)
      || /^\s*(?:solution\s+)?(?:in|into|from)\s+(?:the\s+)?burette\b/i.test(after)
    const inFlask = /\b(?:conical\s+)?flask\b[^.?!]*$/i.test(before)
      || /\bpipett\w*\b[^.?!]*$/i.test(before)
      || /^\s*(?:solution\s+)?(?:in|into)\s+(?:the\s+)?(?:conical\s+)?flask\b/i.test(after)
    if (inBurette && !burette) burette = chem
    else if (inFlask && !flask) flask = chem
    else rest.push(chem)
  }
  // Standard school setup for the rest: acid in the burette, alkali in the
  // flask. Two unclassified chemicals keep question order ("titrating X
  // against Y": X is run in from the burette).
  for (const chem of rest) {
    if (chem.kind === 'acid' && !burette) burette = chem
    else if (chem.kind === 'alkali' && !flask) flask = chem
  }
  for (const chem of rest) {
    if (chem === burette || chem === flask) continue
    if (!burette) burette = chem
    else if (!flask) flask = chem
  }
  const spec = { type: 'titration', title: 'Titration apparatus' }
  if (burette) spec.buretteLabel = burette.label
  if (flask) spec.flaskLabel = flask.label
  const indicator = INDICATORS.find((name) => new RegExp(`\\b${name}\\b`, 'i').test(q))
  if (indicator) spec.indicator = indicator
  return spec
}

export function templateFrom(question) {
  const q = String(question || '')
  if (/\bplant\s*cells?\b/i.test(q)) return { type: 'plant_cell', title: 'Plant cell' }
  if (/\banimal\s*cells?\b/i.test(q)) return { type: 'animal_cell', title: 'Animal cell' }
  if (/\bleaf\b[^.?!]{0,50}\b(cross[-\s]?section|structure|label\w*|diagram|draw\w*|sketch\w*)\b|\b(draw\w*|sketch\w*|label\w*|diagram|cross[-\s]?section|internal\s+structure)\b[^.?!]{0,50}\bleaf\b/i.test(q)) {
    return { type: 'leaf_section', title: 'Leaf cross-section' }
  }
  // Verb forms count: "apparatus setup for titrating HCl against NaOH" is
  // the same request as "titration apparatus" (the noun-only trigger let
  // that exact question fall through to a free-form sketch).
  if (/\b(titrat\w*|burette)\b/i.test(q)) return titrationFrom(q)
  // Fractional distillation needs a fractionating column this template does
  // not draw, so it is left to the model rather than mislabelled.
  if (/\bdistill\w*\b/i.test(q) && !/\bfractional\b/i.test(q)) {
    const spec = { type: 'distillation', title: 'Simple distillation apparatus' }
    const mixture = /\b(salt\s+solution|sea\s*water|seawater|copper\s+(?:sulfate|sulphate)\s+solution|ink)\b/i.exec(q)
    if (mixture) spec.mixtureLabel = mixture[1].replace(/\s+/g, ' ').replace(/^./, (c) => c.toUpperCase())
    const distillate = /\b(pure\s+water|distilled\s+water)\b/i.exec(q)
    if (distillate) spec.distillateLabel = distillate[1].replace(/\s+/g, ' ').replace(/^./, (c) => c.toUpperCase())
    return spec
  }
  if (/\b(electroly(s\w*|z\w*|tic\s*cell))\b/i.test(q)) {
    const spec = { type: 'electrolysis', title: 'Electrolysis apparatus' }
    const electrolyte = /\b(copper\s+(?:sulfate|sulphate)\s+solution|sodium\s+chloride\s+solution|dilute\s+(?:sulfuric|sulphuric)\s+acid|molten\s+lead\s+bromide|brine)\b/i.exec(q)
      || /\belectroly\w*\s+(?:of\s+)?([a-z][a-z ]{2,34}?\s+solution)\b/i.exec(q)
    if (electrolyte) {
      spec.electrolyte = electrolyte[1].replace(/\s+/g, ' ').trim().replace(/^./, (c) => c.toUpperCase())
      spec.title = `Electrolysis of ${spec.electrolyte.replace(/\s+solution$/i, '').toLowerCase()}`
    }
    return spec
  }
  return null
}

// Parametric science templates named outright in the question, with values
// taken only from the student's own words (never invented).
const ELEMENT_WORDS = [
  ['hydrogen', 'H'], ['helium', 'He'], ['lithium', 'Li'], ['beryllium', 'Be'], ['boron', 'B'],
  ['carbon', 'C'], ['nitrogen', 'N'], ['oxygen', 'O'], ['fluorine', 'F'], ['neon', 'Ne'],
  ['sodium', 'Na'], ['magnesium', 'Mg'], ['aluminium', 'Al'], ['aluminum', 'Al'], ['silicon', 'Si'],
  ['phosphorus', 'P'], ['sulfur', 'S'], ['sulphur', 'S'], ['chlorine', 'Cl'], ['argon', 'Ar'],
  ['potassium', 'K'], ['calcium', 'Ca'],
]
export function scienceFrom(question) {
  const q = String(question || '')
  const numAfter = (re) => { const m = re.exec(q); return m ? Number(m[1]) : null }

  if (/\b(logic\s*gates?|truth\s*table|nand|xor|xnor|and\s+gate|or\s+gate|not\s+gate|nor\s+gate)\b/i.test(q)) {
    const gate = (/\b(nand|nor|xnor|xor|and|or|not)\s+gate\b/i.exec(q) || /\b(nand|xnor|xor)\b/i.exec(q)
      || /truth\s*table[^.?!]{0,30}\b(nand|nor|xnor|xor|and|or|not)\b/i.exec(q) || [])[1]
    if (gate) return { type: 'logic_gate', gate: gate.toUpperCase(), inputs: gate.toLowerCase() === 'not' ? ['A'] : ['A', 'B'], output: 'Q' }
  }

  if (/\b(prism|total\s+internal\s+reflection|critical\s+angle)\b/i.test(q)) {
    const spec = { type: 'prism' }
    if (/total\s+internal\s+reflection|\btir\b|right[-\s]?angle[d]?\s+prism/i.test(q)) spec.kind = 'tir'
    const incidence = numAfter(/(?:angle\s+of\s+incidence|incidence|incident\s+angle)[^0-9]{0,20}(\d+(?:\.\d+)?)\s*(?:°|degrees?)?/i)
    if (incidence != null) spec.incidence = incidence
    const apex = numAfter(/(?:apex|prism)\s+angle[^0-9]{0,20}(\d+(?:\.\d+)?)/i)
    if (apex != null) spec.angle = apex
    const n = numAfter(/refractive\s+index[^0-9]{0,20}(\d+(?:\.\d+)?)/i)
    if (n != null) spec.n = n
    return spec
  }

  if (/\bbohr\b|\belectron\s+shells?\b|\bshell\s+diagram\b|\batom\b[^.?!]{0,40}\b(shells?|electrons?)\b/i.test(q)) {
    const z = numAfter(/atomic\s+number[^0-9]{0,16}(\d+)/i)
    if (z != null && z >= 1 && z <= 20) return { type: 'bohr', atomicNumber: z }
    const lower = q.toLowerCase()
    const hit = ELEMENT_WORDS.find(([name]) => new RegExp(`\\b${name}\\b`).test(lower))
    if (hit) return { type: 'bohr', element: hit[0] }
    const electrons = numAfter(/(\d+)\s+electrons?\b/i)
    if (electrons != null && electrons >= 1 && electrons <= 20) return { type: 'bohr', electrons }
    return null
  }

  if (/\b(molecules?|molecular\s+structure|structural\s+formula|displayed\s+formula)\b/i.test(q)
    && !/dot[-\s]and[-\s]cross/i.test(q)) {
    const names = { water: 'H2O', methane: 'CH4', ammonia: 'NH3', ethanol: 'C2H5OH', methanol: 'CH3OH', 'carbon dioxide': 'CO2', ethene: 'C2H4', ethane: 'C2H6' }
    const lower = q.toLowerCase()
    for (const [name, formula] of Object.entries(names)) {
      if (new RegExp(`\\b${name}\\b`).test(lower)) return { type: 'molecule', formula }
    }
    const plain = q.replace(/[₀₁₂₃₄₅₆₇₈₉]/g, (ch) => '₀₁₂₃₄₅₆₇₈₉'.indexOf(ch))
    const formula = /\b(H2O|CO2|CH4|NH3|C2H5OH|CH3OH|HCl|O2|N2|H2|SO2|C2H4|C2H6)\b/.exec(plain)
    if (formula) return { type: 'molecule', formula: formula[1] }
    return null
  }

  if (/\bpendulum\b/i.test(q)) {
    const spec = { type: 'pendulum' }
    const length = numAfter(/(?:length[^0-9]{0,20}|\bL\s*=\s*)(\d+(?:\.\d+)?)\s*(cm|m)\b/i)
    if (length != null) { spec.length = /cm\b/i.test(q.slice(q.search(/length|\bL\s*=/i))) && length > 5 ? length / 100 : length; spec.unit = 'm' }
    const angle = numAfter(/(\d+(?:\.\d+)?)\s*(?:°|degrees?)\b/i)
    if (angle != null) spec.angle = angle
    const mass = numAfter(/(\d+(?:\.\d+)?)\s*kg\b/i)
    if (mass != null) spec.mass = mass
    return spec
  }

  if (/\b(lever|seesaw|see-saw|principle\s+of\s+moments|moments?\s+about)\b/i.test(q)) {
    const spec = { type: 'lever' }
    const load = numAfter(/load[^0-9]{0,24}(\d+(?:\.\d+)?)\s*N\b/i)
    const effort = numAfter(/effort[^0-9]{0,24}(\d+(?:\.\d+)?)\s*N\b/i)
    const dLoad = numAfter(/load[^.?!]{0,60}?(\d+(?:\.\d+)?)\s*m\s+from\s+(?:the\s+)?fulcrum/i)
    const dEffort = numAfter(/effort[^.?!]{0,60}?(\d+(?:\.\d+)?)\s*m\s+from\s+(?:the\s+)?fulcrum/i)
    if (load != null) spec.load = load
    if (effort != null) spec.effort = effort
    if (dLoad != null) spec.loadDistance = dLoad
    if (dEffort != null) spec.effortDistance = dEffort
    return spec
  }

  if (/\b(buoyan\w*|upthrust|archimedes)\b|\b(floating|floats)\b[^.?!]{0,40}\b(water|liquid|density|submerged)\b/i.test(q)) {
    const spec = { type: 'buoyancy' }
    const pct = numAfter(/(\d+(?:\.\d+)?)\s*%\s*(?:submerged|under\s*(?:the\s*)?water|below\s*(?:the\s*)?surface)/i)
    if (pct != null) spec.submergedFraction = pct / 100
    const rhoObj = numAfter(/(?:density\s+of\s+(?:the\s+)?(?:block|object|wood|ice|cube)|(?:block|object)\s+density)[^0-9]{0,24}(\d+(?:\.\d+)?)/i)
    const rhoFluid = numAfter(/(?:density\s+of\s+(?:the\s+)?(?:water|liquid|fluid|oil)|(?:water|liquid|fluid)\s+density)[^0-9]{0,24}(\d+(?:\.\d+)?)/i)
    if (rhoObj != null) spec.objectDensity = rhoObj
    if (rhoFluid != null) spec.fluidDensity = rhoFluid
    return spec
  }
  return null
}

// Returns a drawing spec that is certain to match the question, or null.
// needIntent: only answer when the student asked for (or the reply promised) a drawing.
export function autoDraw(question, reply, tool, needIntent = true) {
  try {
    const q = String(question || '')
    if (needIntent && !wantsDrawing(q, reply, tool)) return null
    // Registry fallback order (most specific first); each entry is a drawing
    // code can work out exactly from the words, never a guess.
    const builders = {
      incline: () => inclineFrom(q),
      supply_demand: () => supplyDemandFrom(q, reply),
      geometry: () => triangleFrom(q, reply),
      plant_cell: () => { const s = templateFrom(q); return s?.type === 'plant_cell' ? s : null },
      animal_cell: () => { const s = templateFrom(q); return s?.type === 'animal_cell' ? s : null },
      leaf_section: () => { const s = templateFrom(q); return s?.type === 'leaf_section' ? s : null },
      titration: () => { const s = templateFrom(q); return s?.type === 'titration' ? s : null },
      distillation: () => { const s = templateFrom(q); return s?.type === 'distillation' ? s : null },
      electrolysis: () => { const s = templateFrom(q); return s?.type === 'electrolysis' ? s : null },
      prism: () => { const s = scienceFrom(q); return s?.type === 'prism' ? s : null },
      bohr: () => { const s = scienceFrom(q); return s?.type === 'bohr' ? s : null },
      molecule: () => { const s = scienceFrom(q); return s?.type === 'molecule' ? s : null },
      pendulum: () => { const s = scienceFrom(q); return s?.type === 'pendulum' ? s : null },
      lever: () => { const s = scienceFrom(q); return s?.type === 'lever' ? s : null },
      buoyancy: () => { const s = scienceFrom(q); return s?.type === 'buoyancy' ? s : null },
      logic_gate: () => { const s = scienceFrom(q); return s?.type === 'logic_gate' ? s : null },
      cross_section: () => profileFromQuestion(q),
      country_map: () => mapFromQuestion(q),
      punnett: () => punnettFrom(q),
      timeline: () => timelineFrom(q, reply),
      miller_plane: () => {
        if (!/miller|\(\s*h\s*k\s*l\s*\)|unit cell|crystal/i.test(q + ' ' + (reply || '').slice(0, 4000))) return null
        const hkl = millerFrom(q, reply)
        return hkl && hkl.every((n) => Math.abs(n) <= 6) ? { type: 'miller_plane', h: hkl[0], k: hkl[1], l: hkl[2] } : null
      },
      graph: () => {
        if (tool !== 'graph' && !ASK.test(q)) return null
        const curves = curvesFrom(q)
        return curves.length ? { type: 'graph', title: curves.map((c) => c.label).join(' and '), xlabel: 'x', ylabel: 'y', curves } : null
      },
    }
    for (const id of FALLBACK_ORDER) {
      const spec = builders[id] && builders[id]()
      if (spec) return spec
    }
  } catch (e) { /* no safety net this time */ }
  return null
}

// The server's last step. Returns { text, drawn, wanted, events } where
// events lists { type, source: model|fallback|dropped } for the trail log.
//  drawn  - how many drawings the final text holds
//  wanted - the student wanted a drawing but there is none (the server may try once more)
export function finalizeDrawings(text, { question = '', tool = '', diagramExpected = false } = {}) {
  const stats = {}
  const loose = autoDraw(question, text, tool, false) // used in place of a broken drawing
  let out = canonicalizeDrawings(text, { final: true, fallback: loose, stats, question })
  let drawn = stats.drawn
  const events = [...(stats.events || [])]
  if (!drawn) {
    const sure = autoDraw(question, out, tool, true)
    if (sure) { out = out.trimEnd() + drawingBlock(sure); drawn = 1; events.push({ type: inferType(sure) || 'unknown', source: 'fallback' }) }
  }
  // The diagram rules were sent for this question but the model drew nothing.
  // An incline can be worked out exactly from the question, so add it rather
  // than leaving the student with no diagram (other topics stay model-only).
  if (!drawn && diagramExpected) {
    const sure = inclineFrom(question) || supplyDemandFrom(question, out) || triangleFrom(question, out) || templateFrom(question) || scienceFrom(question) || profileFromQuestion(question) || mapFromQuestion(question)
    if (sure) { out = out.trimEnd() + drawingBlock(sure); drawn = 1; events.push({ type: inferType(sure) || 'unknown', source: 'fallback' }) }
  }
  const wanted = drawn === 0 && wantsDrawing(question, out, tool) && (stats.dropped > 0 || ASK.test(String(question || '')) || tool === 'graph')
  return { text: out.replace(/\n{3,}/g, '\n\n'), drawn, wanted, events }
}
