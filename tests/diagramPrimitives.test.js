import { test, expect } from 'vitest'
import { renderDiagram, inferType } from '../src/diagrams.js'
import { checkSpec, normalizeSpec, finalizeDrawings, punnettFrom, timelineFrom } from '../src/drawingExtract.js'
import { gametesOf } from '../src/diagramPrimitives.js'

process.env.VITE_SUPABASE_URL ||= 'https://example.supabase.co'
process.env.VITE_SUPABASE_ANON_KEY ||= 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJyb2xlIjoiYW5vbiJ9.test'
const { diagramRulesFor } = await import('../api/generate.js')

const palette = { text: '#111827', sub: '#4b5563', accent: '#16a34a', bg: '#fff', grid: '#d1d5db' }
const render = (spec) => renderDiagram(spec, palette)
const recipeNumbers = (prompt) => [...prompt.matchAll(/^(\d+)\. /gm)].map((m) => Number(m[1]))

test('timeline renders sorted by year and rejects fewer than 2 events', () => {
  const out = render({ type: 'timeline', title: 'Nigeria', events: [{ date: '1999', label: 'Democracy' }, { date: '1960', label: 'Independence' }, { date: '1963', label: 'Republic' }] })
  expect(out.svg).toContain('Independence')
  expect(out.svg.indexOf('1960')).toBeLessThan(out.svg.indexOf('1999'))
  expect(() => checkSpec({ type: 'timeline', events: [{ date: '1960', label: 'Only' }] })).toThrow()
  expect(inferType({ events: [] })).toBe('timeline')
})

test('cycle renders steps in order; type cycle with no steps still means P-V', () => {
  const out = render({ type: 'cycle', title: 'Water cycle', steps: ['Evaporation', 'Condensation', 'Precipitation', 'Collection'] })
  for (const step of ['Evaporation', 'Condensation', 'Precipitation', 'Collection']) expect(out.svg).toContain(step)
  expect(render({ type: 'cycle', cycle: 'otto', r: 8 }).svg).toMatch(/<svg /)
  expect(render({ type: 'pv', cycle: 'otto' }).svg).toMatch(/<svg /)
  expect(() => checkSpec({ type: 'cycle', steps: ['A', 'B'] })).toThrow()
  expect(normalizeSpec({ type: 'water cycle' }).type).toBe('cycle')
})

test('hierarchy renders nested and flat forms, rejects a missing root', () => {
  const nested = render({ type: 'hierarchy', root: { label: 'Animalia', children: [{ label: 'Chordata', children: [{ label: 'Mammalia' }] }, { label: 'Arthropoda' }] } })
  for (const label of ['Animalia', 'Chordata', 'Mammalia', 'Arthropoda']) expect(nested.svg).toContain(label)
  const flat = render({ type: 'hierarchy', nodes: [{ id: 'a', label: 'Root' }, { id: 'b', label: 'Child', parent: 'a' }] })
  expect(flat.svg).toContain('Child')
  expect(() => checkSpec({ type: 'hierarchy' })).toThrow()
})

test('geometry draws segments, computed angle and bearing from coordinates', () => {
  const tri = render({ type: 'geometry', points: { A: [0, 0], B: [3, 0], C: [0, 4] }, segments: [['A', 'B', '3 cm'], ['B', 'C'], ['C', 'A']], angles: [{ at: 'A', from: 'B', to: 'C' }] })
  expect(tri.svg).toContain('90°')
  expect(tri.svg).toContain('3 cm')
  // B is due east of A: bearing 090°.
  const brg = render({ type: 'geometry', points: { A: [0, 0], B: [5, 0] }, bearings: [{ from: 'A', to: 'B' }] })
  expect(brg.svg).toContain('090°')
  expect(brg.svg).toContain('>N<')
  const circ = render({ type: 'geometry', points: { O: [0, 0], P: [3, 0] }, circles: [{ center: 'O', r: 3 }], segments: [['O', 'P', 'r']] })
  expect(circ.svg).toContain('<circle')
  expect(() => checkSpec({ type: 'geometry', points: { A: [0, 0] }, segments: [['A', 'Z']] })).toThrow()
  expect(() => checkSpec({ type: 'geometry', points: { A: [0, 0], B: [1, 1] } })).toThrow()
})

