import { test } from 'vitest'
import assert from 'node:assert/strict'
import outlines from '../src/countryOutlines.js'
import { renderDiagram, DIAGRAM_TYPES, getCountryMapViewport } from '../src/diagrams.js'
import { loadRegionCollection } from 'react-svg-worldmap-regions'
import { wantsDrawing, finalizeDrawings } from '../src/drawingExtract.js'
import { runProviderFallback, coolGemini, isGeminiCooling, orderTextAttempts, hasPendingFallback, shouldReserveFallbackTime, compatFirstWaitMs, FALLBACK_RESERVE_MS } from '../api/_providerRouting.js'

// The generation module creates a Supabase client during import; tests never make
// requests, but provide harmless local config so its pure prompt helpers load.
process.env.VITE_SUPABASE_URL ||= 'https://example.supabase.co'
process.env.VITE_SUPABASE_ANON_KEY ||= 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJyb2xlIjoiYW5vbiJ9.test'
const { diagramRulesFor, needsDiagramRules, removeUnknownCountryMapBlocks, isKnownCountry, toolInstruction } = await import('../api/generate.js')

const palette = { text: '#111827', sub: '#4b5563', accent: '#16a34a', bg: '#fff', grid: '#d1d5db' }
const examples = {
  miller_plane: { h: 1, k: 1, l: 1 },
  fbd: { object: 'block', forces: [{ label: 'W', angle: 270, mag: 10 }] },
  beam: { length: 6, supports: [{ kind: 'pin', at: 0 }, { kind: 'roller', at: 6 }], loads: [{ kind: 'point', at: 3, label: '10 kN' }] },
  circuit: { source: { kind: 'battery', label: '12 V' }, parts: [{ kind: 'resistor', label: 'R1' }, { parallel: [{ kind: 'resistor', label: 'R2' }, { kind: 'resistor', label: 'R3' }] }] },
  lens: { f: 10, u: 25, unit: 'cm' },
  wave: { kind: 'transverse' },
  projectile: { v0: 20, angle: 45, g: 9.8 },
  mirror: { kind: 'concave', f: 10, u: 25, h: 3 },
  sketch: { items: [{ k: 'poly', pts: [[100, 40], [220, 40], [180, 180], [100, 40]], fill: 'accent' }] },
  flow: { nodes: [{ text: 'Start', kind: 'start' }, { text: 'Finish', kind: 'end' }] },
  network: { nodes: [{ label: 'CPU', x: 30, y: 50 }, { label: 'RAM', kind: 'storage', x: 70, y: 50 }], edges: [{ from: 1, to: 2, label: 'data' }] },
  country_map: { country: 'Singapore', locations: [] },
  sfd: { length: 6, supports: [{ kind: 'pin', at: 0 }, { kind: 'roller', at: 6 }], loads: [{ kind: 'point', at: 3, value: 10 }] },
  stress_strain: { kind: 'ductile' },
  mohr: { sx: 80, sy: 20, txy: 30 },
  pv: { cycle: 'otto' },
  sn: { material: 'steel' },
  structure: { points: { A: [0, 0], B: [2, 3], C: [4, 0] }, members: [['A', 'B'], ['B', 'C'], ['A', 'C']], supports: [['A', 'pin'], ['C', 'roller']], loads: [['B', 0, -10]], solve: true },
  pulley: { kind: 'atwood', m1: 2, m2: 3 },
  incline: { angle: 30, mass: 2, mu: 0.2 },
  timeline: { title: 'History', events: [{ date: '1960', label: 'Independence' }, { date: '1963', label: 'Republic' }, { date: '1999', label: 'Democracy' }] },
  cycle: { title: 'Water cycle', steps: ['Evaporation', 'Condensation', 'Precipitation', 'Collection'] },
  hierarchy: { root: { label: 'Kingdom', children: [{ label: 'Phylum', children: [{ label: 'Class' }] }, { label: 'Other' }] } },
  geometry: { points: { A: [0, 0], B: [6, 0], C: [2, 4] }, segments: [['A', 'B', '6 cm'], ['B', 'C'], ['C', 'A']], angles: [{ at: 'A', from: 'B', to: 'C' }] },
  venn: { sets: [{ label: 'Football', only: ['Ada'] }, { label: 'Tennis', only: ['Chidi'] }], overlap: ['Dara'] },
  punnett: { parents: ['Aa', 'aa'] },
  histogram: { xlabel: 'Marks', bins: [{ label: '0-9', value: 3 }, { label: '10-19', value: 7 }, { label: '20-29', value: 5 }] },
  population_pyramid: { unit: '%', groups: [{ label: '0-4', male: 8.1, female: 7.9 }, { label: '5-9', male: 7.4, female: 7.2 }, { label: '10-14', male: 6.5, female: 6.4 }] },
  supply_demand: { demand: [[0, 20], [40, 0]], supply: [[0, 4], [40, 24]], shade: 'both' },
  ppc: { xlabel: 'Cars', ylabel: 'Bicycles', maxX: 100, maxY: 80, point: { at: [40, 40], label: 'A' } },
  plant_cell: { title: 'Plant cell' },
  animal_cell: { title: 'Animal cell' },
  leaf_section: { title: 'Leaf cross-section' },
  titration: { title: 'Titration apparatus' },
  distillation: { title: 'Simple distillation' },
  electrolysis: { title: 'Electrolysis', electrolyte: 'Copper sulfate solution' },
  prism: { angle: 60, incidence: 45, n: 1.5 },
  bohr: { element: 'sodium' },
  molecule: { formula: 'H2O' },
  pendulum: { length: 1.2, angle: 30 },
  lever: { load: 40, loadDistance: 0.5, effort: 20, effortDistance: 1 },
  buoyancy: { objectDensity: 600, fluidDensity: 1000 },
  logic_gate: { gate: 'NAND', inputs: ['A', 'B'], output: 'Q' },
  cross_section: { title: 'Cross-section', distanceUnit: 'km', elevationUnit: 'm', points: [{ d: 0, e: 120 }, { d: 5, e: 340 }, { d: 10, e: 210 }], layers: [{ label: 'Topsoil' }, { label: 'Bedrock' }] },
}

