import { describe, it, expect } from 'vitest'
import { parseSystemQuestion, checkOdeSystem, verifySystemRows } from '../api/_odeSystemCheck.js'
import { checkOde } from '../api/_odeCheck.js'

// Generalisation milestone: second-order ODEs (reduced to a system), coupled
// systems, nonlinear equations with no elementary closed form, and stiff
// equations whose explicit steps must be flagged as unstable — never
// dressed up with a fabricated exact solution.

const near = (a, b, tol = 1e-8) => expect(Math.abs(a - b)).toBeLessThanOrEqual(tol)

describe('second-order ODEs via reduction to a system', () => {
  it('harmonic oscillator y\'\' = -y matches sin/cos, RK4 far closer than Euler', () => {
    const q = "y'' = -y, y(0)=0, y'(0)=1, 0 <= t <= 2, Euler, Heun, RK4, h=0.25"
    const p = parseSystemQuestion(q)
    expect(p.kind).toBe('second')
    expect(p.s0).toEqual([0, 1])
    const out = checkOdeSystem(q)
    expect(out.flagged).toBe(false)
    expect(out.result.failures).toEqual([])
    const rk4 = out.result.byMethod.rk4.at(-1).sNext
    near(rk4[0], Math.sin(2), 1e-4)
    near(rk4[1], Math.cos(2), 1e-4)
    const euler = out.result.byMethod.euler.at(-1).sNext
    expect(Math.abs(euler[0] - Math.sin(2))).toBeGreaterThan(Math.abs(rk4[0] - Math.sin(2)) * 10)
    expect(out.text).toContain('## Conversion to a First-Order System')
    // Linear constant-coefficient second-order equations now show their
    // verified closed form (y'' = -y -> sin(t)) and exact step-point values.
    expect(out.text).toContain('Closed forms')
    expect(out.text).toContain('\\sin(t)')
    expect(out.text).toContain('## Numerical and Exact Comparison')
    expect(out.text).toContain('0.90931') // boxed RK4 y(2)
  })

  it('damped oscillator with a y\' term matches the analytic reference', () => {
    // y'' = -y' - 4y, y(0)=1, y'(0)=0. Exact: e^{-t/2}[cos(wt) + sin(wt)/(2w)], w = sqrt(15)/2.
    const q = "y'' = -y' - 4y, y(0)=1, y'(0)=0, 0 <= t <= 2, RK4, h=0.1"
    const out = checkOdeSystem(q)
    expect(out.flagged).toBe(false)
    const w = Math.sqrt(15) / 2
    const exactY = Math.exp(-1) * (Math.cos(2 * w) + Math.sin(2 * w) / (2 * w))
    near(out.result.byMethod.rk4.at(-1).sNext[0], exactY, 0.002)
  })

  it('accepts d2y/dt2 and d^2y/dt^2 writings and dy/dt(0) velocity conditions', () => {
    expect(parseSystemQuestion("d2y/dt2 = -y, y(0)=0, y'(0)=1, 0 <= t <= 2, RK4, h=0.25")?.kind).toBe('second')
    const p = parseSystemQuestion("d^2y/dt^2 = -y' - y, y(0)=1, dy/dt(0)=0, 0 <= t <= 1, RK4, h=0.25")
    expect(p?.kind).toBe('second')
    expect(p.s0).toEqual([1, 0])
    expect(checkOdeSystem("d^2y/dt^2 = -y' - y, y(0)=1, dy/dt(0)=0, 0 <= t <= 1, RK4, h=0.25").flagged).toBe(false)
  })

  it('declines a second-order question missing the velocity initial condition', () => {
    expect(parseSystemQuestion("y'' = -y, y(0)=1, 0 <= t <= 2, RK4, h=0.5")).toBeNull()
    expect(parseSystemQuestion("y'' = -y, y(0)=0, y'(0)=1, 0 <= t <= 2, RK4")).toBeNull() // no step size
  })
})

