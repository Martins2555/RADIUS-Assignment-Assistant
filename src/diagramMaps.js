// Map helpers for the country_map diagram type (Phase 3).
//
// Geometry itself is NOT in this file (and not in the main bundle): country
// outlines lazy-load from countryOutlines.js and Natural Earth admin-1
// state/province boundaries are generated at build time into
// public/admin1/<CC>.json (scripts/build-admin1-data.mjs, simplified +
// quantised) and fetched only when a map actually needs them. Natural Earth
// data is public domain; the renderer prints the attribution on every map.
//
// This module only carries the small, deterministic logic: the Nigeria state
// name/abbreviation list (36 states + FCT), choropleth binning (values are
// always supplied by the model/student, never invented here), and parsing an
// unambiguous map request out of the student's own words for the fallback /
// forcePreset path.

import { mapNameKey } from './mapRegions.js'

// [name, abbreviation, aliases] — names match the Natural Earth admin-1
// dataset (which spells Nasarawa "Nassarawa"; both spellings resolve).
export const NIGERIA_STATES = [
  ['Abia', 'AB'], ['Adamawa', 'AD'], ['Akwa Ibom', 'AK'], ['Anambra', 'AN'],
  ['Bauchi', 'BA'], ['Bayelsa', 'BY'], ['Benue', 'BE'], ['Borno', 'BO'],
  ['Cross River', 'CR'], ['Delta', 'DE'], ['Ebonyi', 'EB'], ['Edo', 'ED'],
  ['Ekiti', 'EK'], ['Enugu', 'EN'],
  ['Federal Capital Territory', 'FCT', ['FCT', 'Abuja', 'Federal Capital']],
  ['Gombe', 'GO'], ['Imo', 'IM'], ['Jigawa', 'JI'], ['Kaduna', 'KD'],
  ['Kano', 'KN'], ['Katsina', 'KT'], ['Kebbi', 'KE'], ['Kogi', 'KO'],
  ['Kwara', 'KW'], ['Lagos', 'LA'],
  ['Nasarawa', 'NA', ['Nassarawa']],
  ['Niger', 'NI'], ['Ogun', 'OG'], ['Ondo', 'ON'], ['Osun', 'OS'],
  ['Oyo', 'OY'], ['Plateau', 'PL'], ['Rivers', 'RI'], ['Sokoto', 'SO'],
  ['Taraba', 'TA'], ['Yobe', 'YO'], ['Zamfara', 'ZA'],
].map(([name, abbr, aliases = []]) => ({ name, abbr, aliases }))

const STATE_BY_KEY = new Map()
for (const s of NIGERIA_STATES) {
  for (const n of [s.name, s.abbr, ...s.aliases]) STATE_BY_KEY.set(mapNameKey(n), s)
  // "Lagos State" / "FCT" style names resolve too.
  STATE_BY_KEY.set(mapNameKey(`${s.name} State`), s)
}

// Resolve any spelling of a Nigerian state to its canonical entry, or null.
// A bare abbreviation only counts when it is not also a common word; the
// two-letter codes are matched case-sensitively by callers that scan prose.
export function findNigeriaState(value) {
  const raw = String(value || '').trim()
  if (!raw) return null
  const direct = STATE_BY_KEY.get(mapNameKey(raw))
  if (direct) return direct
  const stripped = raw.replace(/\s+state$/i, '')
  return STATE_BY_KEY.get(mapNameKey(stripped)) || null
}

export const isNigeria = (value) => mapNameKey(value) === 'nigeria'

// States the spec asks to highlight: "highlightStates" (preferred), or
// "highlight" entries that are Nigerian state names on a Nigeria map.
export function highlightedStates(spec) {
  const out = []
  const push = (v) => {
    const s = findNigeriaState(v)
    if (s && !out.includes(s.name)) out.push(s.name)
  }
  ;(Array.isArray(spec?.highlightStates) ? spec.highlightStates : []).forEach(push)
  if (isNigeria(spec?.country || spec?.name)) {
    ;(Array.isArray(spec?.highlight) ? spec.highlight : []).forEach(push)
  }
  return out
}

