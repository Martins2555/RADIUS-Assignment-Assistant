import { describe, it, expect } from 'vitest'
import { solveTruss } from '../src/diagrams.js'
import { sectionAnalysis, jointResiduals } from '../api/_trussVerify.js'
import { checkTruss } from '../api/_trussCheck.js'

const spec = { type: 'structure', points: { A: [0, 0], B: [4, 0], C: [2, 4], D: [6, 4], E: [8, 0] }, members: 'AB BE AC AD BD CE CD'.split(' ').map((m) => [...m]), supports: [['A', 'pin'], ['E', 'roller']], loads: [['C', 0, -30], ['D', 0, -20]] }
const solved = solveTruss(spec)
const question = 'Truss A(0,0), B(4,0), C(2,4), D(6,4), E(8,0). Loads 30 kN at C and 20 kN at D. Area 400 mm2. Find the stress in each member, verify by the method of sections. Allowable tensile stress 150 MPa.'
const reply = '```diagram\n' + JSON.stringify(spec) + '\n```'

describe('truss verification', () => {
  it('re-solves cut members from the forces on one part only', () => {
    const [s] = sectionAnalysis(spec, solved)
    expect(s.unknowns.map((u) => u.name).sort()).toEqual(['AB', 'BD', 'CE'])
    expect(s.unknowns.every((u) => u.agrees)).toBe(true)
  })
  it('notices a wrong joint force', () => {
    const wrong = { ...solved, members: solved.members.map((m) => (m.name === 'CE' ? { ...m, force: -10 } : m)) }
    expect(sectionAnalysis(spec, wrong)[0].unknowns.find((u) => u.name === 'CE').agrees).toBe(false)
    expect(jointResiduals(spec, wrong).some((r) => !r.ok)).toBe(true)
  })
  it('balances all five joints', () => {
    expect(jointResiduals(spec, solved).map((r) => r.ok)).toEqual([true, true, true, true, true])
  })
  it('reports both highest stresses and does not judge compression from a tensile limit', () => {
    const { text } = checkTruss(reply, question)
    expect(text).toContain('**Highest absolute stress:** 101.41 MPa in CE (compression).')
    expect(text).toContain('**Highest tensile stress:** 84.38 MPa in AB, BE (tension).')
    expect(text).toContain('**Compression:** safety cannot be judged')
    expect(text).toContain('Balance of every joint')
  })
  it('judges both limits when both are given', () => {
    const { text } = checkTruss(reply, question.replace('150 MPa.', '150 MPa and allowable compressive stress 100 MPa.'))
    expect(text).toContain('**Compression:** CE exceeds the 100 MPa limit.')
    expect(text).toContain('within the 150 MPa limit')
  })
})
