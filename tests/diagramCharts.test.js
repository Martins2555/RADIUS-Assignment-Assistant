import { test, expect } from 'vitest'
import { renderDiagram, inferType } from '../src/diagrams.js'
import { checkSpec, normalizeSpec } from '../src/drawingExtract.js'

process.env.VITE_SUPABASE_URL ||= 'https://example.supabase.co'
process.env.VITE_SUPABASE_ANON_KEY ||= 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJyb2xlIjoiYW5vbiJ9.test'
const { diagramRulesFor } = await import('../api/generate.js')

const palette = { text: '#111827', sub: '#4b5563', accent: '#16a34a', bg: '#fff', grid: '#d1d5db' }
const render = (spec) => renderDiagram(spec, palette)
const recipeNumbers = (prompt) => [...prompt.matchAll(/^(\d+)\. /gm)].map((m) => Number(m[1]))

test('histogram draws labelled bars and rejects bad bins', () => {
  const out = render({ type: 'histogram', xlabel: 'Marks', bins: [{ label: '0-9', value: 3 }, { from: 10, to: 19, frequency: 7 }, { label: '20-29', value: 5 }] })
  for (const t of ['0-9', '10–19', '20-29', '>7<', 'Frequency']) expect(out.svg).toContain(t)
  expect(() => checkSpec({ type: 'histogram', bins: [{ label: 'a', value: 1 }] })).toThrow()
  expect(() => checkSpec({ type: 'histogram', bins: [{ label: 'a', value: -2 }, { label: 'b', value: 'x' }] })).toThrow()
  expect(inferType({ bins: [] })).toBe('histogram')
})

test('population pyramid puts youngest at the bottom, male left female right', () => {
  const out = render({
    type: 'population_pyramid', unit: '% of population',
    groups: [{ label: '0-4', male: 8.1, female: 7.9 }, { label: '40-44', male: 3.2, female: 3.4 }, { label: '80+', male: 0.4, female: 0.7 }],
  })
  expect(out.svg.indexOf('80+')).toBeLessThan(out.svg.indexOf('0-4'))
  for (const t of ['Male', 'Female', '8.1', '7.9']) expect(out.svg).toContain(t)
  expect(() => checkSpec({ type: 'population_pyramid', groups: [{ label: '0-4', male: 1, female: 1 }] })).toThrow()
  expect(normalizeSpec({ type: 'age-sex pyramid' }).type).toBe('population_pyramid')
})

test('supply/demand computes equilibrium and shades surplus', () => {
  // Demand P = 20 - 0.5Q, supply P = 4 + 0.5Q -> Qe = 16, Pe = 12.
  const out = render({ type: 'supply_demand', demand: [[0, 20], [40, 0]], supply: [[0, 4], [40, 24]], shade: 'both' })
  expect(out.svg).toContain('>16<')
  expect(out.svg).toContain('>12<')
  expect(out.svg).toContain('>CS<')
  expect(out.svg).toContain('>PS<')
  const ceiling = render({ type: 'supply_demand', demand: [[0, 20], [40, 0]], supply: [[0, 4], [40, 24]], ceiling: 10 })
  expect(ceiling.svg).toContain('Price ceiling 10')
  expect(() => checkSpec({ type: 'supply_demand', demand: [[0, 20], [40, 0]] })).toThrow()
  // Parallel lines never cross.
  expect(() => checkSpec({ type: 'supply_demand', demand: [[0, 20], [40, 0]], supply: [[0, 10], [40, -10]] })).toThrow()
  expect(inferType({ demand: [], supply: [] })).toBe('supply_demand')
})

test('ppc shades attainable region from intercepts or frontier points', () => {
  const out = render({ type: 'ppc', xlabel: 'Cars', ylabel: 'Bicycles', maxX: 100, maxY: 80, point: { at: [40, 40], label: 'A' } })
  for (const t of ['PPC', 'Attainable', 'Cars', 'Bicycles', '>A<']) expect(out.svg).toContain(t)
  const frontier = render({ type: 'ppc', frontier: [[0, 80], [40, 72], [100, 0]] })
  expect(frontier.svg).toContain('polyline')
  expect(() => checkSpec({ type: 'ppc' })).toThrow()
  expect(normalizeSpec({ type: 'ppf' }).type).toBe('ppc')
})

test('chart recipes are sliced in only when triggered, without graph help', () => {
  expect(recipeNumbers(diagramRulesFor('Draw a histogram of the marks'))).toContain(28)
  expect(recipeNumbers(diagramRulesFor('Draw a population pyramid for Nigeria'))).toContain(29)
  const sd = diagramRulesFor('Draw the supply and demand curves and shade consumer surplus')
  expect(recipeNumbers(sd)).toContain(30)
  expect(sd).not.toContain('GRAPH block')
  expect(recipeNumbers(diagramRulesFor('Draw a production possibility curve'))).toContain(31)
  const circuit = recipeNumbers(diagramRulesFor('Draw a circuit with a battery'))
  for (const n of [28, 29, 30, 31]) expect(circuit).not.toContain(n)
  // An explicit graph request still gets the graph help.
  expect(diagramRulesFor('Plot a graph of y = x^2')).toContain('GRAPH block')
})