// Choropleth values from a spec, normalised to a Map keyed by mapNameKey.
// Accepted shapes (model-friendly):
//   "values": {"Lagos": 12, "Kano": 4}            (with optional "unit"/"valueLabel")
//   "choropleth": {"values": {...}, "unit": "%", "label": "Rainfall"}
//   "values": [{"region": "Lagos", "value": 12}, {"state": "Kano", "value": 4}]
// Non-numeric entries are dropped, never guessed.
export function choroplethValues(spec) {
  const ch = spec?.choropleth && typeof spec.choropleth === 'object' ? spec.choropleth : {}
  const raw = ch.values ?? spec?.values ?? spec?.stateValues ?? spec?.data
  const values = new Map()
  const add = (name, value) => {
    const v = Number(value)
    const label = String(name || '').trim()
    if (!label || !Number.isFinite(v)) return
    const state = findNigeriaState(label)
    values.set(mapNameKey(state ? state.name : label), { name: state ? state.name : label, value: v })
  }
  if (Array.isArray(raw)) {
    for (const item of raw.slice(0, 80)) {
      if (item && typeof item === 'object') add(item.region ?? item.state ?? item.name ?? item.country, item.value)
    }
  } else if (raw && typeof raw === 'object') {
    for (const [name, value] of Object.entries(raw).slice(0, 80)) add(name, value)
  }
  return {
    values,
    unit: String(ch.unit ?? spec?.unit ?? '').trim().slice(0, 24),
    label: String(ch.label ?? spec?.valueLabel ?? spec?.choroplethLabel ?? '').trim().slice(0, 48),
  }
}

const fmtVal = (v) => {
  if (!Number.isFinite(v)) return '?'
  const rounded = Math.abs(v) >= 100 ? Math.round(v) : Math.round(v * 100) / 100
  return String(Number(rounded.toPrecision(4)))
}
export { fmtVal as formatMapValue }

// Equal-interval bins with a "nice" step (1/2/2.5/5 x 10^k), at most 5 bins.
// Deterministic: same values in, same legend out. A single distinct value
// gets a single bin. Returns { min, max, bins: [{from, to, label}] } where
// every bin except the last is [from, to) and the last includes `to`.
export function choroplethBins(numbers) {
  const vals = (Array.isArray(numbers) ? numbers : []).filter((v) => v !== null && v !== '' && typeof v !== 'boolean').map(Number).filter(Number.isFinite)
  if (!vals.length) return null
  const min = Math.min(...vals)
  const max = Math.max(...vals)
  if (min === max) return { min, max, bins: [{ from: min, to: max, label: fmtVal(min) }] }
  const rawStep = (max - min) / 4
  const mag = 10 ** Math.floor(Math.log10(rawStep))
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= rawStep) || 10 * mag
  const start = Math.floor(min / step) * step
  const bins = []
  for (let from = start; from < max && bins.length < 5; from += step) {
    const to = from + step
    bins.push({ from, to, label: `${fmtVal(from)}–${fmtVal(to)}` })
  }
  if (!bins.length) bins.push({ from: start, to: start + step, label: `${fmtVal(start)}–${fmtVal(start + step)}` })
  // The top bin must actually contain the maximum (5-bin cap can clip it).
  const last = bins[bins.length - 1]
  if (last.to < max) {
    last.to = max
    last.label = `${fmtVal(last.from)}–${fmtVal(max)}`
  }
  return { min, max, bins }
}

export function choroplethBinIndex(value, bins) {
  if (!bins?.length || !Number.isFinite(value)) return -1
  for (let i = 0; i < bins.length; i++) {
    const b = bins[i]
    if (value >= b.from && (value < b.to || i === bins.length - 1)) return i
  }
  return value < bins[0].from ? 0 : bins.length - 1
}

