import { test, expect } from 'vitest'
import { renderDiagram, captionFor } from '../src/diagrams.js'
import { checkSpec, finalizeDrawings, supplyDemandFrom, triangleFrom, vennAugment } from '../src/drawingExtract.js'
import { selectDiagramRecipes } from '../src/diagramRegistry.js'

process.env.VITE_SUPABASE_URL ||= 'https://example.supabase.co'
process.env.VITE_SUPABASE_ANON_KEY ||= 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJyb2xlIjoiYW5vbiJ9.test'
const { diagramRulesFor } = await import('../api/generate.js')

const palette = { text: '#111827', sub: '#4b5563', accent: '#16a34a', bg: '#fff', grid: '#d1d5db' }
const render = (spec) => renderDiagram(spec, palette)
const recipeNumbers = (prompt) => [...prompt.matchAll(/^(\d+)\. /gm)].map((m) => Number(m[1]))
const sketchBlock = (title) => `Here is the diagram:\n\n\`\`\`diagram\n{"type":"sketch","title":"${title}","height":300,"items":[{"k":"line","from":[40,80],"to":[340,80],"arrow":"end"}]}\n\`\`\``

test('1. cost increase forces the supply/demand preset with S, S′, E, E′ and axes', () => {
  const q = 'Explain the effect of an increase in the cost of production on the equilibrium price and quantity. Draw a diagram.'
  expect(supplyDemandFrom(q)?.shift).toBe('supply-left')
  expect(recipeNumbers(diagramRulesFor(q))).toContain(30)
  expect(recipeNumbers(diagramRulesFor(q))).not.toContain(9) // no sketch recipe
  expect(selectDiagramRecipes(q).recipeIds).toEqual([30])
  // A sketch from the model is replaced by the preset.
  const fin = finalizeDrawings(sketchBlock('Supply and Demand with Cost Increase'), { question: q, tool: 'chat', diagramExpected: true })
  expect(fin.events).toContainEqual({ type: 'supply_demand', source: 'fallback' })
  expect(fin.text).toContain('"shift":"supply-left"')
  const out = render(supplyDemandFrom(q))
  for (const label of ['>S<', '>S′<', '>D<', '>E<', '>E′<', 'Price', 'Quantity', '>P<', '>P′<', '>Q<', '>Q′<']) {
    expect(out.svg).toContain(label)
  }
  expect(out.svg).toContain('stroke-dasharray') // dashed equilibria / shifted curve
  // S′ sits above S at the price axis: its intercept label is higher (smaller y).
  const yOf = (label) => Number(new RegExp(`<text x="[\\d.]+" y="([\\d.]+)"[^>]*>${label}<`).exec(out.svg)[1])
  expect(yOf('E′')).toBeLessThan(yOf('E')) // price rises
  // Mirror shifts.
  expect(supplyDemandFrom('A subsidy is given to producers. Draw the supply and demand diagram.')?.shift).toBe('supply-right')
  expect(supplyDemandFrom('Income rises. Show the effect on demand with a diagram.')?.shift).toBe('demand-right')
  expect(supplyDemandFrom('Demand decreases. Draw a demand curve diagram.')?.shift).toBe('demand-left')
  // Wrong-sloping lines are rejected so the preset fallback takes over.
  expect(() => checkSpec({ type: 'supply_demand', demand: [[0, 4], [40, 24]], supply: [[0, 20], [40, 0]] })).toThrow()
  // A model supply/demand spec that forgot the shift gains it.
  const model = '```diagram\n{"type":"supply_demand","demand":[[0,20],[40,0]],"supply":[[0,4],[40,24]]}\n```'
  expect(finalizeDrawings(model, { question: q, tool: 'chat' }).text).toContain('"shift":"supply-left"')
})

test('2. every diagram carries a caption, model-supplied or deterministic', () => {
  const specs = [
    { type: 'timeline', events: [{ date: '1960', label: 'Independence' }, { date: '1999', label: 'Democracy' }] },
    { type: 'cycle', steps: ['Evaporation', 'Condensation', 'Precipitation', 'Collection'] },
    { type: 'venn', sets: [{ label: 'Maths', only: ['15'] }, { label: 'Physics', only: ['10'] }], overlap: ['10'], total: 40 },
    { type: 'punnett', parents: ['Tt', 'Tt'] },
    { type: 'beam', length: 6, supports: [{ kind: 'pin', at: 0 }, { kind: 'roller', at: 6 }], loads: [] },
    { type: 'sketch', title: 'A leaf', items: [{ k: 'circle', c: [190, 150], r: 60 }] },
  ]
  for (const spec of specs) {
    const out = render(spec)
    expect(out.caption.length).toBeGreaterThan(20)
    expect(out.svg).toContain(out.caption.split(' ').slice(0, 4).join(' '))
  }
  const custom = render({ type: 'punnett', parents: ['Aa', 'aa'], caption: 'Half the offspring are tall.' })
  expect(custom.caption).toBe('Half the offspring are tall.')
  expect(custom.svg).toContain('Half the offspring are tall.')
  expect(captionFor({ type: 'supply_demand', shift: 'supply-left' })).toContain('price rises')
  expect(diagramRulesFor('Draw a Punnett square')).toContain('"caption"')
})