test('renders every registered diagram type, including pulley and 50m small-country maps', () => {
  assert.deepEqual(new Set(Object.keys(examples)), new Set(DIAGRAM_TYPES))
  for (const type of DIAGRAM_TYPES) {
    const mapData = type === 'country_map' ? { countryOutlines: outlines } : undefined
    const out = renderDiagram({ type, ...examples[type] }, palette, mapData)
    assert.match(out.svg, /^<svg /, `${type} should render an SVG`)
  }
  for (const country of ['Singapore', 'Mauritius', 'Malta', 'Bahrain', 'Maldives', 'Cape Verde']) {
    assert.ok(outlines.some((c) => c.name === country), `${country} outline should exist`)
    assert.ok(renderDiagram({ type: 'country_map', country, locations: [] }, palette, { countryOutlines: outlines }).svg.includes('Natural Earth'))
  }
  const africa = renderDiagram({ type: 'country_map', country: 'Africa', highlight: ['Nigeria', 'Gabon'] }, palette, { countryOutlines: outlines }).svg
  assert.match(africa, /Africa/)
  assert.match(africa, /Nigeria/)
  assert.match(africa, /Gabon/)
})

test('map Explore zoom keeps lon/lat geometry and adds lazy Natural Earth admin-1 boundaries', async () => {
  const spec = { type: 'country_map', country: 'Nigeria' }
  const full = getCountryMapViewport(spec, outlines)
  const zoom = getCountryMapViewport(spec, outlines, { scale: 8, cx: full.cx, cy: full.cy })
  assert.ok((zoom.east - zoom.west) < (full.east - full.west) / 7.9)
  const regions = await loadRegionCollection('NG', { tier: 'all', level: 1 })
  assert.ok(regions?.regions?.length >= 30, 'Nigeria state boundaries should be available')
  const svg = renderDiagram(spec, palette, {
    countryOutlines: outlines,
    mapView: { scale: 9, cx: full.cx, cy: full.cy },
    mapRegions: regions.regions.map((r) => ({ ...r, countryCode: 'NG', countryName: 'Nigeria', countryNumeric: '566' })),
  }).svg
  // At 9x zoom on central Nigeria the visible states label themselves
  // (Abia, far to the south, is outside this viewport now).
  assert.match(svg, /Nasarawa|Plateau|Federal Capital Territory/)
  assert.match(svg, /clipPath/)
})

test('series, parallel, plane, and support wording alone does not request diagrams', () => {
  for (const question of ['Find the sum of the series', 'Explain parallel lines', 'Find the equation of the plane', 'What does support mean?']) {
    assert.equal(needsDiagramRules({ question, history: [], tool: 'chat', mode: 'calculative', hasAttachments: false, alwaysDraw: true }), false, question)
  }
})

test('circuit request keeps its circuit recipe without sending unrelated diagram recipes', () => {
  const question = 'Draw a circuit with two resistors in parallel.'
  assert.equal(needsDiagramRules({ question, history: [], tool: 'chat', mode: 'calculative', hasAttachments: false, alwaysDraw: false }), true)
  const prompt = diagramRulesFor(question)
  assert.match(prompt, /4\. Circuit:/)
  assert.doesNotMatch(prompt, /13\. Shear force/)
  assert.match(renderDiagram({ type: 'circuit', ...examples.circuit }, palette).svg, /<svg /)
})