// Does this spec need admin-1 (state/province) geometry loaded?
export function needsAdmin1(spec) {
  if (!spec || typeof spec !== 'object') return false
  if (spec.states === true || spec.admin1 === true || spec.showStates === true || spec.labelStates === true) return true
  if (highlightedStates(spec).length) return true
  const { values } = choroplethValues(spec)
  if (values.size && isNigeria(spec.country || spec.name)) return true
  const locations = Array.isArray(spec.locations) ? spec.locations : []
  if (locations.some((loc) => loc && typeof loc === 'object' && (loc.state || loc.region) && findNigeriaState(loc.state || loc.region))) return true
  return false
}

// ---------------------------------------------------------------------------
// Deterministic fallback: an unambiguous map request in the student's words.
// Only Nigeria-states requests are worked out here (the geometry and state
// list are known exactly); anything vaguer is left to the model + recipe 12.
// Verb forms count (highlighting/shading/locating/labelling/mapping), the
// Phase 2 lesson: noun-only triggers let natural phrasings fall to sketch.
// ---------------------------------------------------------------------------
const MAP_VERB = '(?:highlight\\w*|shade\\w*|shading|locate\\w*|locating|label\\w*|mark\\w*|show\\w*|draw\\w*|sketch\\w*|map\\w*)'

