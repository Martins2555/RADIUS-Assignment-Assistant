import { test, expect } from 'vitest'
import { loadRegionCollection } from 'react-svg-worldmap-regions'
import { selectDiagramRecipes } from '../src/diagramRegistry.js'
import { renderDiagram, captionFor } from '../src/diagrams.js'
import { choroplethBins, choroplethBinIndex, choroplethValues, mapFromQuestion, needsAdmin1, NIGERIA_STATES, findNigeriaState } from '../src/diagramMaps.js'
import { finalizeDrawings, normalizeSpec } from '../src/drawingExtract.js'
import outlines from '../src/countryOutlines.js'

const palette = { text: '#111827', sub: '#4b5563', accent: '#16a34a', bg: '#ffffff', grid: '#d1d5db' }

// Nigeria admin-1 fixture from the same Natural Earth package the build
// script turns into the lazy public/admin1/NG.json chunk (the generated
// chunk itself is gitignored and does not exist yet when CI runs tests).
async function nigeriaRegions() {
  const collection = await loadRegionCollection('NG', { tier: 'all', level: 1 })
  return collection.regions.map((r) => ({ ...r, countryCode: 'NG', countryName: 'Nigeria', countryNumeric: '566' }))
}

test('Nigeria state list is 36 states + FCT and spellings resolve', () => {
  expect(NIGERIA_STATES).toHaveLength(37)
  expect(findNigeriaState('Lagos State')?.name).toBe('Lagos')
  expect(findNigeriaState('Nassarawa')?.name).toBe('Nasarawa')
  expect(findNigeriaState('FCT')?.name).toBe('Federal Capital Territory')
  expect(findNigeriaState('Atlantis')).toBeNull()
})

test('map routing: exact natural phrasings incl verb forms get recipe 12, sketch withheld', () => {
  const phrasings = [
    'Highlight Lagos State on a map of Nigeria',
    'Highlighting Lagos and Kano states',
    'Shade Kano State on the map',
    'Shading the states of Nigeria by rainfall',
    'Locate Lagos on a map of Nigeria',
    'Locating Abuja on the map',
    'Label the states of Nigeria',
    'Labelling Nigerian states on a map',
    'Draw a map of Nigeria showing its states',
    'Map of Nigeria showing Lagos and Kano',
    'Mapping the states of Nigeria',
    'Draw a choropleth map of Nigeria',
    'Show me a world map highlighting Nigeria',
  ]
  for (const q of phrasings) {
    const { recipeIds } = selectDiagramRecipes(q)
    expect(recipeIds, q).toContain(12)
    expect(recipeIds, q).not.toContain(9)
    expect(recipeIds, q).not.toContain(19)
  }
  // Generic highlight/label wording must not pull the map recipe.
  for (const q of ['Highlight the key points of photosynthesis', 'Label the parts of a flower']) {
    expect(selectDiagramRecipes(q).recipeIds, q).not.toContain(12)
  }
})

test('deterministic fallback from unambiguous Nigeria questions', () => {
  expect(mapFromQuestion('Highlight Lagos State')).toMatchObject({ type: 'country_map', country: 'Nigeria', highlightStates: ['Lagos'] })
  expect(mapFromQuestion('map of Nigeria showing Lagos and Kano')).toMatchObject({ highlightStates: ['Lagos', 'Kano'] })
  expect(mapFromQuestion('Shading Kano and Kaduna states on a map of Nigeria')).toMatchObject({ highlightStates: ['Kano', 'Kaduna'] })
  expect(mapFromQuestion('Draw a map of Nigeria showing its states')).toMatchObject({ states: true, labels: true })
  expect(mapFromQuestion('Label the states of Nigeria')).toMatchObject({ states: true })
  // Choropleth values are never invented from prose; Niger (country) is safe.
  expect(mapFromQuestion('Draw a choropleth of Nigeria by population')).toBeNull()
  expect(mapFromQuestion('Draw a map of Niger')).toBeNull()
  expect(mapFromQuestion('Highlight the key points')).toBeNull()
})

test('finalizeDrawings replaces a sketch of Nigeria states with the preset map', () => {
  const out = finalizeDrawings('Here:\n\n```diagram\n{"type":"sketch","title":"Nigeria","items":[{"k":"poly","pts":[[10,10],[100,10],[100,100]],"fill":"accent"}]}\n```', {
    question: 'Highlight Lagos State on a map of Nigeria', tool: 'chat',
  })
  expect(out.text).toContain('"type":"country_map"')
  expect(out.text).toContain('"highlightStates":["Lagos"]')
  expect(out.text).not.toContain('"type":"sketch"')
})