test('Code mode prompt distinguishes manual reasoning from execution and avoids invented line numbers', () => {
  const prompt = toolInstruction('code', 'today')
  assert.match(prompt, /manual trace, not execution/i)
  assert.match(prompt, /never claim the code was compiled, run, or tested/i)
  assert.match(prompt, /instead of inventing a line number/i)
  assert.match(prompt, /limited ES5 interpreter/i)
})

test('a plain-language show-map request counts as an explicit drawing request without Always Draw', () => {
  const question = 'Show a map of Singapore and mark the airport.'
  assert.equal(wantsDrawing(question, '', 'chat'), true)
  const final = finalizeDrawings('I cannot display images, but Changi is on the east side.', { question, tool: 'chat' })
  assert.equal(final.wanted, true)
  assert.equal(final.drawn, 0)
})

test('a title-first graph spec written as plain text becomes a drawn graph, never raw JSON', () => {
  // Regression: specs like {"title": ..., "series": ...} with no "type" key used
  // to slip past detection and reach the student as literal code text.
  const spec = { title: 'Exact vs Numerical (h=0.5)', xlabel: 't', ylabel: 'y', series: [{ name: 'Exact', points: [[0, 0.5], [1, 2.6], [2, 5.3]] }] }
  for (const text of [
    `Here is the graph:\n\ngraph ${JSON.stringify(spec)}\n\nDone.`,
    `Here it is.\n\n\`\`\`graph ${JSON.stringify(spec)}\`\`\`\n\nDone.`,
  ]) {
    const final = finalizeDrawings(text, { question: 'plot the solution', tool: 'chat' })
    assert.equal(final.drawn, 1)
    assert.match(final.text, /```graph/)
    assert.doesNotMatch(final.text, /^graph \{/m)
    assert.match(final.text, /"type":"graph"|```graph\n\{"title"/)
  }
})

test('unknown country map blocks are removed while surrounding answer text survives', () => {
  const text = 'The answer is 42.\n\n```diagram\n{"type":"country_map","country":"Africa","highlight":["Nigeria","Gabon"]}\n```\n\n```diagram\n{"type":"country_map","country":"Atlantis"}\n```\n\nThat is the result.'
  const cleaned = removeUnknownCountryMapBlocks(text)
  assert.match(cleaned, /The answer is 42/)
  assert.match(cleaned, /That is the result/)
  assert.match(cleaned, /"country":"Africa"/)
  assert.doesNotMatch(cleaned, /Atlantis/)
  assert.equal(isKnownCountry('Africa'), true)
  assert.equal(isKnownCountry('Cabo Verde'), true)
  assert.equal(isKnownCountry('Atlantis'), false)
})

test('simulated Gemini 503 cools the provider and Groq supplies the text answer', async () => {
  let calls = []
  const result = await runProviderFallback([
    { label: 'gemini:flash', run: async () => { calls.push('gemini'); return { ok: false, status: 503, detail: 'busy' } } },
    { label: 'groq:fast', run: async () => { calls.push('groq'); return { ok: true, text: 'Groq answer' } } },
  ], { onGeminiCooldown: coolGemini })
  assert.equal(result.ok, true)
  assert.equal(result.text, 'Groq answer')
  assert.deepEqual(calls, ['gemini', 'groq'])
  assert.equal(isGeminiCooling(), true)
  const route = orderTextAttempts([{ label: 'gemini:flash' }, { label: 'groq:fast' }], true)
  assert.deepEqual(route.map((x) => x.label), ['groq:fast', 'gemini:flash'])
})

test('late in a request, remaining Gemini attempts give way so backups still get tried', () => {
  const attempts = [
    { label: 'gemini:gemini-helium' },
    { label: 'gemini:gemini-3.8-flash' },
    { label: 'groq:openai/gpt-oss-120b' },
    { label: 'mistral:mistral-small-latest' },
    { label: 'gemini:gemini-helium:last-resort', lastResort: true },
  ]
  // A backup is still waiting after the second Gemini attempt...
  assert.equal(hasPendingFallback(attempts, 2), true)
  // ...but after the last backup, only the Gemini last-resort remains.
  assert.equal(hasPendingFallback(attempts, 4), false)
  assert.equal(shouldReserveFallbackTime({ remainingMs: FALLBACK_RESERVE_MS, hasFallback: true }), true)
  assert.equal(shouldReserveFallbackTime({ remainingMs: FALLBACK_RESERVE_MS + 1, hasFallback: true }), false)
  assert.equal(shouldReserveFallbackTime({ remainingMs: 1000, hasFallback: false }), false)
  assert.equal(shouldReserveFallbackTime({ remainingMs: Number.NaN, hasFallback: true }), false)
})

test('backup first-word wait is sized by time left, not by an already-passed slot', () => {
  assert.equal(compatFirstWaitMs(60000), 8000)
  assert.equal(compatFirstWaitMs(12000), 8000)
  assert.equal(compatFirstWaitMs(6000), 4500)
  assert.equal(compatFirstWaitMs(2000), 2500)
})
