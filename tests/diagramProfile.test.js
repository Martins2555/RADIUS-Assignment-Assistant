import { test, expect } from 'vitest'
import { selectDiagramRecipes } from '../src/diagramRegistry.js'
import { renderDiagram, captionFor } from '../src/diagrams.js'
import { profileFromQuestion, profilePoints, exaggerationFor } from '../src/diagramProfile.js'
import { historicalOverlay, hasHistoricalOverlay } from '../src/diagramMaps.js'
import { finalizeDrawings, normalizeSpec } from '../src/drawingExtract.js'
import outlines from '../src/countryOutlines.js'

const palette = { text: '#111827', sub: '#4b5563', accent: '#16a34a', bg: '#ffffff', grid: '#d1d5db' }

test('cross-section routing: verb forms get recipe 45, sketch withheld, leaf untouched', () => {
  for (const q of [
    'Draw a cross-section profile of the valley',
    'Profiling the land from A to B',
    'Cross-sectioning the hillside',
    'Draw an elevation profile along the transect',
    'Draw a soil profile',
    'Sketch the long profile of the river',
  ]) {
    const { recipeIds } = selectDiagramRecipes(q)
    expect(recipeIds, q).toContain(45)
    expect(recipeIds, q).not.toContain(9)
    expect(recipeIds, q).not.toContain(19)
  }
  // A leaf cross-section is the Phase 2 template, never the profile.
  expect(selectDiagramRecipes('Draw a cross-section of a leaf').recipeIds).toEqual([34])
  expect(profileFromQuestion('Draw a cross-section of a leaf showing topsoil')).toBeNull()
})

test('deterministic fallback parses only the student\u2019s own points/layers', () => {
  expect(profileFromQuestion('Draw a cross-section using (0, 120), (5, 340), (10, 260) in km and metres'))
    .toMatchObject({ type: 'cross_section', distanceUnit: 'km', elevationUnit: 'm' })
  expect(profileFromQuestion('Profiling: distances 0, 5, 10 km and elevations 120, 340, 260 m')?.points)
    .toEqual([{ d: 0, e: 120 }, { d: 5, e: 340 }, { d: 10, e: 260 }])
  expect(profileFromQuestion('Cross-section points 0 km: 120 m, 5 km: 340 m, 10 km: 260 m')?.points).toHaveLength(3)
  expect(profileFromQuestion('Draw a soil profile showing topsoil, subsoil and bedrock')?.layers.map((l) => l.label))
    .toEqual(['Topsoil', 'Subsoil', 'Bedrock'])
  // No numbers/layers in the words: nothing is invented.
  expect(profileFromQuestion('Draw a cross-section of a valley')).toBeNull()
  expect(profileFromQuestion('Draw a cross-section using (0, 120), (5, 340)')).toBeNull()
})

test('profile render: exact points, labelled layers/features, exaggeration caption', () => {
  const spec = {
    type: 'cross_section', title: 'Cross-section from A to B', distanceUnit: 'km', elevationUnit: 'm',
    points: [{ d: 0, e: 120, label: 'A' }, { d: 4, e: 340 }, { d: 8, e: 210 }, { d: 12, e: 520, label: 'Summit' }, { d: 20, e: 60, label: 'B' }],
    layers: [{ label: 'Topsoil', thickness: 1 }, { label: 'Sandstone', thickness: 3 }, { label: 'Granite basement', thickness: 4 }],
    features: [{ at: 8, label: 'River', kind: 'river' }],
  }
  const out = renderDiagram(spec, palette)
  expect(out.svg).toContain('Distance (km)')
  expect(out.svg).toContain('Elevation (m)')
  expect(out.svg).toContain('Topsoil')
  expect(out.svg).toContain('River')
  expect(out.svg).not.toMatch(/NaN|Infinity/)
  expect(exaggerationFor(spec)).toBeGreaterThan(10)
  expect(captionFor(spec)).toMatch(/vertical scale is exaggerated about/i)
  expect(captionFor({ ...spec, caption: 'The land rises to a summit.' })).toMatch(/exaggerated/i)
  // Layers-only soil profile renders with no invented elevations.
  const soil = renderDiagram({ type: 'cross_section', title: 'Soil profile', layers: [{ label: 'Topsoil' }, { label: 'Bedrock' }] }, palette)
  expect(soil.svg).toContain('Bedrock')
  expect(captionFor({ type: 'cross_section', layers: [{ label: 'Topsoil' }] })).toMatch(/not to scale/i)
  // Alias + shape inference.
  expect(normalizeSpec({ type: 'elevation profile' }).type).toBe('cross_section')
  expect(profilePoints({ points: [[0, 10], [5, 20, 'Peak']] })).toEqual([{ d: 0, e: 10, label: '' }, { d: 5, e: 20, label: 'Peak' }])
  expect(() => renderDiagram({ type: 'cross_section', points: [{ d: 0, e: 1 }] }, palette)).toThrow()
})

test('finalizeDrawings replaces a sketch of a profile with the preset, trail unchanged', () => {
  const out = finalizeDrawings('Here:\n\n```diagram\n{"type":"sketch","title":"Valley","items":[{"k":"poly","pts":[[10,10],[100,10],[100,100]],"fill":"accent"}]}\n```', {
    question: 'Draw a cross-section using (0, 120), (5, 340), (10, 260) km and metres', tool: 'chat',
  })
  expect(out.text).toContain('"type":"cross_section"')
  expect(out.events).toEqual([{ type: 'cross_section', source: 'fallback' }])
})