describe('coupled first-order systems', () => {
  it('rotation system matches cos/-sin with verified stages', () => {
    const q = 'dy/dt = z, dz/dt = -y, y(0)=1, z(0)=0, 0 <= t <= 2, Euler, Heun, RK4, h=0.25'
    const p = parseSystemQuestion(q)
    expect(p.kind).toBe('coupled')
    expect(p.rhsStrs).toEqual(['z', '-y'])
    const out = checkOdeSystem(q)
    expect(out.flagged).toBe(false)
    expect(out.result.failures).toEqual([])
    expect(verifySystemRows(p, 'rk4', out.result.byMethod.rk4)).toEqual([])
    const end = out.result.byMethod.rk4.at(-1).sNext
    near(end[0], Math.cos(2), 1e-4)
    near(end[1], -Math.sin(2), 1e-4)
    expect(out.text).toContain('No closed-form analytical solution is available') // coupled: not claimed
    const graph = JSON.parse(out.text.match(/```graph\n([\s\S]*?)\n```/)[1])
    for (const s of graph.series) expect(s.line).toBe(true)
  })

  it('accepts prime-form coupled systems', () => {
    const q = "y' = z; z' = -y; y(0)=1; z(0)=0; 0 <= t <= 2; RK4, h=0.25"
    const p = parseSystemQuestion(q)
    expect(p?.kind).toBe('coupled')
    const out = checkOdeSystem(q)
    near(out.result.byMethod.rk4.at(-1).sNext[0], Math.cos(2), 1e-4)
  })

  it('decoupled linear pair may show exact solutions, verified per variable', () => {
    const q = 'dy/dt = y, dz/dt = -z, y(0)=2, z(0)=3, 0 <= t <= 1, RK4, h=0.5'
    const out = checkOdeSystem(q)
    expect(out.flagged).toBe(false)
    expect(out.result.exactFns[0]).toBeTruthy()
    expect(out.result.exactFns[1]).toBeTruthy()
    near(out.result.byMethod.rk4.at(-1).sNext[0], 2 * Math.E, 0.005)
    near(out.result.byMethod.rk4.at(-1).sNext[1], 3 / Math.E, 0.005)
    expect(out.text).toContain('Numerical and Exact Comparison')
    expect(out.text).toContain('## Error Analysis')
  })

  it('nonlinear coupled system integrates without any exact claim', () => {
    const q = 'dy/dt = y - y*z, dz/dt = y*z - z, y(0)=1.5, z(0)=0.5, 0 <= t <= 1, RK4, h=0.25'
    const out = checkOdeSystem(q)
    expect(out.flagged).toBe(false)
    expect(out.result.failures).toEqual([])
    expect(out.result.exactFns).toEqual([null, null])
    expect(out.text).toContain('No closed-form analytical solution is available')
  })

  it('convergence study on a coupled system approaches fourth order', () => {
    const q = 'dy/dt = z, dz/dt = -y, y(0)=1, z(0)=0, 0 <= t <= 2, RK4, h=0.5, h=0.25, h=0.125, study convergence'
    const out = checkOdeSystem(q)
    expect(out.flagged).toBe(false)
    const runs = out.result.convergence.runs
    expect(runs[0].error).toBeGreaterThan(runs[1].error)
    expect(runs[1].error).toBeGreaterThan(runs[2].error)
    expect(runs[1].order).toBeGreaterThan(3.5)
  })

  it('declines three-variable systems and systems missing an initial condition', () => {
    expect(parseSystemQuestion('dy/dt = y, dz/dt = z, dw/dt = w, y(0)=1, z(0)=1, w(0)=1, RK4, h=0.5 up to t=1')).toBeNull()
    expect(parseSystemQuestion('dy/dt = z, dz/dt = -y, y(0)=1, 0 <= t <= 2, RK4, h=0.25')).toBeNull()
  })

  it('a stiff coupled system that overflows fails safe with a diagnosis, not numbers', () => {
    const q = 'dy/dt = -10000y + z, dz/dt = y - z, y(0)=1, z(0)=1, 0 <= t <= 30, RK4, h=0.5'
    const out = checkOdeSystem(q)
    expect(out.flagged).toBe(true)
    expect(out.text).toContain('could not be completed')
    expect(out.text).toContain('Stability is not accuracy')
  })
})

describe('nonlinear and stiff scalar equations (scalar engine)', () => {
  it('y\' = y^2 - t integrates numerically with no fabricated closed form', () => {
    const q = "y' = y^2 - t, y(0)=0.5, 0 <= t <= 1, RK4, h=0.25"
    const out = checkOde(q)
    expect(out).toBeTruthy()
    expect(out.flagged).toBe(false)
    expect(out.result.failures).toEqual([])
    expect(out.text).toContain('No closed-form analytical solution is available')
    expect(out.text).not.toContain('The closed form is')
    const fine = checkOde("y' = y^2 - t, y(0)=0.5, 0 <= t <= 1, RK4, h=0.01")
    near(out.result.byMethod.rk4.at(-1).yNext, fine.result.byMethod.rk4.at(-1).yNext, 0.002)
  })

  it('stiff decay at too large h is flagged unstable, with limits stated', () => {
    const out = checkOde('dy/dt = -10y, y(0)=1, 0 <= t <= 2, Euler, RK4, h=0.5')
    expect(out.flagged).toBe(true)
    expect(out.text).toContain('## Stability Warning')
    expect(out.text).toContain('Stability is not accuracy')
    expect(out.text).toContain('0.278529') // RK4 limit 2.785293/10
    expect(out.text).not.toContain('## Final Answer')
  })

  it('singular equation fails safe deterministically instead of declining to the AI', () => {
    const out = checkOde('dy/dt = 1/t, y(0)=0.5, 0 <= t <= 2, RK4, h=0.5')
    expect(out.flagged).toBe(true)
    expect(out.text).toContain('could not be completed')
  })
})

