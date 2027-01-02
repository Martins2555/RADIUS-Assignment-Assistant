// Prepares Natural Earth admin-1 (state/province) boundaries as lazy static
// chunks: public/admin1/<CC>.json, fetched only when a map needs them, so
// they never enter the main JS bundle. Source data comes from the
// react-svg-worldmap-regions package, which bundles Natural Earth 1:10m
// admin-1 boundaries. Natural Earth data is public domain
// (https://www.naturalearthdata.com/about/terms-of-use/); the map renderer
// prints the attribution on every map that uses it.
//
// Geometry is simplified with Douglas-Peucker (tolerance ~0.008 degrees,
// well under one screen pixel at map size) and coordinates quantised to
// 3 decimal places, which keeps each country chunk small (Nigeria's 37
// states + FCT are a few tens of KB, ~10 KB gzipped).
//
// The same source also yields high-fidelity country outlines in
// public/countries/<CC>.json: the outer boundary of each country,
// extracted from the admin-1 polygons (edges shared by two states are
// internal and drop out; edges used once are coast or national border),
// simplified at a finer tolerance (~0.0035 degrees, about 400 m) so
// boundaries stay accurate when a student zooms in, instead of turning
// into straight-line segments. These chunks are fetched lazily per
// country (target / highlighted / visible when zoomed), never bundled.
// Very large coastlines (Canada, Russia) simplify a step further so no
// single chunk grows past ~90 KB.
import { createRequire } from 'node:module'
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { feature } from 'topojson-client'
import { allRegionCountries } from 'react-svg-worldmap-regions'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const sourceDir = join(root, 'node_modules/react-svg-worldmap-regions/dist/regions')
const outputDir = join(root, 'public/admin1')
const countryOutputDir = join(root, 'public/countries')
const require = createRequire(import.meta.url)

const TOLERANCE = 0.008 // degrees
const quantise = (v) => Math.round(v * 1000) / 1000

function simplifyChain(pts, tolerance) {
  if (pts.length < 3) return pts
  const keep = new Array(pts.length).fill(false)
  keep[0] = true
  keep[pts.length - 1] = true
  const stack = [[0, pts.length - 1]]
  while (stack.length) {
    const [a, b] = stack.pop()
    const [ax, ay] = pts[a]
    const [bx, by] = pts[b]
    const dx = bx - ax
    const dy = by - ay
    const len = Math.hypot(dx, dy) || 1e-12
    let worst = -1
    let worstDist = tolerance
    for (let i = a + 1; i < b; i++) {
      const dist = Math.abs(dy * pts[i][0] - dx * pts[i][1] + bx * ay - by * ax) / len
      if (dist > worstDist) { worstDist = dist; worst = i }
    }
    if (worst > 0) {
      keep[worst] = true
      stack.push([a, worst], [worst, b])
    }
  }
  return pts.filter((_, i) => keep[i])
}

function simplifyRing(ring, tolerance = TOLERANCE, keepSmall = true) {
  if (!Array.isArray(ring) || ring.length < 4) return ring
  let pts = ring.map(([x, y]) => [quantise(x), quantise(y)])
  // Drop the duplicated closing point, then split the closed ring at the
  // point farthest from the start and simplify the two open chains.
  // (Running Douglas-Peucker directly on a closed ring degenerates: the
  // first segment is a single point, every distance is zero, and nothing
  // is ever simplified.)
  if (pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1]) pts = pts.slice(0, -1)
  if (pts.length < 4) return keepSmall ? [...pts, pts[0]] : pts
  let far = 0
  let farDist = -1
  pts.forEach(([x, y], i) => {
    const dist = (x - pts[0][0]) ** 2 + (y - pts[0][1]) ** 2
    if (dist > farDist) { farDist = dist; far = i }
  })
  const chainA = simplifyChain(pts.slice(0, far + 1), tolerance)
  const chainB = simplifyChain([...pts.slice(far), pts[0]], tolerance)
  const out = [...chainA, ...chainB.slice(1)]
  // A closed ring must stay closed and keep at least a triangle of area.
  if (out.length < 4) return keepSmall ? [...pts, pts[0]] : out
  if (out[0][0] !== out[out.length - 1][0] || out[0][1] !== out[out.length - 1][1]) out.push(out[0])
  return out
}

