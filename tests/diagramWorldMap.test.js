import { test, expect } from 'vitest'
import { renderDiagram, mapCountryCentroid } from '../src/diagrams.js'
import outlines from '../src/countryOutlines.js'

const palette = { text: '#111827', sub: '#4b5563', accent: '#16a34a', bg: '#ffffff', grid: '#d1d5db' }

// Longest horizontal run in any path segment: an antimeridian streak
// (the old Fiji-in-Africa line) spans most of the 336px plot width.
function longestSegmentX(svg) {
  let longest = 0
  for (const match of svg.matchAll(/d="([^"]+)"/g)) {
    let prev = null
    for (const m of match[1].matchAll(/([ML]) (-?[\d.]+) (-?[\d.]+)/g)) {
      const pt = [Number(m[2]), Number(m[3])]
      if (m[1] === 'L' && prev) longest = Math.max(longest, Math.abs(pt[0] - prev[0]))
      prev = pt
    }
  }
  return longest
}

test('antimeridian countries get sane centroids (Fiji is not in Africa)', () => {
  const fiji = outlines.find((c) => c.name === 'Fiji')
  const [lon, lat] = mapCountryCentroid(fiji)
  expect(lon).toBeGreaterThan(170)
  expect(lat).toBeLessThan(-10)
  const russia = outlines.find((c) => /Russian/.test(c.name))
  const [rlon, rlat] = mapCountryCentroid(russia)
  expect(rlon).toBeGreaterThan(30)
  expect(rlon).toBeLessThan(180)
  expect(rlat).toBeGreaterThan(40)
})

test('region and world maps have no antimeridian streaks', () => {
  const africa = renderDiagram({ type: 'country_map', country: 'Africa', highlight: ['Nigeria'] }, palette, { countryOutlines: outlines })
  expect(longestSegmentX(africa.svg)).toBeLessThan(200)
  const world = renderDiagram({ type: 'country_map', country: 'World', highlight: ['Fiji', 'Nigeria'] }, palette, { countryOutlines: outlines })
  expect(longestSegmentX(world.svg)).toBeLessThan(200)
  expect(world.svg).toContain('fill-rule="evenodd"')
})

test('high-fidelity rings replace coarse outlines when loaded', () => {
  // A detailed synthetic Nigeria boundary: many more vertices than the
  // coarse bundled ring, with a distinctive coastal notch.
  const detailed = [Array.from({ length: 121 }, (_, i) => {
    const t = i / 120
    const lon = 3 + t * 12
    const lat = 5 + Math.sin(t * Math.PI * 6) * 0.4 + (i === 60 ? -0.9 : 0)
    return [lon, lat]
  }).concat([[15, 13], [3, 13], [3, 5]])]
  const coarse = renderDiagram({ type: 'country_map', country: 'Nigeria' }, palette, { countryOutlines: outlines })
  const hi = renderDiagram(
    { type: 'country_map', country: 'Nigeria' },
    palette,
    { countryOutlines: outlines, hiOutlines: new Map([['nigeria', detailed]]) },
  )
  const vertices = (svg) => (svg.match(/[ML] -?[\d.]+ -?[\d.]+/g) || []).length
  // Neighbouring countries are drawn around Nigeria too, so compare the
  // gain from the detailed ring rather than a whole-map ratio.
  expect(vertices(hi.svg)).toBeGreaterThan(vertices(coarse.svg) + 40)
  expect(hi.svg).not.toMatch(/NaN|Infinity/)
  // Plain-object hiOutlines keyed by name also works (export path).
  const hiObject = renderDiagram(
    { type: 'country_map', country: 'Nigeria' },
    palette,
    { countryOutlines: outlines, hiOutlines: { Nigeria: detailed } },
  )
  expect(vertices(hiObject.svg)).toBe(vertices(hi.svg))
})

test('zoomed map keeps boundary detail instead of straight segments', () => {
  const detailed = [Array.from({ length: 201 }, (_, i) => {
    const t = i / 200
    return [3 + t * 2, 6 + Math.sin(t * Math.PI * 10) * 0.15]
  }).concat([[5, 8], [3, 8], [3, 6]])]
  const zoomed = renderDiagram(
    { type: 'country_map', country: 'Nigeria' },
    palette,
    { countryOutlines: outlines, hiOutlines: new Map([['nigeria', detailed]]), mapView: { scale: 8, cx: 4, cy: 6.5 } },
  )
  const vertices = (zoomed.svg.match(/[ML] -?[\d.]+ -?[\d.]+/g) || []).length
  expect(vertices).toBeGreaterThan(40)
  expect(zoomed.svg).not.toMatch(/NaN|Infinity/)
})