// --- Critical bug report regression: y'' + 4y = 8cos(2t), y(0)=0, y'(0)=0 ---
// Standard-form second-order equations must parse, solve by coupled RK4 with
// shared stage times, and show the exact resonance solution 2t·sin(2t).
describe('standard-form second-order (bug report regression)', () => {
  const REPORT_Q = "y'' + 4y = 8cos(2t), y(0)=0, y'(0)=0, 0 <= t <= 1, Euler, Heun, RK4, h=0.1"

  it('parses standard form by rearranging to y\'\' = ...', () => {
    const p = parseSystemQuestion(REPORT_Q)
    expect(p).not.toBeNull()
    expect(p.kind).toBe('second')
    expect(p.displayEq).toContain("y'' + 4y = 8cos(2t)")
    expect(p.secondLinear.B).toBeCloseTo(0, 9)
    expect(p.secondLinear.Cc).toBeCloseTo(4, 9)
  })

  it('first RK4 step: stage slopes use cos(2t) at the shared stage time', () => {
    const out = checkOdeSystem(REPORT_Q)
    const r0 = out.result.byMethod.rk4[0]
    expect(r0.k1[0]).toBeCloseTo(0, 9)
    expect(r0.k1[1]).toBeCloseTo(8, 9)
    // stage 2 forcing at t=0.05 -> cos(0.1), not cos(0.05)
    expect(r0.k2[0]).toBeCloseTo(0.4, 6)
    expect(r0.k2[1]).toBeCloseTo(7.96003333, 5)
    expect(r0.k3[0]).toBeCloseTo(0.39800167, 5)
    expect(r0.k3[1]).toBeCloseTo(7.88003333, 5)
    expect(r0.k4[0]).toBeCloseTo(0.78800333, 5)
    expect(r0.k4[1]).toBeCloseTo(7.68133, 4)
    expect(r0.sNext[0]).toBeCloseTo(0.03973344, 6)
    expect(r0.sNext[1]).toBeCloseTo(0.78935775, 6)
  })

  it('exact resonance solution y = 2t sin(2t) and RK4 endpoint match the report', () => {
    const out = checkOdeSystem(REPORT_Q)
    const [ey, ev] = out.result.exactFns
    expect(ey(1)).toBeCloseTo(1.81859485, 6)
    expect(ev(1)).toBeCloseTo(0.15400751, 6)
    expect(ey(0.1)).toBeCloseTo(0.03973387, 6)
    const end = out.result.byMethod.rk4.at(-1).sNext
    expect(end[0]).toBeCloseTo(1.81853972, 6)
    expect(end[1]).toBeCloseTo(0.15411198, 6)
    expect(out.result.failures).toEqual([])
  })

  it('answer text shows the closed form and correct exact values, never the wrong ones', () => {
    const out = checkOdeSystem(REPORT_Q)
    expect(out.text).toContain('Closed forms')
    expect(out.text).toContain('sin(2')
    expect(out.text).toContain('1.81859485')
    expect(out.text).toContain('0.15400751')
    expect(out.text).not.toContain('2.62770')
    expect(out.text).not.toContain('-0.78222')
  })

  it('convergence errors come from full precision and give fourth order', () => {
    const q = "y'' + 4y = 8cos(2t), y(0)=0, y'(0)=0, 0 <= t <= 1, RK4, h=0.1, h=0.05, h=0.025, study convergence"
    const out = checkOdeSystem(q)
    const runs = out.result.convergence.runs
    expect(runs[0].error).toBeCloseTo(0.00010447, 7)
    expect(runs[1].error).toBeCloseTo(0.00000718, 7)
    expect(runs[2].error).toBeCloseTo(0.00000047, 7)
    expect(runs[1].order).toBeGreaterThan(3.5)
    expect(runs[2].order).toBeGreaterThan(3.5)
  })

  it('rearranged variants parse to the same system', () => {
    for (const q of [
      "4y + y'' = 8cos(2t), y(0)=0, y'(0)=0, 0 <= t <= 1, RK4, h=0.1",
      "2y'' + 8y = 16cos(2t), y(0)=0, y'(0)=0, 0 <= t <= 1, RK4, h=0.1",
      "y'' = 8cos(2t) - 4y, y(0)=0, y'(0)=0, 0 <= t <= 1, RK4, h=0.1",
      "d^2y/dt^2 + 4y = 8cos(2t), y(0)=0, y'(0)=0, 0 <= t <= 1, RK4, h=0.1",
    ]) {
      const out = checkOdeSystem(q)
      expect(out, q).not.toBeNull()
      const end = out.result.byMethod.rk4.at(-1).sNext
      expect(end[0]).toBeCloseTo(1.81853972, 5)
      expect(end[1]).toBeCloseTo(0.15411198, 5)
    }
  })

  it('exact closed forms for damped families, with parenthesised polynomials', () => {
    const out1 = checkOdeSystem("y'' + 2y' + y = e^t, y(0)=1, y'(0)=0, 0 <= t <= 1, RK4, h=0.1")
    expect(out1.result.exactFns[0](1)).toBeCloseTo(1.13941976, 6)
    expect(out1.text).toContain('(0.5')
    expect(out1.text).toContain(') e^{-t}')
    const out2 = checkOdeSystem("y'' + 2y' + y = e^(-t), y(0)=1, y'(0)=0, 0 <= t <= 1, RK4, h=0.1")
    expect(out2.result.exactFns[0](1)).toBeCloseTo(0.91969860, 6)
  })

  it('declines an equation nonlinear in the acceleration', () => {
    expect(parseSystemQuestion("y''^2 + y = t, y(0)=0, y'(0)=0, 0 <= t <= 1, RK4, h=0.1")).toBeNull()
  })
})

