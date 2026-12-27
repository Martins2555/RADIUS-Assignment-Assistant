// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest'
import { solveTruss, renderDiagram } from '../src/diagrams.js'
import { noteFor, needsSecondCheck, secondCheck, NOTES } from '../api/_secondCheck.js'

const truss = {
  type: 'structure', solve: true,
  points: { A: [0, 0], B: [2, 4], C: [4, 0], D: [6, 4], E: [8, 0] },
  members: [['A', 'B'], ['B', 'C'], ['C', 'D'], ['D', 'E'], ['A', 'C'], ['C', 'E'], ['B', 'D']],
  supports: [['A', 'pin'], ['E', 'roller']],
  loads: [['C', 0, -30, '30 kN'], ['D', 0, -20, '20 kN']],
}
const palette = { text: '#111', sub: '#777', accent: '#d33', bg: '#fff' }

describe('exact truss drawing', () => {
  it('works out the forces for the uploaded question', () => {
    const r = solveTruss(truss)
    const f = Object.fromEntries(r.members.map((m) => [m.name, +m.force.toFixed(2)]))
    expect(f).toEqual({ AB: -22.36, BC: 22.36, CD: 11.18, DE: -33.54, AC: 10, CE: 15, BD: -20 })
    expect(r.reactions.map((x) => +x.value.toFixed(2))).toEqual([0, 20, 30])
  })
  it('draws them, and refuses a truss it cannot solve', () => {
    const svg = JSON.stringify(renderDiagram(truss, palette))
    for (const s of ['33.5 C', '22.4 T', 'Ey = 30']) expect(svg).toContain(s)
    expect(() => renderDiagram({ ...truss, members: truss.members.slice(1) }, palette)).toThrow()
  })
})

describe('second check', () => {
  it('only runs for real calculation questions', () => {
    const base = { academic: true, tool: 'chat', mode: 'calculative', text: 'loads of 30 and 20 kN', env: { SECOND_CHECK: 'on' } }
    expect(needsSecondCheck(base)).toBe(true)
    expect(needsSecondCheck({ ...base, env: {} })).toBe(false) // off unless switched on
    expect(needsSecondCheck({ ...base, text: 'what is a truss' })).toBe(false)
    expect(needsSecondCheck({ ...base, isContinuation: true })).toBe(false)
  })
  it('never claims Checked unless the verdict is agree', () => {
    expect(noteFor('{"verdict":"agree"}')).toBe(NOTES.agree)
    expect(noteFor('{"verdict":"disagree","differences":"DE differs"}')).toContain('DE differs')
    for (const bad of ['', 'agree', '{"verdict":"unclear"}', '{broken']) expect(noteFor(bad)).toBe(NOTES.none)
  })
  it('says so when the second solution does not arrive', async () => {
    vi.stubGlobal('fetch', vi.fn())
    expect(await secondCheck({ key: 'k', model: 'm', blind: Promise.resolve(''), reply: 'x', ms: 10000 })).toBe(NOTES.none)
    expect(fetch).not.toHaveBeenCalled()
  })
})