test('choropleth binning is deterministic, capped, and contains the max', () => {
  const a = choroplethBins([0, 10, 20, 30, 100])
  expect(a.bins.length).toBeLessThanOrEqual(5)
  expect(a.bins[0].from).toBeLessThanOrEqual(0)
  expect(a.bins[a.bins.length - 1].to).toBeGreaterThanOrEqual(100)
  expect(choroplethBinIndex(0, a.bins)).toBe(0)
  expect(choroplethBinIndex(100, a.bins)).toBe(a.bins.length - 1)
  expect(choroplethBins([5, 5, 5]).bins).toEqual([{ from: 5, to: 5, label: '5' }])
  expect(choroplethBins([])).toBeNull()
  expect(choroplethBins(['x', null])).toBeNull()
})

test('choropleth values parse from spec shapes, dropping non-numbers', () => {
  const { values, unit } = choroplethValues({ values: { 'Lagos State': 12, Kano: '4', Nowhere: 'lots' }, unit: 'mm' })
  expect(values.get('lagos')?.value).toBe(12)
  expect(values.get('kano')?.value).toBe(4)
  expect(values.has('nowhere')).toBe(false)
  expect(unit).toBe('mm')
  const arr = choroplethValues({ choropleth: { values: [{ state: 'Kano', value: 7 }], label: 'Rainfall' } })
  expect(arr.values.get('kano')?.value).toBe(7)
  expect(arr.label).toBe('Rainfall')
})

test('needsAdmin1 only when states are actually requested', () => {
  expect(needsAdmin1({ type: 'country_map', country: 'Nigeria' })).toBe(false)
  expect(needsAdmin1({ type: 'country_map', country: 'Nigeria', states: true })).toBe(true)
  expect(needsAdmin1({ type: 'country_map', country: 'Nigeria', highlightStates: ['Lagos'] })).toBe(true)
  expect(needsAdmin1({ type: 'country_map', country: 'Nigeria', values: { Lagos: 1 } })).toBe(true)
  expect(needsAdmin1({ type: 'country_map', country: 'Africa', values: { Nigeria: 1 } })).toBe(false)
  expect(needsAdmin1({ type: 'country_map', country: 'Nigeria', locations: [{ name: 'Ikeja', state: 'Lagos' }] })).toBe(true)
})

test('Nigeria states render: highlight, labels/abbreviations, pin by state, attribution, caption', async () => {
  const regions = await nigeriaRegions()
  expect(regions.length).toBe(37)
  const spec = {
    type: 'country_map', country: 'Nigeria', states: true, labels: true,
    highlightStates: ['Lagos'], locations: [{ name: 'Ikeja', state: 'Lagos' }],
    title: 'Nigeria — Lagos highlighted',
  }
  const out = renderDiagram(spec, palette, { countryOutlines: outlines, mapRegions: regions })
  expect(out.svg).toContain('Lagos')
  expect(out.svg).toContain('Ikeja')
  expect(out.svg).toContain('Natural Earth (public domain)')
  expect(out.caption).toContain('Lagos highlighted')
  // At least some large states get full names and small ones abbreviations.
  expect(out.svg).toMatch(/Borno|Niger|Taraba/)
  expect(out.svg).not.toMatch(/NaN|Infinity/)
})

test('choropleth render: legend bins, no-data note, missing regions neutral', async () => {
  const regions = await nigeriaRegions()
  const spec = {
    type: 'country_map', country: 'Nigeria', states: true,
    values: { Lagos: 100, Kano: 50, Borno: 10 }, valueLabel: 'Rainfall', unit: 'mm',
    title: 'Rainfall by state',
  }
  const out = renderDiagram(spec, palette, { countryOutlines: outlines, mapRegions: regions })
  expect(out.svg).toContain('Rainfall (mm)')
  expect(out.svg).toContain('No data')
  expect(out.caption).toMatch(/darker shading means a higher value/i)
  expect(out.caption).toMatch(/grey regions have no data/i)
  // Legend range labels come from the bins, not invented values.
  const bins = choroplethBins([100, 50, 10]).bins
  for (const b of bins) expect(out.svg).toContain(b.label)
})

test('continent choropleth fills countries and legends without admin-1', () => {
  const spec = { type: 'country_map', country: 'Africa', values: { Nigeria: 10, Gabon: 2 }, valueLabel: 'Score' }
  const out = renderDiagram(spec, palette, { countryOutlines: outlines })
  expect(out.svg).toContain('Score')
  expect(out.svg).toContain('No data')
  expect(out.caption).toMatch(/darker/i)
})

test('choropleth alias normalises and caption explains shading even with model caption', () => {
  expect(normalizeSpec({ type: 'choropleth', country: 'Nigeria' }).type).toBe('country_map')
  const caption = captionFor({ type: 'country_map', country: 'Nigeria', values: { Lagos: 1 }, caption: 'Rainfall map.' })
  expect(caption).toMatch(/Darker shading/)
  expect(caption).toMatch(/no data/)
})
