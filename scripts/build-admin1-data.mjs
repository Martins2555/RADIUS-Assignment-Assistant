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
import { createRequire } from 'node:module'
import { mkdir, readdir, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { feature } from 'topojson-client'
import { allRegionCountries } from 'react-svg-worldmap-regions'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const sourceDir = join(root, 'node_modules/react-svg-worldmap-regions/dist/regions')
const outputDir = join(root, 'public/admin1')
const require = createRequire(import.meta.url)

const TOLERANCE = 0.008 // degrees
const quantise = (v) => Math.round(v * 1000) / 1000

function simplifyRing(ring) {
  if (!Array.isArray(ring) || ring.length < 4) return ring
  const pts = ring.map(([x, y]) => [quantise(x), quantise(y)])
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
    let worstDist = TOLERANCE
    for (let i = a + 1; i < b; i++) {
      const dist = Math.abs(dy * pts[i][0] - dx * pts[i][1] + bx * ay - by * ax) / len
      if (dist > worstDist) { worstDist = dist; worst = i }
    }
    if (worst > 0) {
      keep[worst] = true
      stack.push([a, worst], [worst, b])
    }
  }
  const out = pts.filter((_, i) => keep[i])
  // A closed ring must stay closed and keep at least a triangle of area.
  if (out.length < 4) return pts
  if (out[0][0] !== out[out.length - 1][0] || out[0][1] !== out[out.length - 1][1]) out.push(out[0])
  return out
}

function simplifyGeometry(geometry) {
  if (!geometry) return geometry
  if (geometry.type === 'Polygon') {
    return { type: 'Polygon', coordinates: geometry.coordinates.map(simplifyRing) }
  }
  if (geometry.type === 'MultiPolygon') {
    return { type: 'MultiPolygon', coordinates: geometry.coordinates.map((poly) => poly.map(simplifyRing)) }
  }
  return geometry
}

await mkdir(outputDir, { recursive: true })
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
}
await writeFile(join(outputDir, 'index.json'), JSON.stringify(countries))
console.log(`Prepared Natural Earth admin-1 data for ${Object.keys(countries).length} countries.`)