function statesNamedIn(q) {
  const found = []
  for (const s of NIGERIA_STATES) {
    const names = [s.name, ...s.aliases.filter((a) => a.length > 3)]
    for (const name of names) {
      const re = new RegExp(`\\b${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i')
      const m = re.exec(q)
      if (m) {
        found.push({ name: s.name, at: m.index })
        break
      }
    }
  }
  return found.sort((a, b) => a.at - b.at).map((f) => f.name)
}

export function mapFromQuestion(question) {
  const q = String(question || '')
  if (!q.trim()) return null
  // Known historical preset first: the same question must draw the same
  // schematic map on every account, instead of whatever route/region
  // coordinates a model happens to invent that day.
  const historical = historicalPresetFromQuestion(q)
  if (historical) return historical
  const mentionsNigeria = /\bnigeria\b|\bnigerian\b/i.test(q)
  const named = statesNamedIn(q)
  // "Niger" the state vs the country: only count it with "State" or a
  // Nigeria-map context, so "map of Niger" is never hijacked.
  const namedStates = named.filter((n) => n !== 'Niger' || /\bniger\s+state\b/i.test(q) || mentionsNigeria)
  const wantsStates = /\bstates?\s+(?:of|in)\s+nigeria\b|\bnigerian\s+states?\b|\bnigeria\b[^.?!]{0,30}\bstates?\b|\bstates?\b[^.?!]{0,20}\bnigeria\b/i.test(q)
  const mapContext = new RegExp(`\\bmap\\b|\\b${MAP_VERB}\\b[^.?!]{0,60}\\bstate\\b`, 'i').test(q)

  // "Highlight Lagos State", "shading Kano and Kaduna states on a map of
  // Nigeria", "locate Lagos on the map of Nigeria", "map of Nigeria showing
  // Lagos and Kano" — named states + a map/highlight verb.
  if (namedStates.length && (mentionsNigeria || wantsStates || /\b\w+\s+state\b/i.test(q)) && mapContext) {
    // A choropleth with data must come from the model (values are never
    // invented from prose), so do not force a plain highlight map over it.
    if (/\bchoropleth\b/i.test(q)) return null
    const spec = {
      type: 'country_map',
      country: 'Nigeria',
      states: true,
      labels: true,
      highlightStates: namedStates.slice(0, 12),
      title: `Nigeria — ${namedStates.slice(0, 3).join(', ')}${namedStates.length > 3 ? '…' : ''} highlighted`,
      caption: `Map of Nigeria with ${namedStates.join(', ')} highlighted; state boundaries are from Natural Earth (public domain).`,
    }
    return spec
  }
  // "Draw a map of Nigeria showing its states", "label the states of
  // Nigeria", "map of Nigeria with state boundaries".
  if ((mentionsNigeria || wantsStates) && wantsStates && new RegExp(`\\b${MAP_VERB}\\b|\\bmap\\b`, 'i').test(q)) {
    if (/\bchoropleth\b/i.test(q)) return null
    return {
      type: 'country_map',
      country: 'Nigeria',
      states: true,
      labels: true,
      title: 'Nigeria — states',
      caption: 'Map of Nigeria showing its 36 states and the Federal Capital Territory; boundaries are from Natural Earth (public domain).',
    }
  }
  return null
}

// ---------------------------------------------------------------------------
// Historical schematic overlay on a country/region map: trade/migration
// routes, approximate historical regions and movement arrows, drawn over
// the real Natural Earth boundaries. Coordinates are the model's own
// approximate lon/lat for places it names in the answer; the renderer and
// caption always label the overlay schematic, so an approximate route or
// region is never presented as a surveyed historical border.
// ---------------------------------------------------------------------------
function overlayPoint(item) {
  let lon = null
  let lat = null
  if (Array.isArray(item)) { lon = Number(item[0]); lat = Number(item[1]) }
  else if (item && typeof item === 'object') { lon = Number(item.lon ?? item.lng ?? item.x); lat = Number(item.lat ?? item.y) }
  if (!Number.isFinite(lon) || !Number.isFinite(lat)) return null
  if (lon < -180 || lon > 180 || lat < -90 || lat > 90) return null
  return [lon, lat]
}
const overlayPoints = (raw, cap) => (Array.isArray(raw) ? raw.slice(0, cap).map(overlayPoint).filter(Boolean) : [])
const overlayLabel = (item) => String(item?.label || item?.name || '').trim().slice(0, 44)

// Deterministic preset for the classic school question: trans-Saharan
// trade routes + the extent of the Mali Empire. Route waypoints are the
// real lon/lat of the named trading towns (Sijilmasa, Taghaza, Walata,
// Timbuktu, Djenné, Gao, Ghadames...); the empire polygon is a schematic
// approximation of its c.1350 extent (Atlantic coast to the Gao bend,
// Sahara edge to the Guinea highlands) and is labelled approximate, never
// a surveyed border. One canonical drawing replaces per-model invention,
// so the same question looks the same on every account.
export function maliEmpirePreset({ routes = true, empire = true } = {}) {
  return {
    type: 'country_map',
    country: 'West Africa',
    title: empire && routes
      ? 'Trans-Saharan trade routes and the Mali Empire'
      : empire ? 'Extent of the Mali Empire (approx.)' : 'Trans-Saharan trade routes',
    labels: true,
    locations: [
      { name: 'Sijilmasa', lon: -4.3, lat: 31.3 },
      { name: 'Taghaza', lon: -5.0, lat: 23.6 },
      { name: 'Walata', lon: -7.0, lat: 17.3 },
      { name: 'Timbuktu', lon: -3.0, lat: 16.8 },
      { name: 'Djenné', lon: -4.6, lat: 13.9 },
      { name: 'Gao', lon: 0.0, lat: 16.3 },
      { name: 'Ghadames', lon: 9.5, lat: 30.1 },
    ],
    overlay: {
      regions: empire ? [{
        label: 'Mali Empire (approx.)',
        labelAt: [-8.5, 20.8],
        polygon: [[-17, 15], [-16.5, 19], [-13, 22.5], [-7, 24], [-1, 22.5], [3.5, 19.5], [5, 16], [2, 13], [-3, 11], [-8, 10], [-13, 11], [-16, 13]],
      }] : [],
      routes: routes ? [
        { label: 'Sijilmasa–Taghaza–Timbuktu', points: [[-4.3, 31.3], [-5.0, 23.6], [-3.0, 16.8]], arrow: false },
        { label: 'Marrakech–Walata–Djenné', points: [[-8.0, 31.6], [-9.7, 28.0], [-10.4, 21.5], [-7.0, 17.3], [-4.6, 13.9]], arrow: false },
        { label: 'Tripoli–Ghadames–Gao', points: [[13.2, 32.9], [9.5, 30.1], [10.2, 25.0], [8.0, 17.0], [0.0, 16.3]], arrow: false },
        { label: '', points: [[-3.0, 16.8], [-1.5, 16.9], [0.0, 16.3]], arrow: false },
      ] : [],
      arrows: [],
    },
    caption: 'Schematic historical map: trans-Saharan trade routes through Sijilmasa, Taghaza, Walata, Timbuktu, Djenné and Gao, with the approximate extent of the Mali Empire hatched over modern Natural Earth (public domain) boundaries — the pattern, not exact historical borders.',
  }
}

export function historicalPresetFromQuestion(question) {
  const q = String(question || '')
  const routes = /\btrans[-\s]?saharan\b/i.test(q)
  const empire = /\b(mali empire|empire of mali)\b/i.test(q)
  if (!routes && !empire) return null
  if (!/\b(map|draw\w*|show\w*|sketch\w*|extent|routes?)\b/i.test(q)) return null
  return maliEmpirePreset({ routes, empire })
}

function parseHistoricalOverlay(spec) {
  const host = spec?.overlay && typeof spec.overlay === 'object' ? spec.overlay
    : spec?.historical && typeof spec.historical === 'object' ? spec.historical : {}
  const pick = (...keys) => {
    for (const key of keys) {
      if (Array.isArray(host[key])) return host[key]
      if (Array.isArray(spec?.[key])) return spec[key]
    }
    return []
  }
  const routes = pick('routes', 'historicalRoutes', 'tradeRoutes')
    .slice(0, 6)
    .map((item) => ({
      label: overlayLabel(item),
      points: overlayPoints(item?.points ?? item?.path ?? item?.via, 24),
      dashed: item?.dashed === true,
      arrow: item?.arrow !== false,
    }))
    .filter((route) => route.points.length >= 2)
  const regions = pick('regions', 'historicalRegions', 'areas')
    .slice(0, 6)
    .map((item) => ({
      label: overlayLabel(item),
      polygon: overlayPoints(item?.polygon ?? item?.points ?? item?.outline, 40),
      labelAt: overlayPoint(item?.labelAt),
    }))
    .filter((region) => region.polygon.length >= 3)
  const arrows = pick('arrows', 'movements')
    .slice(0, 8)
    .map((item) => ({
      label: overlayLabel(item),
      from: overlayPoint(item?.from),
      to: overlayPoint(item?.to),
    }))
    .filter((arrow) => arrow.from && arrow.to)
  return { routes, regions, arrows }
}

export function historicalOverlay(spec) {
  const overlay = parseHistoricalOverlay(spec)
  // Canonicalisation: a spec that is clearly the trans-Saharan / Mali
  // Empire map but whose overlay is missing or degenerate (one vague
  // route, no empire region — the inconsistent drawings students saw)
  // gets the deterministic preset overlay instead of invented geometry.
  // A complete model overlay (several routes and a region) is kept.
  const text = [spec?.title, spec?.country, spec?.name,
    ...overlay.routes.map((r) => r.label), ...overlay.regions.map((r) => r.label)].join(' ')
  const empire = /\bmali empire\b/i.test(text)
  if (empire && (overlay.routes.length < 2 || !overlay.regions.length)) {
    return parseHistoricalOverlay(maliEmpirePreset({ routes: true, empire: true }))
  }
  return overlay
}

export const hasHistoricalOverlay = (spec) => {
  const overlay = historicalOverlay(spec)
  return overlay.routes.length + overlay.regions.length + overlay.arrows.length > 0
}