const overlaySpec = {
  type: 'country_map', country: 'Africa', title: 'Trans-Saharan trade (schematic)',
  highlight: ['Nigeria', 'Mali'],
  overlay: {
    routes: [{ label: 'Trade route', points: [[3.4, 6.5], [0, 16], [-5, 22], [-8, 31]] }],
    regions: [{ label: 'Songhai Empire (approx.)', polygon: [[-8, 12], [6, 12], [8, 20], [-4, 24], [-10, 18]] }],
    arrows: [{ label: 'Migration', from: [12, 8], to: [4, 4] }],
  },
}

test('historical overlay parses, renders routes/regions/arrows, caption says schematic', () => {
  const overlay = historicalOverlay(overlaySpec)
  expect(overlay.routes).toHaveLength(1)
  expect(overlay.regions).toHaveLength(1)
  expect(overlay.arrows).toHaveLength(1)
  expect(hasHistoricalOverlay(overlaySpec)).toBe(true)
  expect(hasHistoricalOverlay({ type: 'country_map', country: 'Nigeria' })).toBe(false)
  // Bad coordinates are dropped, never guessed.
  expect(historicalOverlay({ overlay: { routes: [{ label: 'X', points: [[999, 0], [0, 0]] }] } }).routes).toHaveLength(0)

  const out = renderDiagram(overlaySpec, palette, { countryOutlines: outlines })
  expect(out.svg).toContain('Trade route')
  expect(out.svg).toContain('Songhai Empire (approx.)')
  expect(out.svg).toContain('Migration')
  expect(out.svg).toContain('historical overlay schematic')
  expect(out.svg).not.toMatch(/NaN|Infinity/)
  expect(captionFor(overlaySpec)).toMatch(/schematic historical map/i)
  expect(captionFor({ ...overlaySpec, caption: 'Trade crossed the desert.' })).toMatch(/overlay is schematic/i)
})

test('historical map routing gets recipe 12 with sketch withheld', () => {
  for (const q of [
    'Show a historical map of the trans-Saharan trade routes across Africa',
    'Map showing the migration route into Nigeria',
    'Draw a map tracing the trade route to Timbuktu',
  ]) {
    const { recipeIds } = selectDiagramRecipes(q)
    expect(recipeIds, q).toContain(12)
    expect(recipeIds, q).not.toContain(9)
    expect(recipeIds, q).not.toContain(19)
  }
})

test('river valley named features: deterministic schematic, no invented elevations', () => {
  const q = 'Draw a cross-section of a river valley showing the floodplain, levees and terraces, and label each feature.'
  const spec = profileFromQuestion(q)
  expect(spec).toMatchObject({ type: 'cross_section', template: 'river_valley' })
  expect(spec.points).toBeUndefined()
  const out = renderDiagram(spec, palette)
  for (const label of ['Floodplain', 'Levee', 'Terrace', 'River channel']) {
    expect(out.svg, label).toContain(label)
  }
  expect(out.svg).toContain('not to scale')
  // No numeric axis ticks are invented for a schematic valley.
  expect(out.svg).not.toMatch(/>(\d+(?:\.\d+)?)</)
  expect(out.caption).toMatch(/schematic cross-section of a river valley/i)
  expect(out.caption).toMatch(/no heights are invented/i)

  // The two live-test failures are replaced whole: a valley missing the
  // floodplain label, and a straight slope with invented elevations.
  for (const model of [
    '{"type":"cross_section","title":"River valley","points":[{"d":0,"e":100},{"d":5,"e":20},{"d":10,"e":90}],"features":[{"at":5,"label":"River","kind":"river"}]}',
    '{"type":"cross_section","title":"River valley cross-section","distanceUnit":"km","elevationUnit":"m","points":[{"d":0,"e":300},{"d":2,"e":240},{"d":4,"e":180},{"d":6,"e":120},{"d":8,"e":60}],"features":[{"at":4,"label":"Floodplain"},{"at":6,"label":"Levee"}]}',
  ]) {
    const finalised = finalizeDrawings('```diagram\n' + model + '\n```', { question: q, tool: 'chat' })
    expect(finalised.text).toContain('"template":"river_valley"')
    expect(finalised.text).not.toContain('"e":300')
  }

  // Renderer validation alone also swaps a wrong-shaped named valley.
  const swapped = renderDiagram({
    type: 'cross_section', title: 'Valley with floodplain and levees',
    points: [{ d: 0, e: 300 }, { d: 5, e: 150 }, { d: 10, e: 40 }],
    features: [{ at: 5, label: 'Floodplain' }, { at: 8, label: 'Levee' }],
  }, palette)
  expect(swapped.svg).toContain('River channel')
  expect(swapped.svg).not.toContain('>300<')

  // Exact-data cross-sections are unchanged, even for a valley question
  // that supplies the numbers.
  const exact = profileFromQuestion('Draw a cross-section of a river valley with floodplain using (0, 120), (5, 40), (10, 130) in km and metres')
  expect(exact.points).toHaveLength(3)
  expect(exact.template).toBeUndefined()
  const exactOut = renderDiagram({
    type: 'cross_section', title: 'Valley transect', distanceUnit: 'km', elevationUnit: 'm',
    points: [{ d: 0, e: 120 }, { d: 5, e: 40 }, { d: 10, e: 130 }],
    features: [{ at: 5, label: 'Floodplain' }, { at: 6, label: 'Levee' }],
  }, palette)
  expect(exactOut.svg).toContain('Elevation (m)')
  expect(exactOut.svg).toContain('Distance (km)')
})