test('3. SAS triangle is forced to geometry with labelled vertices and exact proportions', () => {
  const q = 'In triangle ABC, AB = 7 cm, BC = 9 cm and angle B = 50 degrees. Find AC and draw the triangle.'
  const spec = triangleFrom(q, 'AC ≈ 7.00 cm')
  expect(spec.type).toBe('geometry')
  const dist = (a, b) => Math.hypot(spec.points[a][0] - spec.points[b][0], spec.points[a][1] - spec.points[b][1])
  expect(dist('A', 'B')).toBeCloseTo(7, 2)
  expect(dist('B', 'C')).toBeCloseTo(9, 2)
  expect(dist('C', 'A')).toBeCloseTo(7, 1)
  expect(spec.angles).toEqual([{ at: 'B', from: 'A', to: 'C', label: '50°' }])
  expect(recipeNumbers(diagramRulesFor(q))).toContain(25)
  expect(recipeNumbers(diagramRulesFor(q))).not.toContain(9)
  const fin = finalizeDrawings(sketchBlock('Triangle ABC'), { question: q, tool: 'chat' })
  expect(fin.events).toContainEqual({ type: 'geometry', source: 'fallback' })
  const out = render(spec)
  for (const label of ['>A<', '>B<', '>C<', 'AB = 7 cm', 'BC = 9 cm', '50°']) expect(out.svg).toContain(label)
  expect(out.svg).not.toContain('<polygon') // no arrowheads on sides
  // SAS without the computed side still places exact coordinates.
  const sas = triangleFrom(q)
  expect(Math.hypot(sas.points.B[0] - sas.points.C[0], sas.points.B[1] - sas.points.C[1])).toBeCloseTo(9, 2)
  expect(triangleFrom('Explain triangles in general')).toBeNull()
})

test('4. long Punnett title wraps instead of truncating with an ellipsis', () => {
  const title = 'Cross Between Two Heterozygous Tall Pea Plants (Tt × Tt)'
  const out = render({ type: 'punnett', title, parents: ['Tt', 'Tt'], trait: 'Height' })
  expect(out.svg).not.toContain('…')
  expect(out.svg).toContain('Heterozygous')
  expect(out.svg).toContain('Plants (Tt × Tt)')
})

test('5. cycle side labels clear their nodes and stay on canvas', () => {
  const out = render({ type: 'cycle', title: 'Water Cycle', center: 'Water', steps: ['Evaporation', 'Condensation', 'Precipitation', 'Collection'] })
  const labelAt = (label) => {
    const m = new RegExp(`<text x="([\\d.]+)" y="([\\d.]+)"[^>]*>${label}<`).exec(out.svg)
    return { x: Number(m[1]), y: Number(m[2]) }
  }
  const condensation = labelAt('Condensation')
  // Right-hand node is at cx + R = 270; the label centre is lifted above it
  // and its estimated half-width stays inside the 380 canvas.
  expect(condensation.x + 'Condensation'.length * 3.6).toBeLessThanOrEqual(380)
  const collection = labelAt('Collection')
  expect(collection.x - 'Collection'.length * 3.6).toBeGreaterThanOrEqual(0)
  expect(condensation.y).toBeLessThan(collection.y + 30)
})

test('6. venn draws the universal set and computes the neither count', () => {
  const out = render({
    type: 'venn', title: 'Study Subjects', total: 40,
    sets: [{ label: 'Mathematics', only: ['15'] }, { label: 'Physics', only: ['10'] }], overlap: ['10'],
  })
  expect(out.svg).toContain('>ξ<')
  expect(out.svg).toContain('Total = 40')
  expect(out.svg).toContain('Neither: 5')
  expect(out.svg).toContain('<rect')
  // Total/neither are recovered from the words when the model omits them.
  const augmented = vennAugment({ type: 'venn', sets: [] }, 'In a class of 40 students, 25 study Mathematics', '5 students study neither subject.')
  expect(augmented).toMatchObject({ total: 40, neither: 5 })
  const model = '```diagram\n{"type":"venn","title":"Study Subjects","sets":[{"label":"Mathematics","only":["15"]},{"label":"Physics","only":["10"]}],"overlap":["10"]}\n```'
  const fin = finalizeDrawings(model, { question: 'In a class of 40 students, draw a Venn diagram', tool: 'chat' })
  expect(fin.text).toContain('"total":40')
})

test('7. hierarchy keeps all taxonomic levels down to Species', () => {
  const chain = ['Domain: Eukarya', 'Kingdom: Animalia', 'Phylum: Chordata', 'Class: Mammalia',
    'Order: Primates', 'Family: Hominidae', 'Genus: Homo', 'Species: Homo sapiens']
  const root = chain.reduceRight((children, label) => ({ label, children: children ? [children] : [] }), null)
  const out = render({ type: 'hierarchy', title: 'Human Taxonomic Classification', root })
  for (const label of ['Eukarya', 'Animalia', 'Chordata', 'Mammalia', 'Primates', 'Hominidae', 'Homo', 'sapiens']) {
    expect(out.svg).toContain(label)
  }
  const rules = diagramRulesFor('Draw the taxonomic classification hierarchy of humans')
  expect(recipeNumbers(rules)).toContain(24)
  expect(rules).toContain('never stop part-way')
})
