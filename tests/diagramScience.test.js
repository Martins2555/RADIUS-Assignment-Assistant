import { test, expect } from 'vitest'
import { renderDiagram, captionFor } from '../src/diagrams.js'
import { selectDiagramRecipes } from '../src/diagramRegistry.js'
import { finalizeDrawings, scienceFrom, checkSpec, normalizeSpec } from '../src/drawingExtract.js'
import { computePrism, bohrShellsFor, logicOutput, parseFormula } from '../src/diagramScience.js'

process.env.VITE_SUPABASE_URL ||= 'https://example.supabase.co'
process.env.VITE_SUPABASE_ANON_KEY ||= 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJyb2xlIjoiYW5vbiJ9.test'
const { diagramRulesFor } = await import('../api/generate.js')

const palette = { text: '#111827', sub: '#4b5563', accent: '#16a34a', bg: '#fff', grid: '#d1d5db' }
const recipeNumbers = (prompt) => [...prompt.matchAll(/^(\d+)\. /gm)].map((m) => Number(m[1]))
const clean = (out) => { expect(out.svg).not.toMatch(/NaN|Infinity/); expect(out.caption).toBeTruthy(); return out }

test('prism angles are computed by Snell, including TIR past the critical angle', () => {
  const c = computePrism({ angle: 60, incidence: 45, n: 1.5 })
  expect(c.r).toBeCloseTo(28.13, 1)
  expect(c.internal).toBeCloseTo(31.87, 1)
  expect(c.e).toBeCloseTo(52.38, 1)
  expect(c.deviation).toBeCloseTo(37.38, 1)
  expect(c.critical).toBeCloseTo(41.81, 1)
  expect(c.tir).toBe(false)

  const tir = computePrism({ angle: 60, incidence: 20, n: 1.5 })
  expect(tir.internal).toBeGreaterThan(tir.critical)
  expect(tir.tir).toBe(true)
  expect(tir.e).toBeNull()

  const out = clean(renderDiagram({ type: 'prism', angle: 60, incidence: 45, n: 1.5 }, palette))
  expect(out.svg).toContain('Incident ray')
  expect(out.svg).toContain('Emergent ray')
  expect(out.caption).toContain('deviating by 37.4°')

  const tirOut = clean(renderDiagram({ type: 'prism', kind: 'tir', n: 1.5 }, palette))
  expect(tirOut.svg).toContain('45°')
  expect(tirOut.caption).toContain('Total internal reflection')
  expect(normalizeSpec({ type: 'total internal reflection' })).toMatchObject({ type: 'prism', kind: 'tir' })
})

test('bohr shells fill 2,8,8,2 from element, atomic number or electrons', () => {
  expect(bohrShellsFor(11)).toEqual([2, 8, 1])
  expect(bohrShellsFor(20)).toEqual([2, 8, 8, 2])
  expect(bohrShellsFor(2)).toEqual([2])
  expect(bohrShellsFor(30)).toBeNull()

  const na = clean(renderDiagram({ type: 'bohr', element: 'sodium' }, palette))
  expect(na.svg).toContain('Na')
  expect(na.svg).toContain('11p+')
  expect(na.svg).toContain('electron arrangement 2, 8, 1')
  expect(na.caption).toContain('2, 8, 1')

  const cl = clean(renderDiagram({ type: 'bohr', atomicNumber: 17 }, palette))
  expect(cl.svg).toContain('2, 8, 7')
  const explicit = clean(renderDiagram({ type: 'bohr', shells: [2, 8, 8, 1] }, palette))
  expect(explicit.svg).toContain('19 electrons')
  expect(() => renderDiagram({ type: 'bohr', electrons: 30 }, palette)).toThrow()
  expect(() => checkSpec({ type: 'bohr', element: 'unobtainium' })).toThrow()
})

