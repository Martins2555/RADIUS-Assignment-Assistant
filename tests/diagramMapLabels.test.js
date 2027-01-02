import { test, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { loadRegionCollection } from 'react-svg-worldmap-regions'
import { renderDiagram } from '../src/diagrams.js'
import { mapFromQuestion, historicalOverlay } from '../src/diagramMaps.js'
import { finalizeDrawings } from '../src/drawingExtract.js'
import outlines from '../src/countryOutlines.js'

const palette = { text: '#111827', sub: '#4b5563', accent: '#16a34a', bg: '#ffffff', grid: '#d1d5db' }

// The committed slimmed Natural Earth extract the build script splits into
// lazy public/places/<ISO>.json chunks (generated chunks are gitignored
// and do not exist yet when CI runs tests).
const extract = JSON.parse(readFileSync(new URL('../scripts/data/populated-places.json', import.meta.url), 'utf8'))
const placesFor = (iso) => extract.places.filter((p) => p[0] === iso).map((p) => p.slice(1, 7))
const capitals = extract.places.filter((p) => p[5] === 2).map((p) => [...p.slice(1, 7), p[7]])

async function regionsFor(code, name, numeric) {
  const collection = await loadRegionCollection(code, { tier: 'all', level: 1 })
  return collection.regions.map((r) => ({ ...r, countryCode: code, countryName: name, countryNumeric: numeric }))
}

const labelTexts = (svg) => [...svg.matchAll(/<text[^>]*>([^<]+)<\/text>/g)].map((m) => m[1])

// Estimated label rectangles (halo copies deduped) must not overlap:
// the declutter queue guarantees this for map labels.
function expectNoLabelOverlap(svg) {
  const seen = new Set()
  const rects = []
  for (const m of svg.matchAll(/<text x="([\d.-]+)" y="([\d.-]+)" text-anchor="(\w+)" font-size="([\d.]+)"[^>]*>([^<]+)<\/text>/g)) {
    const [, xs, ys, anchor, sizes, text] = m
    const key = `${xs}|${ys}|${text}`
    if (seen.has(key)) continue
    seen.add(key)
    const size = Number(sizes)
    if (size > 11) continue // title/caption, not map labels
    const w = text.length * size * 0.6
    const x = Number(xs)
    const y = Number(ys)
    rects.push({ text, x: anchor === 'start' ? x : anchor === 'end' ? x - w : x - w / 2, y: y - size, w, h: size + 2 })
  }
  for (let i = 0; i < rects.length; i++) {
    for (let j = i + 1; j < rects.length; j++) {
      const a = rects[i]
      const b = rects[j]
      const overlap = a.x < b.x + b.w - 2 && a.x + a.w - 2 > b.x && a.y < b.y + b.h - 1 && a.y + a.h - 1 > b.y
      expect(overlap, `"${a.text}" overlaps "${b.text}"`).toBe(false)
    }
  }
  return rects
}

test('populated places extract: Nigeria towns and world capitals from Natural Earth', () => {
  expect(extract.source).toMatch(/Natural Earth.*public domain/i)
  const ng = placesFor('NG')
  expect(ng.length).toBeGreaterThanOrEqual(60)
  expect(ng.find((p) => p[0] === 'Abuja')?.[4]).toBe(2)
  expect(ng.find((p) => p[0] === 'Kano')?.[4]).toBe(1)
  expect(capitals.length).toBeGreaterThanOrEqual(200)
  expect(capitals.some((p) => p[0] === 'Tokyo')).toBe(true)
})

test('Nigeria map: neighbours and capital at overview, towns inside states on zoom', async () => {
  const regions = await regionsFor('NG', 'Nigeria', '566')
  const spec = { type: 'country_map', country: 'Nigeria', states: true, labels: true, title: 'Nigeria — states' }
  const overview = renderDiagram(spec, palette, { countryOutlines: outlines, mapRegions: regions, places: placesFor('NG') })
  const overviewLabels = labelTexts(overview.svg)
  expect(overviewLabels).toContain('Abuja')
  expect(overviewLabels).toContain('Cameroon')
  expect(overviewLabels).toContain('Benin')
  expect(overview.svg).toContain('boundaries &amp; places')
  expectNoLabelOverlap(overview.svg)

  const zoomed = renderDiagram(spec, palette, {
    countryOutlines: outlines, mapRegions: regions, places: placesFor('NG'),
    mapView: { scale: 3, cx: 7.5, cy: 9 },
  })
  const zoomLabels = labelTexts(zoomed.svg)
  // State names scale up and towns appear inside the states.
  expect(zoomLabels).toContain('Federal Capital Territory')
  for (const town of ['Abuja', 'Jos', 'Makurdi', 'Minna']) expect(zoomLabels, town).toContain(town)
  expect(zoomLabels.length).toBeGreaterThan(10)
  expectNoLabelOverlap(zoomed.svg)
})

test('world and Africa maps label countries and capitals across continents', () => {
  const world = renderDiagram(
    { type: 'country_map', country: 'World', title: 'World map' },
    palette, { countryOutlines: outlines, places: capitals },
  )
  const worldLabels = labelTexts(world.svg)
  for (const name of ['Russia', 'Canada', 'Brazil', 'Australia', 'India']) expect(worldLabels, name).toContain(name)
  for (const city of ['Tokyo', 'Cairo', 'Lagos', 'Beijing']) expect(worldLabels, city).toContain(city)
  expectNoLabelOverlap(world.svg)

  const africaZoom = renderDiagram(
    { type: 'country_map', country: 'Africa', title: 'Africa' },
    palette, { countryOutlines: outlines, places: capitals, mapView: { scale: 3, cx: 8, cy: 9 } },
  )
  const africaLabels = labelTexts(africaZoom.svg)
  for (const name of ['Nigeria', 'Niger', 'Chad', 'Cameroon']) expect(africaLabels, name).toContain(name)
  expect(africaLabels).toContain('Abuja')
  expectNoLabelOverlap(africaZoom.svg)
})

test('admin-1 labels appear inside non-highlighted countries too', async () => {
  const regions = [
    ...(await regionsFor('NG', 'Nigeria', '566')),
    ...(await regionsFor('GH', 'Ghana', '288')),
    ...(await regionsFor('CM', 'Cameroon', '120')),
    ...(await regionsFor('NE', 'Niger', '562')),
  ]
  const out = renderDiagram(
    { type: 'country_map', country: 'Africa', title: 'West Africa', highlight: ['Nigeria'] },
    palette,
    { countryOutlines: outlines, mapRegions: regions, places: [...placesFor('NG'), ...placesFor('GH')], mapView: { scale: 5, cx: 3, cy: 8 } },
  )
  const labels = labelTexts(out.svg)
  // Ghanaian and Cameroonian provinces label themselves even though only
  // Nigeria is highlighted (the old renderer labelled highlighted only).
  expect(labels.some((t) => ['Ashanti', 'Brong Ahafo', 'Northern', 'Volta'].includes(t))).toBe(true)
  expect(labels.some((t) => ['Adamaoua', 'Centre', 'Est', 'Nord-Ouest', 'Sud'].includes(t))).toBe(true)
  expectNoLabelOverlap(out.svg)
})

test('long map titles wrap instead of truncating', () => {
  const out = renderDiagram(
    {
      type: 'country_map', country: 'Africa',
      title: 'Africa — Mali, Mauritania, Senegal, Guinea highlighted',
      highlight: ['Mali', 'Mauritania', 'Senegal', 'Guinea'],
    },
    palette, { countryOutlines: outlines, places: capitals },
  )
  const labels = labelTexts(out.svg)
  expect(labels.join(' ')).toContain('Mali, Mauritania, Senegal,')
  expect(labels.join(' ')).toContain('Guinea highlighted')
  expectNoLabelOverlap(out.svg)
})

test('trans-Saharan / Mali Empire question gets one deterministic preset', () => {
  const q = 'Draw a map showing the trans-Saharan trade routes and the extent of the Mali Empire.'
  const spec = mapFromQuestion(q)
  expect(spec).toMatchObject({ type: 'country_map', country: 'West Africa' })
  expect(spec.overlay.routes.length).toBeGreaterThanOrEqual(3)
  expect(spec.overlay.regions[0].label).toMatch(/Mali Empire \(approx/)
  expect(spec.locations.map((l) => l.name)).toEqual(expect.arrayContaining(['Timbuktu', 'Gao', 'Taghaza', 'Sijilmasa']))

  const out = renderDiagram(spec, palette, { countryOutlines: outlines, places: capitals })
  const labels = labelTexts(out.svg)
  for (const name of ['Timbuktu', 'Gao', 'Taghaza', 'Sijilmasa', 'Walata', 'Djenné']) {
    expect(labels, name).toContain(name)
  }
  expect(labels.some((t) => t.includes('Mali Empire (approx.)'))).toBe(true)
  expect(out.caption).toMatch(/schematic/i)
  expectNoLabelOverlap(out.svg)

  // A model map for the same question is replaced by the preset whole, so
  // every account draws the same map; a degenerate model overlay with a
  // Mali Empire label is canonicalised in the renderer too.
  const model = '```diagram\n{"type":"country_map","country":"Africa","title":"Africa — Mali highlighted","highlight":["Mali"],"overlay":{"routes":[{"label":"Trans-Saharan Trade Route","points":[[0,30],[-3,17]]}],"regions":[{"label":"Mali Empire (approx.)","polygon":[[-10,12],[0,12],[0,20],[-10,20]]}]}}\n```'
  const finalised = finalizeDrawings(model, { question: q, tool: 'chat' })
  expect(finalised.text).toContain('West Africa')
  expect(finalised.text).toContain('Sijilmasa')
  const canonical = historicalOverlay(JSON.parse(model.split('\n')[1]))
  expect(canonical.routes.length).toBeGreaterThanOrEqual(3)
})