// --- Production PDF regression (2026-12-29): the report question arrived
// typed in LaTeX (\cos, \frac{d^2y}{dt^2}) and the parser declined it, so
// the AI fabricated stages/tables while claiming verification. The same
// equation in the phrasings students actually type must solve by code.
describe('LaTeX and typed variants of the report equation', () => {
  const LATEX_QS = [
    String.raw`y''+4y=8\cos(2t), y(0)=0, y'(0)=0, h=0.1, RK4, 0 <= t <= 1`,
    String.raw`Solve y'' + 4y = 8\cos(2t) with y(0) = 0 and y'(0) = 0 using RK4 with step size h = 0.1 on [0, 1]. Show the stages, error table and a convergence study.`,
    String.raw`$\frac{d^2y}{dt^2} + 4y = 8\cos(2t)$, $y(0)=0$, $y'(0)=0$, RK4, $h=0.1$, $0 \le t \le 1$`,
    String.raw`\frac{d^{2}y}{d t^{2}} + 4y = 8\cos(2t), y(0)=0, y'(0)=0, RK4, h=0.1, 0 <= t <= 1`,
    "y'' + 4y = 8cos2t, y(0)=0, y'(0)=0, RK4, h=0.1, 0 <= t <= 1",
  ]
  for (const q of LATEX_QS) {
    it(`solves: ${q.slice(0, 44)}`, () => {
      const out = checkOdeSystem(q)
      expect(out, q).not.toBeNull()
      expect(out.result.failures).toEqual([])
      const end = out.result.byMethod.rk4.at(-1).sNext
      expect(end[0]).toBeCloseTo(1.81853972, 5)
      expect(end[1]).toBeCloseTo(0.15411198, 5)
      expect(out.result.exactFns[0](1)).toBeCloseTo(1.81859485, 6)
      expect(out.result.exactFns[1](1)).toBeCloseTo(0.15400751, 6)
      // values the fabricated PDF showed must never appear
      expect(out.text).not.toContain('2.860038')
      expect(out.text).not.toContain('2.361173')
      expect(out.text).not.toContain('0.787687')
    })
  }

  it('convergence shows fourth order for the sentence phrasing', () => {
    const out = checkOdeSystem(LATEX_QS[1])
    const runs = out.result.convergence.runs
    expect(runs.length).toBeGreaterThanOrEqual(3)
    for (const r of runs.slice(1)) expect(r.order).toBeGreaterThan(3.5)
  })

  it('generalises: different coefficients and forcing (not hardcoded)', () => {
    // y'' + 5y' + 6y = 12 e^{2t}, y(0)=y'(0)=0
    // exact: -3e^{-2t} + 2.4e^{-3t} + 0.6e^{2t}
    const out = checkOdeSystem("y'' + 5y' + 6y = 12e^{2t}, y(0)=0, y'(0)=0, 0 <= t <= 1, RK4, h=0.1")
    expect(out).not.toBeNull()
    const exact1 = -3 * Math.exp(-2) + 2.4 * Math.exp(-3) + 0.6 * Math.exp(2)
    expect(out.result.exactFns[0](1)).toBeCloseTo(exact1, 6)
    const end = out.result.byMethod.rk4.at(-1).sNext
    expect(Math.abs(end[0] - exact1)).toBeLessThan(1e-3)
    expect(out.result.failures).toEqual([])
  })

  it('braced-exponent forcing e^{-t} solves with its resonance exact value', () => {
    const out = checkOdeSystem("y'' + 2y' + y = e^{-t}, y(0)=1, y'(0)=0, RK4, h=0.1, 0 <= t <= 1")
    expect(out).not.toBeNull()
    expect(out.result.exactFns[0](1)).toBeCloseTo(2.5 * Math.exp(-1), 6)
  })

  it('ambiguous cos t^2 (no parens) declines safely instead of guessing', () => {
    expect(parseSystemQuestion("y'' + 4y = 8cos t^2, y(0)=0, y'(0)=0, RK4, h=0.1, 0 <= t <= 1")).toBeNull()
  })
})