test('molecules: bank structures, generic formula and atom/bond graph layout', () => {
  expect(parseFormula('H2O')).toEqual({ H: 2, O: 1 })
  expect(parseFormula('C2H5OH')).toEqual({ C: 2, H: 6, O: 1 })
  expect(parseFormula('HCl')).toEqual({ H: 1, Cl: 1 })
  expect(parseFormula('nonsense!')).toBeNull()

  for (const [formula, name] of [['H2O', 'water'], ['CO2', 'carbon dioxide'], ['CH4', 'methane'], ['NH3', 'ammonia'], ['C2H5OH', 'ethanol']]) {
    const out = clean(renderDiagram({ type: 'molecule', formula }, palette))
    expect(out.svg.toLowerCase(), formula).toContain(name)
  }
  const water = renderDiagram({ type: 'molecule', formula: 'H2O' }, palette)
  expect(water.svg).toContain('104.5')
  expect(water.caption).toContain('covalent bond')

  const generic = clean(renderDiagram({ type: 'molecule', formula: 'H2S' }, palette))
  expect(generic.svg).toContain('S')
  const graph = clean(renderDiagram({
    type: 'molecule',
    atoms: [{ id: 'c', el: 'C' }, { id: 'o1', el: 'O' }, { id: 'o2', el: 'O' }],
    bonds: [['c', 'o1', 2], ['c', 'o2', 2]],
  }, palette))
  expect(graph.svg).toContain('>C<')
  expect(() => renderDiagram({ type: 'molecule', formula: 'Xx9' }, palette)).toThrow()
})

test('pendulum period is computed from length; angle and equilibrium drawn', () => {
  const out = clean(renderDiagram({ type: 'pendulum', length: 1.2, angle: 30, mass: 0.5 }, palette))
  expect(out.svg).toContain('L = 1.2 m')
  expect(out.svg).toContain('30°')
  expect(out.svg).toContain('T = 2π sqrt(L/g) = 2.2 s')
  expect(out.caption).toContain('period depends only on the length')
  const bare = clean(renderDiagram({ type: 'pendulum' }, palette))
  expect(bare.svg).not.toContain('= 2.')
})

test('lever moments, balance and solved effort are computed', () => {
  const balanced = clean(renderDiagram({ type: 'lever', load: 40, loadDistance: 0.5, effort: 20, effortDistance: 1 }, palette))
  expect(balanced.svg).toContain('Anticlockwise moment = 40 × 0.5 = 20 Nm')
  expect(balanced.svg).toContain('balanced')

  const solved = clean(renderDiagram({ type: 'lever', load: 60, loadDistance: 0.4, effortDistance: 1.2 }, palette))
  expect(solved.svg).toContain('Effort needed to balance = 20 N')

  const tipping = clean(renderDiagram({ type: 'lever', load: 100, loadDistance: 1, effort: 10, effortDistance: 1 }, palette))
  expect(tipping.svg).toContain('load side goes down')
})

test('buoyancy submerged fraction comes from densities; sinking handled', () => {
  const floats = clean(renderDiagram({ type: 'buoyancy', objectDensity: 600, fluidDensity: 1000 }, palette))
  expect(floats.svg).toContain('60% submerged')
  expect(floats.svg).toContain('600/1000 = 0.6')
  expect(floats.svg).toContain('Upthrust')
  expect(floats.svg).toContain('Weight')

  const sinks = clean(renderDiagram({ type: 'buoyancy', objectDensity: 2700, fluidDensity: 1000 }, palette))
  expect(sinks.svg).toContain('sinks')
  const pct = clean(renderDiagram({ type: 'buoyancy', submerged: 75 }, palette))
  expect(pct.svg).toContain('75% submerged')
})

test('logic gates: symbol per gate and truth table computed', () => {
  expect(logicOutput('AND', [true, true])).toBe(true)
  expect(logicOutput('AND', [true, false])).toBe(false)
  expect(logicOutput('NAND', [true, true])).toBe(false)
  expect(logicOutput('OR', [false, true])).toBe(true)
  expect(logicOutput('NOR', [false, false])).toBe(true)
  expect(logicOutput('XOR', [true, true])).toBe(false)
  expect(logicOutput('XOR', [true, false])).toBe(true)
  expect(logicOutput('NOT', [false])).toBe(true)
  expect(logicOutput('XNOR', [false, false])).toBe(true)

  for (const gate of ['AND', 'OR', 'NOT', 'NAND', 'NOR', 'XOR', 'XNOR']) {
    const out = clean(renderDiagram({ type: 'logic_gate', gate }, palette))
    expect(out.svg, gate).toContain(gate)
    expect(out.caption, gate).toContain('truth table')
  }
  const nand = renderDiagram({ type: 'logic_gate', gate: 'NAND', inputs: ['A', 'B'], output: 'Q' }, palette)
  // Last truth-table row is 1,1 -> 0 for NAND.
  const cells = [...nand.svg.matchAll(/>(\d)<\/text>/g)].map((m) => m[1])
  expect(cells.slice(-3)).toEqual(['1', '1', '0'])
  expect(normalizeSpec({ type: 'nand_gate' })).toMatchObject({ type: 'logic_gate', kind: 'NAND' })
  expect(() => renderDiagram({ type: 'logic_gate', gate: 'MAYBE' }, palette)).toThrow()
})

