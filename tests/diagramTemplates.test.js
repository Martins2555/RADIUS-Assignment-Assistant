import { test, expect } from 'vitest'
import { renderDiagram, captionFor } from '../src/diagrams.js'
import { selectDiagramRecipes } from '../src/diagramRegistry.js'
import { finalizeDrawings, templateFrom, checkSpec } from '../src/drawingExtract.js'

process.env.VITE_SUPABASE_URL ||= 'https://example.supabase.co'
process.env.VITE_SUPABASE_ANON_KEY ||= 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJyb2xlIjoiYW5vbiJ9.test'
const { diagramRulesFor } = await import('../api/generate.js')

const palette = { text: '#111827', sub: '#4b5563', accent: '#16a34a', bg: '#fff', grid: '#d1d5db' }
const recipeNumbers = (prompt) => [...prompt.matchAll(/^(\d+)\. /gm)].map((m) => Number(m[1]))

// Label texts drawn in the side columns (x=100 right-aligned, x=280 left).
function columnLabels(svg) {
  return [...svg.matchAll(/<text x="(100|280)" y="([\d.]+)"[^>]*>([^<]*)<\/text>/g)]
    .map((m) => ({ x: Number(m[1]), y: Number(m[2]), text: m[3] }))
}

for (const [type, must] of [
  ['plant_cell', ['Cell wall', 'Chloroplast', 'Cytoplasm', 'Mitochondria', 'Ribosomes', 'Cell membrane', 'Nucleus', 'Vacuole']],
  ['animal_cell', ['Cell membrane', 'Cytoplasm', 'Nucleus', 'Mitochondria', 'Ribosomes', 'Lysosome', 'Golgi body', 'Vacuole']],
  ['leaf_section', ['Waxy cuticle', 'Upper epidermis', 'Palisade', 'Spongy', 'Lower epidermis', 'Chloroplasts', 'Air space', 'Guard cells', 'Stoma']],
]) {
  test(`${type} renders its full default label bank with leader lines and a schematic caption`, () => {
    const out = renderDiagram({ type }, palette)
    expect(out.svg).not.toMatch(/NaN|Infinity/)
    const labels = columnLabels(out.svg).map((l) => l.text).join(' ')
    for (const word of must) expect(labels, word).toContain(word)
    expect(out.svg.match(/<polyline/g)?.length).toBeGreaterThanOrEqual(must.length)
    expect(out.caption).toMatch(/Schematic/)
    expect(out.caption).toMatch(/not to scale/)
    expect(out.width).toBe(380)
  })

  test(`${type} label slots never overlap and stay inside the canvas`, () => {
    const out = renderDiagram({ type, title: 'A very long title that wraps onto more than one line for the template' }, palette)
    for (const x of [100, 280]) {
      const ys = columnLabels(out.svg).filter((l) => l.x === x).map((l) => l.y).sort((a, b) => a - b)
      for (let i = 1; i < ys.length; i++) expect(ys[i] - ys[i - 1]).toBeGreaterThanOrEqual(12)
      for (const y of ys) { expect(y).toBeGreaterThan(0); expect(y).toBeLessThan(out.height) }
    }
  })
}

test('model can relabel, hide and restrict template labels; unknown anchors are ignored', () => {
  const out = renderDiagram({
    type: 'plant_cell',
    labels: { vacuole: 'Large central vacuole', ribosome: false, nonsense_anchor: 'Boom' },
    hide: ['mitochondria'],
  }, palette)
  const labels = columnLabels(out.svg).map((l) => l.text).join(' ')
  expect(labels).toContain('Large central')
  expect(labels).not.toContain('Ribosomes')
  expect(labels).not.toContain('Mitochondria')
  expect(labels).not.toContain('Boom')

  const subset = renderDiagram({ type: 'animal_cell', show: ['nucleus', 'cell_membrane'] }, palette)
  const sub = columnLabels(subset.svg).map((l) => l.text)
  expect(sub.join(' ')).toContain('Nucleus')
  expect(sub.join(' ')).not.toContain('Cytoplasm')

  const listed = renderDiagram({ type: 'leaf_section', labels: ['Stoma', 'guard cells', 'unrelated words'] }, palette)
  expect(columnLabels(listed.svg).map((l) => l.text).join(' ')).toContain('guard cells')
})

test('a model caption still gains the schematic disclaimer for anatomy templates', () => {
  expect(captionFor({ type: 'plant_cell', caption: 'The chloroplasts photosynthesise.' }))
    .toBe('The chloroplasts photosynthesise. (Schematic, simplified and not to scale.)')
  expect(captionFor({ type: 'plant_cell', caption: 'Schematic plant cell.' })).toBe('Schematic plant cell.')
})

test('routing: cell and leaf questions get only their template recipe (no sketch/svg)', () => {
  expect(selectDiagramRecipes('Draw and label a plant cell').recipeIds).toEqual([32])
  expect(selectDiagramRecipes('Draw a labelled animal cell').recipeIds).toEqual([33])
  expect(selectDiagramRecipes('Draw the cross-section of a leaf').recipeIds).toEqual([34])
  const prompt = diagramRulesFor('Draw and label a plant cell')
  expect(recipeNumbers(prompt)).toEqual([32])
  expect(prompt).toContain('"type":"plant_cell"')
  // Unrelated questions are untouched: no template recipe is sent.
  expect(recipeNumbers(diagramRulesFor('Draw a circuit with a battery'))).not.toContain(32)
})

test('fallback: a named template is drawn even when the model drew nothing', () => {
  expect(templateFrom('Draw a plant cell and label it')).toMatchObject({ type: 'plant_cell' })
  expect(templateFrom('Explain osmosis in potatoes')).toBeNull()
  const fin = finalizeDrawings('The cell wall gives support.', { question: 'Draw and label a plant cell', tool: 'chat' })
  expect(fin.drawn).toBe(1)
  expect(fin.text).toContain('"type":"plant_cell"')
  expect(fin.events).toContainEqual({ type: 'plant_cell', source: 'fallback' })
})

test('a model sketch of a plant cell is replaced by the template, keeping its label words', () => {
  const reply = 'Here:\n\n```diagram\n{"type":"sketch","title":"Plant cell","items":[{"k":"circle","c":[190,150],"r":60},{"k":"text","at":[190,150],"text":"Big vacuole"},{"k":"text","at":[120,80],"text":"Nucleus"}]}\n```'
  const fin = finalizeDrawings(reply, { question: 'Draw and label a plant cell', tool: 'chat' })
  expect(fin.text).toContain('"type":"plant_cell"')
  expect(fin.text).toContain('Big vacuole')
  expect(fin.events).toContainEqual({ type: 'plant_cell', source: 'fallback' })
})

test('template specs validate through the drawing quality gate', () => {
  for (const type of ['plant_cell', 'animal_cell', 'leaf_section']) {
    expect(checkSpec({ type, labels: { nucleus: 'Nucleus' } }).type).toBe(type)
  }
})