// --- RK4 stage breakdown & method-aware wording (2026-12-29) ---
describe('full RK4 stage breakdown, no stray Heun wording', () => {
  it('RK4-only second-order answer shows every stage pair and never mentions Heun', () => {
    const out = checkOdeSystem(String.raw`y''+4y=8\cos(2t), y(0)=0, y'(0)=0, h=0.1, RK4, 0 <= t <= 1`)
    expect(out.text).toContain('k₁(y)')
    expect(out.text).toContain('k₄(y')
    // step 1: k1=(0,8), k2=(0.4, 7.96003332), k3=(0.39800167, 7.88003332), k4=(0.78800333, 7.68133196)
    expect(out.text).toContain('**Stages and values for y:**')
    expect(out.text).toContain("**Stages and values for y':**")
    expect(out.text).not.toContain("k₁(y) | k₁(y')")
    expect(out.text).toContain('| 0.40000000 | 0.39800167 | 0.78800333 |') // y-table step 1 slopes
    expect(out.text).toContain('| 8.00000000 | 7.96003332 | 7.88003332 | 7.68133196 |') // y'-table step 1 slopes
    // stage states for step 1 still documented
    expect(out.text).toContain('First iteration in full')
    expect(out.text).toContain("k_{2,2} = w' =")
    expect(out.text).toContain('= 7.96003332$')
    expect(out.text).not.toContain('Heun')
    expect(out.text).not.toContain('recomputed independently')
    expect(out.text).not.toContain('Checked by code')
  })

  it('all-methods answer ends with the final answer and carries no verification footer', () => {
    const out = checkOdeSystem("y'' + 4y = 8cos(2t), y(0)=0, y'(0)=0, 0 <= t <= 1, Euler, Heun, RK4, h=0.1")
    expect(out.text).toContain('## Final Answer')
    expect(out.text).not.toContain('each Euler slope')
    expect(out.text).not.toContain('each Heun predictor/corrector')
    expect(out.text).not.toContain('recomputed independently')
    expect(out.text).not.toContain('Checked by code')
    expect(out.text).not.toContain('computed by code')
  })

  it('coupled RK4-only answer also stays Heun-free', () => {
    const out = checkOdeSystem('dy/dt = z, dz/dt = -y, y(0)=1, z(0)=0, 0 <= t <= 2, RK4, h=0.25')
    expect(out.text).not.toContain('Heun')
    expect(out.text).toContain('k₂(z)')
  })
})

