// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest'
import { solveTruss, renderDiagram } from '../src/diagrams.js'
import { noteFor, needsSecondCheck, secondCheckModels, secondCheck, secondCheckProviders, NOTES } from '../api/_secondCheck.js'
import { checkTruss } from '../api/_trussCheck.js'
import { auditArithmetic, arithmeticNote } from '../api/_mathGuard.js'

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
  it('keeps labels for crossing members from landing on the same spot', () => {
    const cross = {
      type: 'structure',
      points: { A: [0, 0], B: [4, 0], C: [4, 3], D: [0, 3] },
      members: [['A', 'C', 'one'], ['B', 'D', 'two'], ['A', 'B'], ['B', 'C'], ['C', 'D'], ['D', 'A']],
      supports: [['A', 'pin'], ['B', 'roller']],
      loads: [],
    }
    const svg = renderDiagram(cross, palette).svg
    const pos = {}
    for (const m of svg.matchAll(/<text x="([\d.]+)" y="([\d.]+)"[^>]*>(one|two)<\/text>/g)) pos[m[3]] = [m[1], m[2]]
    expect(pos.one).toBeTruthy()
    expect(pos.two).toBeTruthy()
    expect(pos.one).not.toEqual(pos.two)
  })
})

describe('truss gate', () => {
  const block = '```diagram\n' + JSON.stringify(truss) + '\n```'
  const layoutQ = 'A pin-jointed truss has joints A(0,0), B(2,4), C(4,0), D(6,4), E(8,0) in metres and members AB, BC, CD, DE, AC, CE, BD. Pin at A, roller at E, 30 kN down at C and 20 kN down at D. Find every member force.'
  const correctAssignments = 'F_{AB} = -22.36 kN, F_{BC} = 22.36 kN, F_{CD} = 11.18 kN, F_{DE} = -33.54 kN, F_{AC} = 10 kN, F_{CE} = 15 kN, F_{BD} = -20 kN. A_y = 20 kN and E_y = 30 kN.'

  it('keeps AI working only when every member and reaction is explicitly assigned correctly', () => {
    const reply = `Here is the working. ${correctAssignments}\n\n${block}`
    const out = checkTruss(reply, layoutQ)
    expect(out.fixed).toBe(false)
    expect(out.text).toContain('Here is the working')
  })

  it('rejects a reply whose correct numbers merely appear somewhere while assignments are wrong', () => {
    const reply = 'The numbers 22.36, 33.54, 11.18, 10, 15, 20 and 30 all appear in my working. F_{DE} = 10 kN (tension). F_{BC} = 33.54 kN (compression). A_y = 30 kN, E_y = 20 kN.\n\n' + block
    const out = checkTruss(reply, layoutQ)
    expect(out.fixed).toBe(true)
    expect(out.text).toContain('| DE | -33.54 | C |')
    expect(out.text).toContain('## Step 1: Given data')
  })

  it('always code-solves and labels the assumption when the question does not give the layout', () => {
    const reply = `My assumed truss gives ${correctAssignments}\n\n${block}`
    const out = checkTruss(reply, 'Determine the force in every member of a truss with span 8 m and loads of 30 kN and 20 kN.')
    expect(out.fixed).toBe(true)
    expect(out.text).toContain('Assumed layout')
    expect(out.text).toContain('Joints: A(0, 0)')
  })
})

describe('second check', () => {
  it('only runs for real calculation questions', () => {
    const base = { academic: true, tool: 'chat', mode: 'calculative', text: 'loads of 30 and 20 kN', env: { SECOND_CHECK: 'on' } }
    expect(needsSecondCheck(base)).toBe(true)
    expect(needsSecondCheck({ ...base, env: {} })).toBe(false) // off unless switched on
    expect(needsSecondCheck({ ...base, text: 'what is a truss' })).toBe(false)
    expect(needsSecondCheck({ ...base, isContinuation: true })).toBe(false)
    expect(needsSecondCheck({ ...base, deterministicVerified: true })).toBe(false) // code already verified it
  })
  it('never claims Checked unless the verdict is agree', () => {
    expect(noteFor('{"verdict":"agree"}')).toBe(NOTES.agree)
    expect(noteFor('{"verdict":"disagree","differences":"DE differs"}')).toContain('DE differs')
    for (const bad of ['', 'agree', '{"verdict":"unclear"}', '{broken']) expect(noteFor(bad)).toBe(NOTES.none)
  })
  it('blind solve runs off Gemini; Gemini lite is only the safety net', () => {
    expect(secondCheckModels({})).toEqual(['gemini-3.5-flash-lite'])
    const providers = secondCheckProviders({ GROQ_API_KEY: 'k', OPENROUTER_API_KEY: 'k' })
    expect(providers[0]).toMatchObject({ name: 'groq', model: 'openai/gpt-oss-120b' })
    expect(providers.some((p) => p.name === 'gemini')).toBe(false)
    // Unconfigured providers never join the chain.
    expect(secondCheckProviders({})).toEqual([])
  })
  it('arithmetic warnings say what to do in plain words', () => {
    const slips = auditArithmetic('$$2 + 3 = 6$$')
    expect(slips).toHaveLength(1)
    const note = arithmeticNote(slips)
    expect(note).toContain('Check one line')
    expect(note).toContain('works out to 5')
    expect(note).toContain('tap Regenerate for a fresh working')
    expect(arithmeticNote([])).toBe('')
  })
  it('says so when the second solution does not arrive', async () => {
    vi.stubGlobal('fetch', vi.fn())
    expect(await secondCheck({ env: {}, blind: Promise.resolve({ text: '', provider: null }), reply: 'x', ms: 10000 })).toBe(NOTES.none)
    expect(fetch).not.toHaveBeenCalled()
  })
})

describe('impossible truss layouts', () => {
  const bad = {
    type: 'structure',
    points: { A: [0, 0], B: [2, 4], C: [4, 4], D: [6, 4], E: [8, 0] },
    members: [['A', 'B'], ['A', 'C'], ['B', 'C'], ['B', 'D'], ['C', 'D'], ['D', 'E'], ['C', 'E']],
    supports: [['A', 'pin'], ['E', 'roller']],
    loads: [['C', 0, -30], ['D', 0, -20]],
  }
  const reply = 'F_AB = -22.36 kN\n\n```diagram\n' + JSON.stringify(bad) + '\n```\n'
  it('removes the figures when the AI invented the layout', () => {
    const out = checkTruss(reply, 'A truss carries 30 kN at C and 20 kN at D.')
    expect(out.text).toContain('could not solve')
    expect(out.text).not.toContain('22.36')
  })
  it('keeps but flags the answer when the student gave the layout', () => {
    const out = checkTruss(reply, 'Truss AB, BC, CD, DE with 30 kN at C and 20 kN at D.')
    expect(out.kept).toBe(true)
    expect(out.text).toContain('Not checked')
  })
  it('leaves indeterminate questions alone', () => {
    expect(checkTruss(reply, 'A statically indeterminate truss, 30 kN and 20 kN.')).toBeNull()
  })
})