test('venn renders 2 and 3 sets with regions, rejects 1 set', () => {
  const two = render({ type: 'venn', sets: [{ label: 'Football', only: ['Ada'] }, { label: 'Tennis', only: ['Chidi'] }], overlap: ['Dara'] })
  for (const t of ['Football', 'Tennis', 'Ada', 'Chidi', 'Dara']) expect(two.svg).toContain(t)
  const three = render({
    type: 'venn',
    sets: [{ label: 'A', only: ['1'] }, { label: 'B', only: ['2'] }, { label: 'C', only: ['3'] }],
    pairwise: { ab: ['4'], ac: ['5'], bc: ['6'] }, center: ['7'],
  })
  for (const t of ['1', '2', '3', '4', '5', '6', '7']) expect(three.svg).toContain(`>${t}<`)
  expect(() => checkSpec({ type: 'venn', sets: [{ label: 'Only' }] })).toThrow()
})

test('punnett computes gametes, genotypes and ratios in code', () => {
  expect(gametesOf('Aa')).toEqual(['A', 'a'])
  expect(gametesOf('AaBb')).toEqual(['AB', 'Ab', 'aB', 'ab'])
  expect(gametesOf('Ax')).toBeNull()
  const out = render({ type: 'punnett', parents: ['Aa', 'aa'] })
  expect(out.svg).toContain('2 Aa : 2 aa')
  expect(out.svg).toContain('Dominant phenotype 2/4')
  const di = render({ type: 'punnett', parents: ['AaBb', 'AaBb'] })
  expect(di.svg).toContain('of 16')
  expect(() => checkSpec({ type: 'punnett', parents: ['Aa', 'Bb'] })).not.toThrow() // different genes, same shape: still drawable
  expect(() => checkSpec({ type: 'punnett', parents: ['tall', 'short'] })).toThrow()
})

test('punnett and timeline auto-fallbacks only fire when unambiguous', () => {
  expect(punnettFrom('Draw a Punnett square for Aa x aa')).toEqual({ type: 'punnett', parents: ['Aa', 'aa'] })
  expect(punnettFrom('Cross AaBb with aabb and draw the Punnett square')).toEqual({ type: 'punnett', parents: ['AaBb', 'aabb'] })
  expect(punnettFrom('Explain inheritance in peas')).toBeNull()
  const reply = 'Key dates:\n1960 – Independence\n1963 – Republic\n1999 – Return to democracy'
  expect(timelineFrom('Draw a timeline of Nigeria', reply)?.events).toHaveLength(3)
  expect(timelineFrom('Tell me about Nigeria', reply)).toBeNull()
  const fin = finalizeDrawings('The cross gives half tall, half short.', { question: 'Draw a Punnett square for Aa x aa', tool: 'chat' })
  expect(fin.drawn).toBe(1)
  expect(fin.events).toContainEqual({ type: 'punnett', source: 'fallback' })
})

test('new primitive recipes are sliced in only when triggered', () => {
  expect(recipeNumbers(diagramRulesFor('Draw a Punnett square for this genetic cross'))).toContain(27)
  expect(recipeNumbers(diagramRulesFor('Draw a Venn diagram of the two sets'))).toContain(26)
  expect(recipeNumbers(diagramRulesFor('Draw a timeline of the war'))).toContain(22)
  expect(recipeNumbers(diagramRulesFor('Draw the water cycle'))).toContain(23)
  expect(recipeNumbers(diagramRulesFor('Draw a hierarchy of classification'))).toContain(24)
  expect(recipeNumbers(diagramRulesFor('The bearing of B from A is 060 degrees, draw it'))).toContain(25)
  const circuit = recipeNumbers(diagramRulesFor('Draw a circuit with a battery'))
  for (const n of [22, 23, 24, 25, 26, 27]) expect(circuit).not.toContain(n)
})

test('long labels are truncated, never overflowing as raw text', () => {
  const out = render({ type: 'timeline', events: [{ date: '1960', label: 'A very long event label that keeps going and going and going' }, { date: '1970', label: 'Another extremely long label for the second event here' }] })
  expect(out.svg).not.toContain('going and going and going')
  expect(out.svg).not.toMatch(/NaN|Infinity/)
})
