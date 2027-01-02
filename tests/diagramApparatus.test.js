import { test, expect } from 'vitest'
import { renderDiagram, captionFor } from '../src/diagrams.js'
import { selectDiagramRecipes } from '../src/diagramRegistry.js'
import { finalizeDrawings, templateFrom, checkSpec } from '../src/drawingExtract.js'

process.env.VITE_SUPABASE_URL ||= 'https://example.supabase.co'
process.env.VITE_SUPABASE_ANON_KEY ||= 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJyb2xlIjoiYW5vbiJ9.test'
const { diagramRulesFor } = await import('../api/generate.js')

const palette = { text: '#111827', sub: '#4b5563', accent: '#16a34a', bg: '#fff', grid: '#d1d5db' }
const recipeNumbers = (prompt) => [...prompt.matchAll(/^(\d+)\. /gm)].map((m) => Number(m[1]))
const columnLabels = (svg) => [...svg.matchAll(/<text x="(100|280)" y="([\d.]+)"[^>]*>([^<]*)<\/text>/g)]
  .map((m) => ({ x: Number(m[1]), y: Number(m[2]), text: m[3] }))

for (const [type, must] of [
  ['titration', ['Burette', 'Tap', 'Conical flask', 'indicator', 'Clamp', 'Retort stand', 'White tile']],
  ['distillation', ['Thermometer', 'Distillation flask', 'Heat source', 'Condenser', 'Water in', 'Water out', 'Receiving flask']],
  ['electrolysis', ['Anode (+)', 'Cathode (-)', 'Electrolyte', 'Beaker', 'DC power supply', 'Gas bubbles']],
]) {
  test(`${type} renders its full label bank, leader lines, schematic caption, no overlap`, () => {
    const out = renderDiagram({ type }, palette)
    expect(out.svg).not.toMatch(/NaN|Infinity/)
    const labels = columnLabels(out.svg).map((l) => l.text).join(' ')
    for (const word of must) expect(labels, word).toContain(word)
    expect(out.svg.match(/<polyline/g)?.length).toBeGreaterThanOrEqual(must.length)
    expect(out.caption).toMatch(/Schematic/)
    expect(out.caption).toMatch(/not to scale/)
    for (const x of [100, 280]) {
      const ys = columnLabels(out.svg).filter((l) => l.x === x).map((l) => l.y).sort((a, b) => a - b)
      for (let i = 1; i < ys.length; i++) expect(ys[i] - ys[i - 1]).toBeGreaterThanOrEqual(12)
      for (const y of ys) expect(y).toBeLessThan(out.height)
    }
  })
}

test('apparatus convenience fields become labels; explicit labels win', () => {
  const t = renderDiagram({ type: 'titration', buretteLabel: 'Hydrochloric acid', indicator: 'methyl orange' }, palette)
  const tl = columnLabels(t.svg).map((l) => l.text).join(' ')
  expect(tl).toContain('Hydrochloric acid')
  expect(tl).toContain('methyl orange')

  const e = renderDiagram({
    type: 'electrolysis', electrolyte: 'Copper sulfate solution', anodeGas: 'oxygen', cathodeGas: 'copper',
    labels: { beaker: 'Beaker (250 cm³)' },
  }, palette)
  const el = columnLabels(e.svg).map((l) => l.text).join(' ')
  expect(el).toContain('Copper sulfate')
  expect(el).toContain('oxygen')
  expect(el).toContain('copper')
  expect(el).toContain('250')

  const d = renderDiagram({ type: 'distillation', mixtureLabel: 'Salt solution', distillateLabel: 'Pure water' }, palette)
  const dl = columnLabels(d.svg).map((l) => l.text).join(' ')
  expect(dl).toContain('Salt solution')
  expect(dl).toContain('Pure water')
})

test('model caption gains the schematic disclaimer for apparatus too', () => {
  expect(captionFor({ type: 'electrolysis', caption: 'Copper forms at the cathode.' }))
    .toContain('(Schematic, simplified and not to scale.)')
})

test('routing: apparatus questions get only their template recipe', () => {
  expect(selectDiagramRecipes('Draw the titration apparatus').recipeIds).toEqual([35])
  expect(selectDiagramRecipes('Draw a labelled diagram for simple distillation').recipeIds).toEqual([36])
  expect(selectDiagramRecipes('Draw the electrolysis of copper sulfate solution').recipeIds).toEqual([37])
  expect(recipeNumbers(diagramRulesFor('Draw the titration apparatus'))).toEqual([35])
  expect(recipeNumbers(diagramRulesFor('Draw a circuit with a battery'))).not.toContain(35)
})

test('fallback: named apparatus drawn when model drew nothing; fractional distillation left alone', () => {
  expect(templateFrom('Draw the electrolysis apparatus')).toMatchObject({ type: 'electrolysis' })
  expect(templateFrom('Draw fractional distillation of crude oil')).toBeNull()
  const fin = finalizeDrawings('The titre was 24.5 cm³.', { question: 'Draw and label the titration apparatus', tool: 'chat' })
  expect(fin.text).toContain('"type":"titration"')
  expect(fin.events).toContainEqual({ type: 'titration', source: 'fallback' })
})

test('a model sketch of electrolysis is replaced by the template', () => {
  const reply = 'Here:\n\n```diagram\n{"type":"sketch","title":"Electrolysis","items":[{"k":"rect","x":100,"y":100,"w":180,"h":120},{"k":"text","at":[140,90],"text":"Anode"},{"k":"text","at":[240,90],"text":"Cathode"}]}\n```'
  const fin = finalizeDrawings(reply, { question: 'Draw the electrolysis apparatus', tool: 'chat' })
  expect(fin.text).toContain('"type":"electrolysis"')
  expect(fin.events).toContainEqual({ type: 'electrolysis', source: 'fallback' })
})

test('apparatus specs validate through the quality gate', () => {
  for (const type of ['titration', 'distillation', 'electrolysis']) {
    expect(checkSpec({ type }).type).toBe(type)
  }
})