// --- Trial (12) follow-up: explicit first iteration, per-variable graphs,
// and a different second-order equation as a generality regression ---
describe('first-iteration block, split graphs, new-equation regression', () => {
  const NEW_Q = String.raw`y''+3y'+2y=5e^{-t}, y(0)=1, y'(0)=0, 0 <= t <= 1, RK4, h=0.1, h=0.05, h=0.025, study convergence`

  it('shows the complete first iteration in k_{i,j} notation for both variables', () => {
    const out = checkOdeSystem(NEW_Q)
    expect(out.text).toContain('First iteration in full')
    expect(out.text).toContain('$k_{1,1} = w = 0.00000000$')
    expect(out.text).toContain("k_{1,2} = w' = 5 e^{-0}")
    expect(out.text).toContain('$k_{2,1} = w = 0.15000000$')
    expect(out.text).toContain("k_{2,2} = w' = 5 e^{-0.05} - 3(0.15000000) - 2(1.00000000)")
    expect(out.text).toContain('= 2.30614712$')
    expect(out.text).toContain('$k_{4,1} = w = 0.23952251$')
    expect(out.text).toContain("k_{4,2} = w' = 5 e^{-0.1}")
    expect(out.text).toContain('= 1.78255810$')
    expect(out.text).not.toContain('Heun')
  })

  it('y\'\'+3y\'+2y=5e^{-t}: exact solution matches the independently derived analytic one', () => {
    // Analytic: y(t) = (5t - 3)e^{-t} + 4e^{-2t}; y'(t) = (8 - 5t)e^{-t} - 8e^{-2t}
    const out = checkOdeSystem(NEW_Q)
    expect(out.result.failures).toEqual([])
    expect(out.result.exactFns[0](1)).toBeCloseTo(2 * Math.exp(-1) + 4 * Math.exp(-2), 9)
    expect(out.result.exactFns[1](1)).toBeCloseTo(3 * Math.exp(-1) - 8 * Math.exp(-2), 9)
    expect(out.text).toContain('(5 t - 3) e^{-t}')
    expect(out.text).not.toContain('-(5 t + 3)')
    const end = out.result.byMethod.rk4.at(-1).sNext
    expect(end[0]).toBeCloseTo(1.27710002, 4)
    expect(Math.abs(end[0] - out.result.exactFns[0](1))).toBeLessThan(1e-4)
    expect(Math.abs(end[1] - out.result.exactFns[1](1))).toBeLessThan(1e-4)
  })

  it('convergence on the new equation demonstrates fourth order', () => {
    const out = checkOdeSystem(NEW_Q)
    const runs = out.result.convergence.runs
    expect(runs.map((r) => r.h)).toEqual([0.1, 0.05, 0.025])
    for (const r of runs.slice(1)) expect(r.order).toBeGreaterThan(3.5)
    expect(runs[1].error).toBeLessThan(runs[0].error / 10)
    expect(runs[2].error).toBeLessThan(runs[1].error / 10)
  })

  it('separate per-variable graphs plus the error graph, accurate heading', () => {
    const out = checkOdeSystem(NEW_Q)
    expect(out.text).toContain('## Exact and RK4 numerical solution comparison')
    expect(out.text).not.toContain('compared across methods')
    const blocks = [...out.text.matchAll(/```graph\n([\s\S]*?)\n```/g)].map((m) => JSON.parse(m[1]))
    expect(blocks.length).toBe(3)
    expect(blocks[0].ylabel).toBe('y')
    expect(blocks[1].ylabel).toBe("y'")
    expect(blocks[0].series.map((s) => s.name)).toEqual(['y exact', 'y RK4'])
    expect(blocks[1].series.map((s) => s.name)).toEqual(["y' exact", "y' RK4"])
    expect(blocks[2].title).toContain('max error (over all steps) against step size')
    expect(blocks[2].logx).toBe(true)
    expect(blocks[2].logy).toBe(true)
    const errAt01 = blocks[2].series[0].points.find(([x]) => x === 0.1)
    expect(errAt01[1]).toBeCloseTo(2.5398e-5, 7)
    // graph data agrees with the verified exact endpoint
    const yExact = blocks[0].series[0].points.at(-1)[1]
    expect(yExact).toBeCloseTo(2 * Math.exp(-1) + 4 * Math.exp(-2), 6)
  })
})

// --- Problem identity + method-less default (trial 14 follow-up) ---
describe('problem ID and method-less RK4 default', () => {
  const NEW_Q = String.raw`y''+3y'+2y=5e^{-t}, y(0)=1, y'(0)=0, 0 <= t <= 1, RK4, h=0.1`
  const OLD_Q = "y''+4y=8cos(2t), y(0)=0, y'(0)=0, 0 <= t <= 1, RK4, h=0.1"

  it('same extracted problem always gets the same ID; different problems differ', () => {
    const a = parseSystemQuestion(NEW_Q)
    const b = parseSystemQuestion(NEW_Q)
    const c = parseSystemQuestion(OLD_Q)
    expect(a.problemId).toMatch(/^[0-9a-f]{8}$/)
    expect(a.problemId).toBe(b.problemId)
    expect(a.problemId).not.toBe(c.problemId)
  })

  it('the problem ID stays internal and out of the student answer', () => {
    const out = checkOdeSystem(NEW_Q)
    expect(out.result.problemId).toBe(parseSystemQuestion(NEW_Q).problemId)
    expect(out.text).not.toContain('Problem ID')
    expect(out.text).not.toContain('extracted from your latest message')
    expect(out.text.startsWith('## Given')).toBe(true)
  })

  it('a question naming no method defaults to RK4 when equation+ICs+interval+h are present', () => {
    const out = checkOdeSystem(String.raw`y''+3y'+2y=5e^{-t}, y(0)=1, y'(0)=0, 0 <= t <= 1, h=0.1`)
    expect(out).not.toBeNull()
    expect(out.result.p.methods).toEqual(['rk4'])
    expect(out.result.exactFns[0](1)).toBeCloseTo(2 * Math.exp(-1) + 4 * Math.exp(-2), 9)
    expect(out.text).not.toContain('Heun')
  })
})

