import { test, expect } from 'vitest'
import { renderDiagram, captionFor } from '../src/diagrams.js'
import { selectDiagramRecipes } from '../src/diagramRegistry.js'
import { finalizeDrawings, templateFrom } from '../src/drawingExtract.js'
import { fmtAngle } from '../src/diagramScience.js'

process.env.VITE_SUPABASE_URL ||= 'https://example.supabase.co'
process.env.VITE_SUPABASE_ANON_KEY ||= 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJyb2xlIjoiYW5vbiJ9.test'
const { diagramRulesFor } = await import('../api/generate.js')

const palette = { text: '#111827', sub: '#4b5563', accent: '#16a34a', bg: '#fff', grid: '#d1d5db' }
const recipeNumbers = (prompt) => [...prompt.matchAll(/^(\d+)\. /gm)].map((m) => Number(m[1]))
const EXACT = 'Draw the apparatus setup for titrating hydrochloric acid against sodium hydroxide using methyl orange indicator, and label each part.'

test('exact live-test titration question routes to recipe 35 only (no sketch/SVG)', () => {
  expect(selectDiagramRecipes(EXACT).recipeIds).toEqual([35])
  expect(recipeNumbers(diagramRulesFor(EXACT))).toEqual([35])
})

test('titration fallback parses burette/flask/indicator from the question', () => {
  expect(templateFrom(EXACT)).toMatchObject({
    type: 'titration',
    buretteLabel: 'Hydrochloric acid',
    flaskLabel: 'Sodium hydroxide',
    indicator: 'methyl orange',
  })
  // Explicit placement beats the acid-in-burette convention.
  expect(templateFrom('Draw the setup with sodium hydroxide in the burette titrating hydrochloric acid in the conical flask'))
    .toMatchObject({ buretteLabel: 'Sodium hydroxide', flaskLabel: 'Hydrochloric acid' })
  // Nothing named, nothing invented.
  const bare = templateFrom('Draw the apparatus for titrating an acid against an alkali')
  expect(bare.type).toBe('titration')
  expect(bare.buretteLabel).toBeUndefined()
  expect(bare.indicator).toBeUndefined()
})

test('a free-form sketch or SVG for the exact question is replaced by the template', () => {
  const sketch = 'Here:\n\n```diagram\n{"type":"sketch","title":"Titration","items":[{"k":"rect","x":100,"y":100,"w":80,"h":120},{"k":"text","at":[140,90],"text":"Burette - sodium hydroxide"},{"k":"text","at":[140,240],"text":"Flask - hydrochloric acid"}]}\n```'
  const fin = finalizeDrawings(sketch, { question: EXACT, tool: 'chat' })
  expect(fin.text).toContain('"type":"titration"')
  expect(fin.text).toContain('"buretteLabel":"Hydrochloric acid"')
  expect(fin.text).toContain('"flaskLabel":"Sodium hydroxide"')
  expect(fin.text).toContain('"indicator":"methyl orange"')
  expect(fin.text).not.toContain('sketch')
  expect(fin.events).toContainEqual({ type: 'titration', source: 'fallback' })

  const svg = 'Here:\n\n```svg\n<svg viewBox="0 0 380 300"><text x="10" y="20">Burette</text></svg>\n```'
  const finSvg = finalizeDrawings(svg, { question: EXACT, tool: 'chat' })
  expect(finSvg.text).toContain('"type":"titration"')
  expect(finSvg.text).not.toContain('<svg')

  const none = finalizeDrawings('The endpoint is when the colour just changes.', { question: EXACT, tool: 'chat' })
  expect(none.text).toContain('"type":"titration"')

  // Right template but swapped contents: question-parsed fields win.
  const swapped = '```diagram\n{"type":"titration","buretteLabel":"Sodium hydroxide","flaskLabel":"Hydrochloric acid"}\n```'
  const fixed = finalizeDrawings(swapped, { question: EXACT, tool: 'chat' })
  expect(fixed.text).toContain('"buretteLabel":"Hydrochloric acid"')
  expect(fixed.text).toContain('"indicator":"methyl orange"')

  const out = renderDiagram(templateFrom(EXACT), palette)
  expect(out.svg).toContain('Hydrochloric')
  expect(out.svg).toContain('Sodium hydroxide')
  expect(out.svg).toContain('methyl orange')
  expect(out.caption).toMatch(/Schematic/)
})