test('routing: science questions get only their recipe, capped as before', () => {
  expect(selectDiagramRecipes('Draw a ray through a glass prism').recipeIds).toEqual([38])
  expect(selectDiagramRecipes('Draw the Bohr model of sodium').recipeIds).toEqual([39])
  expect(selectDiagramRecipes('Draw the molecule of methane').recipeIds).toEqual([40])
  expect(selectDiagramRecipes('Draw a simple pendulum').recipeIds).toEqual([41])
  expect(selectDiagramRecipes('Draw a lever and use the principle of moments').recipeIds).toEqual([42])
  expect(selectDiagramRecipes('Draw the upthrust on a floating block in water').recipeIds).toEqual([43])
  expect(selectDiagramRecipes('Draw a NAND gate and its truth table').recipeIds).toEqual([44])
  expect(recipeNumbers(diagramRulesFor('Draw the Bohr model of sodium'))).toEqual([39])
  expect(recipeNumbers(diagramRulesFor('Draw a circuit with a battery'))).not.toContain(39)
  // Dot-and-cross is a different drawing: molecule recipe withheld, sketch stays.
  const dotCross = selectDiagramRecipes('Draw a dot-and-cross diagram of a water molecule').recipeIds
  expect(dotCross).not.toContain(40)
  expect(dotCross).toContain(9)
})

test('fallback parsers take values only from the question words', () => {
  expect(scienceFrom('Draw the Bohr model of chlorine')).toMatchObject({ type: 'bohr', element: 'chlorine' })
  expect(scienceFrom('Draw electron shells for atomic number 12')).toMatchObject({ type: 'bohr', atomicNumber: 12 })
  expect(scienceFrom('Draw a NAND gate with its truth table')).toMatchObject({ type: 'logic_gate', gate: 'NAND' })
  expect(scienceFrom('Draw the water molecule')).toMatchObject({ type: 'molecule', formula: 'H2O' })
  expect(scienceFrom('Draw a pendulum of length 1.2 m displaced 30 degrees, mass 0.5 kg'))
    .toMatchObject({ type: 'pendulum', length: 1.2, angle: 30, mass: 0.5 })
  expect(scienceFrom('Draw a ray through a prism, angle of incidence 45 degrees, refractive index 1.5'))
    .toMatchObject({ type: 'prism', incidence: 45, n: 1.5 })
  expect(scienceFrom('Draw total internal reflection in a prism')).toMatchObject({ type: 'prism', kind: 'tir' })
  expect(scienceFrom('Explain photosynthesis')).toBeNull()

  const fin = finalizeDrawings('Sodium has arrangement 2,8,1.', { question: 'Draw the Bohr model of sodium', tool: 'chat' })
  expect(fin.text).toContain('"type":"bohr"')
  expect(fin.events).toContainEqual({ type: 'bohr', source: 'fallback' })
})

test('a model sketch of a pendulum is replaced by the parametric template', () => {
  const reply = 'Here:\n\n```diagram\n{"type":"sketch","title":"Pendulum","items":[{"k":"line","from":[190,40],"to":[260,200]},{"k":"circle","c":[260,210],"r":18}]}\n```'
  const fin = finalizeDrawings(reply, { question: 'Draw a pendulum of length 1 m at 30 degrees', tool: 'chat' })
  expect(fin.text).toContain('"type":"pendulum"')
  expect(fin.events).toContainEqual({ type: 'pendulum', source: 'fallback' })
})

test('captions exist for every science type without a model caption', () => {
  for (const spec of [
    { type: 'prism' }, { type: 'bohr', element: 'oxygen' }, { type: 'molecule', formula: 'CO2' },
    { type: 'pendulum' }, { type: 'lever' }, { type: 'buoyancy' }, { type: 'logic_gate', gate: 'XOR' },
  ]) {
    expect(captionFor(spec).length, spec.type).toBeGreaterThan(30)
    expect(checkSpec(spec).type).toBe(spec.type)
  }
})