// --- Trial (15): reference-value lines (y'(1)=...) must not reject the ---
// --- problem; the velocity IC is the pair at t0.                       ---
describe('reference values elsewhere in the text do not poison IC extraction', () => {
  const TRIAL15_SHAPE = [
    'Solve the following second-order non-homogeneous ordinary differential equation using the classical fourth-order Runge-Kutta method (RK4).',
    '',
    'Given', '', '[', String.raw`y''+3y'+2y=5e^{-t}`, ']', '',
    'Initial conditions:', '', '[', String.raw`y(0)=1,\qquad y'(0)=0`, ']', '',
    'Integration interval:', '', '[', String.raw`0\leq t\leq1`, ']', '',
    'Step size:', '', '[', 'h=0.1', ']', '',
    'Requirements', '',
    '3. Solve the coupled system using classical RK4 with (h=0.1).', '',
    '8. Perform a convergence study using:', '',
    '[', String.raw`h=0.1,\qquad h=0.05,\qquad h=0.025`, ']', '',
    'Expected analytical reference', '',
    '[', String.raw`\boxed{y(t)=-3e^{-t}+4e^{-2t}+5te^{-t}}`, ']', '',
    '[', String.raw`\boxed{y'(t)=8e^{-t}-8e^{-2t}-5te^{-t}}`, ']', '',
    'At (t=1), the exact reference values are:', '',
    '[', 'y(1)=1.2771000153', ']', '',
    '[', "y'(1)=0.0209560576", ']', '',
  ].join('\n')

  it('the trial-15 shaped text solves deterministically with the reference values', () => {
    const out = checkOdeSystem(TRIAL15_SHAPE)
    expect(out).not.toBeNull()
    expect(out.result.failures).toEqual([])
    expect(out.result.p.s0).toEqual([1, 0])
    expect(out.result.exactFns[0](1)).toBeCloseTo(1.2771000153, 9)
    expect(out.result.exactFns[1](1)).toBeCloseTo(0.0209560576, 9)
    const end = out.result.byMethod.rk4.at(-1).sNext
    expect(end[0]).toBeCloseTo(1.2771057548, 9)
    expect(end[1]).toBeCloseTo(0.0209429016, 9)
    // same extracted problem as the clean one-liner => same problem ID
    expect(out.result.problemId).toBe(parseSystemQuestion("y''+3y'+2y=5e^{-t}, y(0)=1, y'(0)=0, 0 <= t <= 1, RK4, h=0.1").problemId)
  })

  it('first iteration matches the independently calculated stages', () => {
    const out = checkOdeSystem(TRIAL15_SHAPE)
    const r0 = out.result.byMethod.rk4[0]
    expect(r0.k1[0]).toBeCloseTo(0, 9)
    expect(r0.k1[1]).toBeCloseTo(3, 9)
    expect(r0.k2[0]).toBeCloseTo(0.15, 9)
    expect(r0.k2[1]).toBeCloseTo(2.30614712, 7)
    expect(r0.k3[0]).toBeCloseTo(0.11530736, 7)
    expect(r0.k3[1]).toBeCloseTo(2.39522505, 7)
    expect(r0.k4[0]).toBeCloseTo(0.23952251, 7)
    expect(r0.k4[1]).toBeCloseTo(1.78255810, 7)
    expect(r0.sNext[0]).toBeCloseTo(1.01283562, 7)
    expect(r0.sNext[1]).toBeCloseTo(0.23642171, 7)
    const runs = out.result.convergence.runs
    expect(runs[1].order).toBeGreaterThan(3.5)
    expect(runs[2].order).toBeGreaterThan(3.5)
  })

  it('two different velocity values claimed AT t0 still decline (ambiguous)', () => {
    expect(parseSystemQuestion("y''+3y'+2y=5e^{-t}, y(0)=1, y'(0)=0, y'(0)=5, 0<=t<=1, h=0.1, RK4")).toBeNull()
    expect(parseSystemQuestion("y''+3y'+2y=5e^{-t}, y(0)=1, y'(1)=0, 0<=t<=1, h=0.1, RK4")).toBeNull()
  })
})