test('distilling/electrolysing apparatus wording forces its template too', () => {
  const distillQ = 'Draw the apparatus setup for distilling salt solution to obtain pure water, and label each part.'
  expect(selectDiagramRecipes(distillQ).recipeIds).toEqual([36])
  expect(templateFrom(distillQ)).toMatchObject({ type: 'distillation', mixtureLabel: 'Salt solution', distillateLabel: 'Pure water' })
  const finD = finalizeDrawings('```diagram\n{"type":"sketch","items":[{"k":"rect","x":10,"y":10,"w":50,"h":50}]}\n```', { question: distillQ, tool: 'chat' })
  expect(finD.text).toContain('"type":"distillation"')

  const electroQ = 'Draw the apparatus setup for electrolysing copper sulfate solution, and label each part.'
  expect(selectDiagramRecipes(electroQ).recipeIds).toEqual([37])
  expect(templateFrom(electroQ)).toMatchObject({ type: 'electrolysis', electrolyte: 'Copper sulfate solution' })
  const finE = finalizeDrawings('```svg\n<svg viewBox="0 0 380 300"></svg>\n```', { question: electroQ, tool: 'chat' })
  expect(finE.text).toContain('"type":"electrolysis"')

  // Fractional distillation still not forced into the simple template.
  expect(templateFrom('Draw the apparatus for fractional distillation of crude oil')).toBeNull()
  expect(selectDiagramRecipes('Draw the apparatus for fractional distillation of crude oil').recipeIds).not.toContain(36)
})

test('prism r/e/deviation rounding is identical in footer and caption', () => {
  expect(fmtAngle(37.3813)).toBe('37.4')
  expect(fmtAngle(52.3813)).toBe('52.4')
  expect(fmtAngle(45)).toBe('45')
  const spec = { type: 'prism', angle: 60, incidence: 45, n: 1.5 }
  const out = renderDiagram(spec, palette)
  expect(out.svg).toContain('i = 45°, r = 28.1°, e = 52.4°')
  expect(out.svg).toContain('Deviation δ = i + e - A = 37.4°')
  expect(out.caption).toContain('r = 28.1°')
  expect(out.caption).toContain('e = 52.4°')
  expect(out.caption).toContain('deviating by 37.4°')
  // A model caption with rounded-intermediate numbers cannot contradict it.
  const withCaption = captionFor({ ...spec, caption: 'The ray deviates by 37.2°.' })
  expect(withCaption).toContain('37.4°')
  expect(withCaption).not.toContain('37.2')
  // Recipe tells the model to keep intermediates unrounded.
  expect(diagramRulesFor('Draw a ray through a prism, angle of incidence 45 degrees')).toContain('unrounded')
})

test('Bohr centre is the nucleus symbol, never the electron count', () => {
  const ca = renderDiagram({ type: 'bohr', element: 'calcium' }, palette)
  expect(ca.svg).toContain('>Ca<')
  expect(ca.svg).toContain('20p+')
  expect(ca.svg).not.toContain('20e-')

  const bare = renderDiagram({ type: 'bohr', electrons: 20 }, palette)
  expect(bare.svg).toContain('>Nucleus<')
  expect(bare.svg).not.toContain('20e-')
  expect(bare.svg).toContain('20 electrons') // count kept in the footer

  // Model spec with only an electron count, element named in the question:
  // the deterministic element is merged in, so the centre shows Ca.
  const fin = finalizeDrawings('```diagram\n{"type":"bohr","electrons":20}\n```',
    { question: 'Draw the Bohr model of calcium', tool: 'chat' })
  expect(fin.text).toContain('"element":"calcium"')
})

test('supply shift direction wording: decrease is left/upward, never downward', () => {
  const rules = diagramRulesFor('Draw supply and demand when the cost of production increases')
  expect(rules).toContain('supply DECREASE shifts the supply curve left/upward (never "downward")')
  expect(rules).toContain('supply INCREASE shifts it right/downward')
  expect(captionFor({ type: 'supply_demand', shift: 'supply-left' })).toContain('shifts left (upward)')
  expect(captionFor({ type: 'supply_demand', shift: 'supply-right' })).toContain('shifts right (downward)')
  const wrong = captionFor({ type: 'supply_demand', shift: 'supply-left', caption: 'Supply shifts left (downward).' })
  expect(wrong).toContain('left (upward)')
  expect(wrong).not.toContain('left (downward)')
})
