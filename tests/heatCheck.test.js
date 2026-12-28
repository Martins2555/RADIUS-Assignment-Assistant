import { describe, it, expect } from 'vitest'
import { parseHeat, solveHeat, temperatureAt, inconsistencies, checkHeat } from '../api/_heatCheck.js'
import { checkGraph } from '../src/graphCheck.js'

// Reference values are expectations only; the solver does not contain them.
const question = 'A rod of length 0.5 m has thermal diffusivity α = 1.2 × 10⁻⁵ m²/s. It is initially at 100°C and both ends are suddenly held at 0°C. Using the first four non-zero terms, find the midpoint temperature and the average temperature after 600 s.'
const p = parseHeat(question)
const r = solveHeat(p)

describe('transient heat conduction', () => {
  it('reads the data with units', () => {
    expect(p).toMatchObject({ L: 0.5, Ti: 100, Ts: 0, t: 600, terms: 4 })
    expect(p.alpha).toBeCloseTo(1.2e-5, 12)
  })
  it('matches the reference values', () => {
    expect(r.mid).toBeCloseTo(92.55583, 4)
    expect(r.avg).toBeCloseTo(61.70219, 4)
  })
  it('agrees with finite differences and direct integration', () => {
    expect(r.numeric.mid).toBeCloseTo(r.mid, 2)
    expect(r.numeric.avg).toBeCloseTo(r.avg, 2)
    expect(r.averageByIntegration).toBeCloseTo(r.avg, 5)
  })
  it('keeps the boundary and initial conditions', () => {
    expect(temperatureAt(p, r.terms, 0)).toBeCloseTo(0, 8)
    expect(temperatureAt(p, r.terms, p.L)).toBeCloseTo(0, 8)
    const early = solveHeat({ ...p, t: 3 })
    expect(early.mid).toBeCloseTo(100, 3)
  })
  it('converges as terms are added', () => {
    const error = (n) => Math.abs(r.partial('mid', n) - r.mid)
    expect(error(2)).toBeLessThan(error(1))
    expect(error(3)).toBeLessThan(error(2))
    expect(error(4)).toBeLessThan(1e-4)
  })
  it('gives the same answer in other units', () => {
    const other = parseHeat('A wall of thickness 50 cm with diffusivity 0.12 cm^2/s is initially at 100°C. Both faces are held at 0°C. Find the midpoint temperature after 10 minutes.')
    expect(solveHeat(other).mid).toBeCloseTo(r.mid, 8)
  })
  it.each([
    'A metal bar 50 cm long, initially at a uniform temperature of 100 °C, has its ends kept at 0 °C. Thermal diffusivity is 1.2 x 10^-5 m^2/s. Find u at the midpoint after 10 min.',
    'Solve $u_t = \\alpha u_{xx}$ for a rod, L = 0.5 m, $\\alpha = 1.2\\times10^{-5}\\ m^2/s$, u(0,t)=u(L,t)=0, u(x,0)=100°C. Evaluate at t = 600 s.',
  ])('reads another wording', (q) => {
    expect(solveHeat(parseHeat(q)).mid).toBeCloseTo(r.mid, 8)
  })
  it('flags a graph, table or answer that disagrees', () => {
    const good = { mid: r.mid, avg: r.avg, table: r.mid, plotted: r.mid }
    expect(inconsistencies(r, good)).toEqual([])
    expect(inconsistencies(r, { ...good, plotted: r.mid + 1 }).join()).toContain('graph')
    expect(inconsistencies(r, { ...good, table: r.mid - 1 }).join()).toContain('table')
  })
  it('writes one consistent report whose graph passes the graph check unchanged', () => {
    const { text, flagged } = checkHeat(question)
    expect(flagged).toBe(false)
    const graph = JSON.parse(text.match(/```graph\n(.*)\n```/)[1])
    expect(graph.points[0].y).toBeCloseTo(r.mid, 4)
    expect(text).toContain('92.55583')
    expect(text).toContain('61.70219')
    const checked = checkGraph(graph, { question })
    expect(checked.problems).toEqual([])
    expect(checked.spec.points[0].y).toBe(graph.points[0].y)
  })
  it('leaves other heat problems to the normal reply', () => {
    for (const extra of [' One end is insulated.', ' Find the heat flux.', ' There is convection.']) expect(parseHeat(question + extra)).toBeNull()
  })
})