// --- Trial (16): the minimal bracketed LaTeX form with NO space after ---
// --- \leq ("t\leq1") must parse. The old \b in normalise's leq rule   ---
// --- rejected a digit following the command, so the interval was     ---
// --- never found and the engine declined.                            ---
describe('trial-16 minimal LaTeX form (t\\leq1, digit right after the command)', () => {
  const TRIAL16 = String.raw`[

y''+3y'+2y=5e^{-t}

]

[

y(0)=1,\quad y'(0)=0

]

[

0\leq t\leq1,\quad h=0.1

]`

  it('parses and solves with the expected Problem ID', () => {
    const p = parseSystemQuestion(TRIAL16)
    expect(p).not.toBeNull()
    expect(p.t0).toBe(0)
    expect(p.tEnd).toBe(1)
    expect(p.h).toBe(0.1)
    expect(p.s0).toEqual([1, 0])
    expect(p.problemId).toBe('2c0acc71')
    expect(p.problemId).toBe(parseSystemQuestion("y''+3y'+2y=5e^{-t}, y(0)=1, y'(0)=0, 0 <= t <= 1, h=0.1").problemId)
    const out = checkOdeSystem(TRIAL16)
    expect(out).not.toBeNull()
    expect(out.result.failures).toEqual([])
    const r0 = out.result.byMethod.rk4[0]
    expect(r0.sNext[0]).toBeCloseTo(1.01283562, 7)
    expect(r0.sNext[1]).toBeCloseTo(0.23642171, 7)
    expect(out.result.byMethod.rk4.at(-1).sNext[0]).toBeCloseTo(1.2771057548, 9)
    expect(out.result.byMethod.rk4.at(-1).sNext[1]).toBeCloseTo(0.0209429016, 9)
  })

  it('spaced and short-command interval spellings still parse', () => {
    expect(parseSystemQuestion("y''+3y'+2y=5e^{-t}, y(0)=1, y'(0)=0, 0 \\leq t \\leq 1, h=0.1")?.tEnd).toBe(1)
    expect(parseSystemQuestion(String.raw`y''+3y'+2y=5e^{-t}, y(0)=1, y'(0)=0, 0\le t\le1, h=0.1`)?.tEnd).toBe(1)
    expect(parseSystemQuestion(String.raw`y''+3y'+2y=5e^{-t}, y(0)=1, y'(0)=0, 0\leq t\leq 1, h=0.1`)?.tEnd).toBe(1)
  })
})

// --- Report fixes: trajectory maxima, full derivation, split tables,
// --- one comparison table, honest verification wording, log-log graph ---
describe('report fixes: maxima, derivation, split tables, comparison table', () => {
  const NEW_Q = String.raw`y''+3y'+2y=5e^{-t}, y(0)=1, y'(0)=0, 0 <= t <= 1, RK4, h=0.1, h=0.05, h=0.025, study convergence`

  it('convergence errors are per-variable maxima over every step, with times', () => {
    const out = checkOdeSystem(NEW_Q)
    const runs = out.result.convergence.runs
    expect(runs[0].maxErrY).toBeCloseTo(1.191e-5, 7)
    expect(runs[0].maxErrV).toBeCloseTo(2.540e-5, 7)
    expect(runs[0].tMaxY).toBeCloseTo(0.4, 6)
    expect(runs[0].tMaxV).toBeCloseTo(0.4, 6)
    expect(runs[0].error).toBeCloseTo(2.540e-5, 7) // overall = larger variable
    expect(runs[0].error / runs[1].error).toBeCloseTo(17.65, 1)
    for (const r of runs.slice(1)) expect(r.order).toBeGreaterThan(3.5)
    // endpoint values unchanged by the maxima change
    expect(runs[0].yEnd).toBeCloseTo(1.2771057548, 9)
    expect(runs[0].zEnd).toBeCloseTo(0.0209429016, 9)
    expect(out.text).toContain('| 0.1 | 1.1906e-5 | 0.4 | 2.5398e-5 | 0.4 |')
  })

  it('full derivation: characteristic roots, particular, constants, y\'(t), substitution and IC checks', () => {
    const out = checkOdeSystem(NEW_Q)
    expect(out.text.startsWith('## Given')).toBe(true)
    expect(out.text).not.toContain('Problem ID')
    expect(out.text).toContain('Characteristic equation')
    expect(out.text).toContain('Root check')
    expect(out.text).toContain('$C_1 = -3$')
    expect(out.text).toContain('$C_2 = 4$')
    expect(out.text).toContain("$$y'(t) =")
    expect(out.text).toContain('Check by substitution')
    expect(out.text).toContain('Initial-condition checks')
    expect(out.text).not.toContain('$$.')
    expect(out.text).toContain("w' = 5 e^{-t} - 3 w - 2 y")
  })

  it('one signed comparison table t=0..1 (maxima visible at t=0.4)', () => {
    const out = checkOdeSystem(NEW_Q)
    expect(out.text).toContain('| error in y |')
    expect(out.text).toContain('| 0.4 | 1.12700772 | 1.12699581 | +1.1906e-5 | 0.42726317 | 0.42728856 | -2.5398e-5 |')
    expect(out.text).toContain('| 1 | 1.27710575 | 1.27710002 | +5.7395e-6 |')
  })

  it('no verification footer: the answer ends with the final answer', () => {
    const out = checkOdeSystem(NEW_Q)
    expect(out.text).not.toContain('Checked by code')
    expect(out.text).not.toContain('recomputed independently')
    expect(out.text).not.toContain('computed by code')
    expect(out.text).not.toContain('before being shown')
    expect(out.text.trimEnd().endsWith("y'(1) = 0.02094290 (Runge–Kutta 4 (RK4), h = 0.1)")).toBe(true)
  })
})