function simplifyGeometry(geometry) {
  if (!geometry) return geometry
  if (geometry.type === 'Polygon') {
    return { type: 'Polygon', coordinates: geometry.coordinates.map((ring) => simplifyRing(ring)) }
  }
  if (geometry.type === 'MultiPolygon') {
    return { type: 'MultiPolygon', coordinates: geometry.coordinates.map((poly) => poly.map((ring) => simplifyRing(ring))) }
  }
  return geometry
}

// Outer boundary rings of a country from its admin-1 polygons. Shared
// state borders appear twice (once from each side) and cancel out; the
// remaining single-use edges stitch back into closed coast/border rings
// (including hole rings around enclaves, which the renderer fills with
// the even-odd rule).
function outerRings(collection) {
  const key = (pt) => `${Math.round(pt[0] * 1e5)},${Math.round(pt[1] * 1e5)}`
  const edgeId = (a, b) => {
    const ka = key(a)
    const kb = key(b)
    return ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`
  }
  const edgeCount = new Map()
  const edgeEnds = new Map()
  for (const f of collection.features) {
    const polygons = f.geometry?.type === 'Polygon' ? [f.geometry.coordinates]
      : f.geometry?.type === 'MultiPolygon' ? f.geometry.coordinates : []
    for (const polygon of polygons) {
      for (const ring of polygon) {
        for (let i = 0; i < ring.length - 1; i++) {
          const a = ring[i]
          const b = ring[i + 1]
          if (a[0] === b[0] && a[1] === b[1]) continue
          const id = edgeId(a, b)
          edgeCount.set(id, (edgeCount.get(id) || 0) + 1)
          if (!edgeEnds.has(id)) edgeEnds.set(id, [a, b])
        }
      }
    }
  }
  const adjacency = new Map()
  for (const [id, count] of edgeCount) {
    if (count !== 1) continue
    const [a, b] = edgeEnds.get(id)
    for (const [pt, neighbour] of [[a, b], [b, a]]) {
      const k = key(pt)
      if (!adjacency.has(k)) adjacency.set(k, { point: pt, neighbours: [] })
      adjacency.get(k).neighbours.push(neighbour)
    }
  }
  const used = new Set()
  const rings = []
  for (const [startKey, node] of adjacency) {
    for (const first of node.neighbours) {
      if (used.has(edgeId(node.point, first))) continue
      const ring = [node.point, first]
      used.add(edgeId(node.point, first))
      let prev = node.point
      let cur = first
      let guard = 0
      while (key(cur) !== startKey && guard++ < 200000) {
        const options = (adjacency.get(key(cur))?.neighbours || []).filter((n) => !used.has(edgeId(cur, n)))
        if (!options.length) break
        let next = options[0]
        if (options.length > 1) {
          // At a junction (quadripoint, enclave corner) take the sharpest
          // left turn so the ring keeps hugging the land boundary.
          const inAngle = Math.atan2(cur[1] - prev[1], cur[0] - prev[0])
          let best = Infinity
          for (const option of options) {
            let turn = Math.atan2(option[1] - cur[1], option[0] - cur[0]) - inAngle
            while (turn > Math.PI) turn -= 2 * Math.PI
            while (turn < -Math.PI) turn += 2 * Math.PI
            if (turn < best) { best = turn; next = option }
          }
        }
        used.add(edgeId(cur, next))
        prev = cur
        cur = next
        ring.push(cur)
      }
      if (ring.length >= 4 && key(ring[ring.length - 1]) === startKey) rings.push(ring)
    }
  }
  return rings
}

function countryOutline(collection, name) {
  const raw = outerRings(collection)
  // Finer tolerance than admin-1 so zoomed boundaries stay accurate;
  // step coarser only while a chunk would exceed ~90 KB.
  for (const tolerance of [0.0035, 0.008, 0.016, 0.032, 0.05]) {
    // At coarser steps, islets smaller than the tolerance itself drop out
    // (they are sub-pixel until very deep zoom); the mainland keeps its
    // shape. Only the handful of huge coastlines ever reach these steps.
    const rings = raw
      .filter((ring) => {
        if (tolerance <= 0.008) return true
        const lons = ring.map((pt) => pt[0])
        const lats = ring.map((pt) => pt[1])
        return Math.max(...lons) - Math.min(...lons) > tolerance || Math.max(...lats) - Math.min(...lats) > tolerance
      })
      .map((ring) => simplifyRing(ring, tolerance, false))
      .filter((ring) => ring.length >= 4)
    const json = JSON.stringify({ name, rings })
    if (json.length <= 90000 || tolerance === 0.05) return json
  }
  return JSON.stringify({ name, rings: [] })
}

await mkdir(outputDir, { recursive: true })
await mkdir(countryOutputDir, { recursive: true })
const files = (await readdir(sourceDir)).filter((file) => /^[A-Z]{2}\.cjs$/.test(file))
const countries = {}
for (const file of files) {
  const code = file.slice(0, 2)
  const { topology } = require(join(sourceDir, file))
  const collection = feature(topology, topology.objects.regions)
  if (!collection.features?.length) continue
  countries[code] = { name: allRegionCountries[code]?.name || code, count: collection.features.length }
  const simplified = {
    type: 'FeatureCollection',
    features: collection.features.map((f) => ({
      type: 'Feature',
      properties: f.properties,
      geometry: simplifyGeometry(f.geometry),
    })),
  }
  await writeFile(join(outputDir, `${code}.json`), JSON.stringify(simplified))
  await writeFile(join(countryOutputDir, `${code}.json`), countryOutline(collection, countries[code].name))
}
await writeFile(join(outputDir, 'index.json'), JSON.stringify(countries))
await writeFile(join(countryOutputDir, 'index.json'), JSON.stringify(countries))
console.log(`Prepared Natural Earth admin-1 + country outline data for ${Object.keys(countries).length} countries.`)

// Populated places (capitals and towns) from the slimmed Natural Earth
// 1:10m extract in scripts/data/populated-places.json (public domain; see
// the "source" note inside that file). Split into lazy per-country chunks
// public/places/<ISO>.json — [name, lon, lat, minZoom, capitalTier, pop],
// capitalTier 2 = national capital, 1 = state/province capital — plus one
// small public/places/capitals.json with every national capital, so a
// world/continent map can label capitals across all continents without
// fetching a chunk per country. Towns load per country only when the
// student zooms into that country.
const placesOutputDir = join(root, 'public/places')
await mkdir(placesOutputDir, { recursive: true })
const placesSource = JSON.parse(await readFile(join(root, 'scripts/data/populated-places.json'), 'utf8'))
const placesByCountry = new Map()
const capitals = []
for (const [iso, name, lon, lat, minZoom, tier, pop, country] of placesSource.places) {
  if (!/^[A-Z]{2}$/.test(iso)) continue
  if (!placesByCountry.has(iso)) placesByCountry.set(iso, [])
  placesByCountry.get(iso).push([name, lon, lat, minZoom, tier, pop])
  if (tier === 2) capitals.push([name, lon, lat, minZoom, tier, pop, country])
}
const placesIndex = {}
for (const [iso, places] of placesByCountry) {
  placesIndex[iso] = places.length
  await writeFile(join(placesOutputDir, `${iso}.json`), JSON.stringify({ places }))
}
capitals.sort((a, b) => a[3] - b[3] || b[5] - a[5])
await writeFile(join(placesOutputDir, 'capitals.json'), JSON.stringify({ places: capitals }))
await writeFile(join(placesOutputDir, 'index.json'), JSON.stringify(placesIndex))
console.log(`Prepared Natural Earth populated places for ${placesByCountry.size} countries (${capitals.length} national capitals).`)
