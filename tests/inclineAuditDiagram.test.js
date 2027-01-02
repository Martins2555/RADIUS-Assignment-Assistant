import { describe, it, expect } from 'vitest'
import { auditArithmetic } from '../api/_mathGuard.js'
import { finalizeDrawings, inclineFrom } from '../src/drawingExtract.js'

// Martins, 2027-01-02 live test: "A 5 kg block slides down a rough incline
// at 25° ... coefficient of kinetic friction is 0.3". The Regenerate answer
// was flagged "sin(25°) = 0.4226 cos(25°) works out to 0.4226" (false: the
// model wrote two equations side by side) and had no diagram.
const QUESTION = 'A 5 kg block slides down a rough incline at 25° to the horizontal. The coefficient of kinetic friction is 0.3. Find the acceleration of the block. Take g = 9.81 m/s².'

describe('auditArithmetic: two equations side by side in one block', () => {
  const correct = [
    String.raw`$$\sin 25^\circ = 0.4226 \cos 25^\circ = 0.9063$$`,
    String.raw`$$\sin(25^\circ) = 0.4226, \cos(25^\circ) = 0.9063$$`,
    String.raw`$$\sin 25^\circ = 0.4226 \quad \cos 25^\circ = 0.9063$$`,
    String.raw`$$a = 9.81(\sin 25^\circ - 0.3\cos 25^\circ) = 9.81(0.4226 - 0.2719) = 1.48$$`,
    // A genuine product must still audit as a product, not two equations.
    String.raw`$$2\sin 30^\circ = 1$$`,
    String.raw`$$y = 2\sin 30^\circ = 1$$`,
  ]
  it('passes correct side-by-side and product working', () => {
    for (const line of correct) expect(auditArithmetic(line), line).toEqual([])
  })
  it('still flags a wrong value in side-by-side working', () => {
    expect(auditArithmetic(String.raw`$$\sin 25^\circ = 0.4226 \cos 25^\circ = 0.5$$`).length).toBeGreaterThan(0)
    expect(auditArithmetic(String.raw`$$\sin 25^\circ = 0.9 \cos 25^\circ = 0.9063$$`).length).toBeGreaterThan(0)
  })
})

describe('incline diagram fallback', () => {
  it('reads angle, mass and mu from the question', () => {
    expect(inclineFrom(QUESTION)).toEqual({ type: 'incline', angle: 25, mass: 5, mu: 0.3 })
  })
  it('adds the diagram when rules were sent but the model drew nothing', () => {
    const fin = finalizeDrawings('The acceleration is $1.48\\ \\text{m/s}^2$.', { question: QUESTION, tool: 'chat', diagramExpected: true })
    expect(fin.drawn).toBe(1)
    expect(fin.text).toContain('```diagram')
    expect(fin.text).toContain('"type":"incline"')
    expect(fin.text).toContain('"angle":25')
  })
  it('does not add a diagram when none was expected', () => {
    const fin = finalizeDrawings('The acceleration is $1.48\\ \\text{m/s}^2$.', { question: QUESTION, tool: 'chat' })
    expect(fin.drawn).toBe(0)
    expect(fin.text).not.toContain('```diagram')
  })
  it('leaves pulley and free-body questions to the model', () => {
    expect(inclineFrom('A 5 kg mass on a 25° incline is connected over a pulley to a hanging 3 kg mass.')).toBeNull()
    expect(inclineFrom('Draw the free body diagram for a block on a 25° incline.')).toBeNull()
  })
  it('keeps a diagram the model did draw', () => {
    const reply = 'Working.\n\n```diagram\n{"type":"incline","angle":25,"mass":5,"mu":0.3}\n```\n\nFinal Answer: $1.48$ m/s²'
    const fin = finalizeDrawings(reply, { question: QUESTION, tool: 'chat', diagramExpected: true })
    expect(fin.drawn).toBe(1)
    expect(fin.text.match(/```diagram/g)).toHaveLength(1)
  })
})
