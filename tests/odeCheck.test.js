import { describe, it, expect } from 'vitest'
import {
  compileExpression, solveEuler, solveHeun, solveRk4, verifyRows,
  analyticalSolution, convergenceStudy, parseOdeQuestion, checkOde,
  verifyAnalytical, looksLikeOdeQuestion,
} from '../api/_odeCheck.js'
import { renderGraph } from '../src/graphs.js'

// Mandatory regression: dy/dt = y - t^2 + 1, y(0) = 0.5, h = 0.5, 0 <= t <= 2.
// Analytical: y(t) = (t+1)^2 - 0.5 e^t.
const f = compileExpression('y - t^2 + 1').f
const base = { t0: 0, y0: 0.5, h: 0.5, tEnd: 2 }
const exact = (t) => (t + 1) ** 2 - 0.5 * Math.exp(t)
const near = (a, b, tol = 1e-8) => expect(Math.abs(a - b)).toBeLessThanOrEqual(tol)

describe('mandatory regression ODE', () => {
  it('Forward Euler h=0.5 gives y(2) = 4.43750', () => {
    const rows = solveEuler(f, base)
    near(rows[rows.length - 1].yNext, 4.4375)
  })

  it('Heun: predictor and corrected value are kept separate, y(2) = 4.91626', () => {
    const rows = solveHeun(f, base)
    // Step 1 starts at the initial condition.
    near(rows[0].k1, 1.5)
    near(rows[0].yPred, 1.25)
    // Step 2 (the reported failure point): t=0.5, y=1.375.
    const s = rows[1]
    expect(s.t).toBe(0.5)
    near(s.y, 1.375)
    near(s.k1, 2.125)
    near(s.yPred, 2.4375) // NOT 2.26250
    near(s.k2, 2.4375)    // f(1.0, 2.4375)
    near(s.yNext, 2.515625)
    near(rows[rows.length - 1].yNext, 4.91625977, 1e-6)
    expect(rows[rows.length - 1].yNext.toFixed(5)).toBe('4.91626')
  })

  it('RK4: every intermediate slope of step 1 is correct, y(0.5) = 1.42513021', () => {
    const rows = solveRk4(f, base)
    const s = rows[0]
    near(s.k1, 1.5)
    near(s.yStage2, 0.875)            // y at k2 stage: 0.5 + 0.25*1.5, NOT 1.25
    near(s.tMid, 0.25)                // k2/k3 evaluate at t = 0.25, NOT 0.5
    near(s.k2, 1.8125)
    near(s.yStage3, 0.953125)
    near(s.k3, 1.890625)
    near(s.yStage4, 0.5 + 0.5 * 1.890625)
    near(s.k4, 2.1953125)
    near(s.yNext, 1.42513021, 1e-7)
  })

  it('RK4 h=0.5 gives y(2) = 5.30161 and the exact value is 5.30547', () => {
    const rows = solveRk4(f, base)
    near(rows[rows.length - 1].yNext, 5.30160523, 1e-7)
    expect(rows[rows.length - 1].yNext.toFixed(5)).toBe('5.30161')
    near(exact(2), 5.30547195, 1e-7)
    expect(exact(2).toFixed(5)).toBe('5.30547')
  })

  it('analytical solution from the linear-form solver matches (t+1)^2 - 0.5e^t', () => {
    const a = analyticalSolution(compileExpression('y - t^2 + 1').ast, 0, 0.5)
    expect(a).toBeTruthy()
    expect(a.A).toBe(1)
    for (const t of [0, 0.5, 1, 1.7, 2]) near(a.fn(t), exact(t), 1e-9)
  })

  it('RK4 convergence at t=1: reference errors and observed order approaching 4', () => {
    const runs = convergenceStudy(solveRk4, f, { t0: 0, y0: 0.5, tEnd: 1 }, [0.5, 0.25, 0.125], exact)
    near(runs[0].yEnd, 2.63960266, 1e-7); near(runs[0].error, 0.00125642, 1e-7)
    near(runs[1].yEnd, 2.64077195, 1e-7); near(runs[1].error, 0.00008714, 1e-7)
    near(runs[2].yEnd, 2.64085337, 1e-7); near(runs[2].error, 0.00000571, 1e-8)
    expect(runs[1].order).toBeGreaterThan(3.7)
    expect(runs[1].order).toBeLessThan(4.0)
    expect(runs[2].order).toBeGreaterThan(runs[1].order) // approaching 4, calculated not assumed
    expect(runs[2].order).toBeLessThan(4.05)
  })

  it('independent verification accepts correct rows and catches a tampered stage', () => {
    const rows = solveRk4(f, base)
    expect(verifyRows(f, 'rk4', rows, 0, 0.5)).toEqual([])
    expect(verifyRows(f, 'heun', solveHeun(f, base), 0, 0.5)).toEqual([])
    expect(verifyRows(f, 'euler', solveEuler(f, base), 0, 0.5)).toEqual([])
    const tampered = rows.map((r) => ({ ...r }))
    tampered[0].k2 += 0.1 // the reported class of bug: wrong midpoint slope
    expect(verifyRows(f, 'rk4', tampered, 0, 0.5).join(' ')).toContain('k2')
    const wrongPred = solveHeun(f, base).map((r) => ({ ...r }))
    wrongPred[1].yPred = 2.2625 // the reported wrong predictor
    expect(verifyRows(f, 'heun', wrongPred, 0, 0.5).join(' ')).toContain('predictor')
  })
})

describe('further ODEs', () => {
  it('RK4 on y\' = y, y(0) = 1 tracks e^t', () => {
    const g = compileExpression('y').f
    const rows = solveRk4(g, { t0: 0, y0: 1, h: 0.5, tEnd: 1 })
    expect(Math.abs(rows[rows.length - 1].yNext - Math.E)).toBeLessThan(0.002)
    expect(verifyRows(g, 'rk4', rows, 0, 0.5)).toEqual([])
  })

  it('nonlinear y\' = -y^2, y(0) = 1: RK4 stays close to 1/(1+t)', () => {
    const g = compileExpression('-y^2').f
    const rows = solveRk4(g, { t0: 0, y0: 1, h: 0.25, tEnd: 1 })
    expect(Math.abs(rows[rows.length - 1].yNext - 0.5)).toBeLessThan(0.001)
    const e = solveEuler(g, { t0: 0, y0: 1, h: 0.1, tEnd: 1 })
    expect(Math.abs(e[e.length - 1].yNext - 0.5)).toBeLessThan(0.05)
  })

  it('different initial condition, step and interval: y\' = t - y, y(1) = 2, h = 0.25 to t = 2', () => {
    const g = compileExpression('t - y').f
    const rows = solveRk4(g, { t0: 1, y0: 2, h: 0.25, tEnd: 2 })
    // exact: y = t - 1 + 2e^{1-t} (particular t-1, y(1)=2); at t=2: 1 + 2/e
    expect(Math.abs(rows[rows.length - 1].yNext - (1 + 2 / Math.E))).toBeLessThan(0.0005)
  })

  it('expression parser: implicit multiplication, powers, functions, fractions', () => {
    near(compileExpression('2t + 3y').f(2, 1), 7)
    near(compileExpression('-t^2 + 1').f(3, 0), -8)
    near(compileExpression('y - t**2 + 1').f(2, 5), 2)
    near(compileExpression('exp(-t) * y').f(1, Math.E), 1)
    near(compileExpression('sin(t) + cos(t)').f(0, 0), 1)
    expect(() => compileExpression('y + unknownname').f(0, 0)).toThrow()
    expect(() => compileExpression('y +').f(0, 0)).toThrow()
  })
})

describe('question handling', () => {
  const reportQ = 'Solve dy/dt = y - t^2 + 1 with y(0) = 0.5 for 0 <= t <= 2 using Forward Euler, Improved Euler (Heun) and RK4 with h = 0.5. Compare with the exact solution.'

  it('parses the report question', () => {
    const p = parseOdeQuestion(reportQ)
    expect(p).toBeTruthy()
    expect(p.methods).toEqual(['euler', 'heun', 'rk4'])
    expect(p.h).toBe(0.5)
    expect(p.y0).toBe(0.5)
    expect(p.tEnd).toBe(2)
    near(p.f(0.5, 1.375), 2.125)
  })

  it('checkOde replaces the answer with one consistent set of numbers', () => {
    const out = checkOde(reportQ)
    expect(out.flagged).toBe(false)
    expect(out.text).toContain('4.43750')
    expect(out.text).toContain('4.91625977')
    expect(out.text).toContain('5.30160523')
    expect(out.text).toContain('5.30547')
    expect(out.text).toContain('2.43750000')     // correct Heun predictor, step 2
    expect(out.text).not.toContain('+ -')        // reconstructed equation is written cleanly
    expect(out.text).not.toContain('2.26250')    // the reported wrong predictor
    expect(out.text).not.toContain('1.64844')    // the reported wrong RK4 value
    // Graph data comes from the same verified rows: RK4 endpoint is the table value.
    const graph = JSON.parse(out.text.match(/```graph\n([\s\S]*?)\n```/)[1])
    const rk4 = graph.series.find((s) => s.name.includes('RK4'))
    near(rk4.points[rk4.points.length - 1][1], 5.30160523, 1e-7)
    const exactSeries = graph.series.find((s) => s.name === 'Exact')
    near(exactSeries.points[exactSeries.points.length - 1][1], 5.30547195, 1e-7)
  })

  it('leaves analytical-only and incomplete questions to the AI', () => {
    expect(parseOdeQuestion('Find the analytical solution of dy/dt = y - t^2 + 1 with y(0) = 0.5')).toBeNull()
    expect(parseOdeQuestion('Using RK4 with h = 0.5, solve dy/dt = y up to t = 2')).toBeNull() // no initial condition
    expect(parseOdeQuestion('Explain the Runge-Kutta method')).toBeNull()
  })

  it('states the exact-solution family explicitly, and only claims exact inside it', () => {
    const inside = checkOde(reportQ)
    expect(inside.text).toContain('known closed-form exact solution')
    expect(inside.text).toContain('first-order linear')
    // Outside the family (nonlinear): numerical results, clearly labelled as not exact.
    const outsideQ = 'Using RK4 with h = 0.25, solve dy/dt = -y^2 + t with y(0) = 1 up to t = 1.'
    const outside = checkOde(outsideQ)
    expect(outside).toBeTruthy()
    expect(outside.flagged).toBe(false)
    expect(outside.text).toContain('No closed-form analytical solution is available')
    expect(outside.text).toContain('outside that family')
    expect(outside.text).not.toContain('(exact)')
    expect(outside.text).toMatch(/y\(1\) = [0-9.]+ \(Runge–Kutta 4 \(RK4\)/)
    // The numerical answer itself is right: 1/(1+t) is 0.5 at t=1 for the -y^2 part;
    // with +t included the value is higher, and every stage still verifies.
    expect(outside.result.failures).toEqual([])
  })

  it('parses a photo-style transcription (line breaks, copied symbols)', () => {
    const tr = 'dy/dt = y - t^2 + 1\ny(0) = 0.5\nh = 0.5\nUse RK4 to find y(2)'
    const p = parseOdeQuestion(tr)
    expect(p).toBeTruthy()
    expect(p.methods).toEqual(['rk4'])
    expect(p.h).toBe(0.5)
    expect(p.tEnd).toBe(2)
    const out = checkOde(tr)
    expect(out.text).toContain('5.30160523')
  })

  it('parses the phrasings long assignment questions actually use', () => {
    // Inline y' mid-sentence (not at a line start).
    const p1 = parseOdeQuestion("Consider the equation y' = y - t^2 + 1 with y(0) = 0.5. Using RK4 with step size h = 0.5, find y(2).")
    expect(p1).toBeTruthy()
    expect(p1.methods).toEqual(['rk4'])
    expect(checkOde("Consider the equation y' = y - t^2 + 1 with y(0) = 0.5. Using RK4 with step size h = 0.5, find y(2).").text).toContain('5.30160523')
    // f(t, y) form.
    const p2 = parseOdeQuestion('Let f(t, y) = y - t^2 + 1, y(0) = 0.5, h = 0.5. Use the improved Euler method (Heun) up to t = 2.')
    expect(p2).toBeTruthy()
    expect(p2.methods).toEqual(['heun'])
    // A bracketed list of step sizes must not be mistaken for the time interval,
    // and the methods step size (mentioned most often) wins as primary h.
    const p3 = parseOdeQuestion('Solve dy/dt = y - t^2 + 1 with y(0) = 0.5 for t in [0, 2]. Compare Euler, Heun and RK4 with h = 0.125, h = 0.25 and h = 0.5, using h = 0.5 for the tables.')
    expect(p3).toBeTruthy()
    expect(p3.tEnd).toBe(2)
    expect(p3.h).toBe(0.5)
    expect(p3.methods).toEqual(['euler', 'heun', 'rk4'])
    // "between .. and .." interval + "initial value y = .. when t = .." condition.
    const p4 = parseOdeQuestion('dy/dt = y - t^2 + 1, initial value y = 0.5 when t = 0, between 0 and 2, RK4, step size 0.5')
    expect(p4).toBeTruthy()
    expect(p4.tEnd).toBe(2)
    expect(p4.y0).toBe(0.5)
    expect(p4.h).toBe(0.5)
  })

  it('reads a convergence question with several step sizes', () => {
    const p = parseOdeQuestion('For dy/dt = y - t^2 + 1, y(0) = 0.5, use RK4 with h = 0.5, h = 0.25 and h = 0.125 up to t = 1 and study the convergence and observed order.')
    expect(p).toBeTruthy()
    expect(p.convHs).toEqual([0.5, 0.25, 0.125])
    const out = checkOde('For dy/dt = y - t^2 + 1, y(0) = 0.5, use RK4 with h = 0.5, h = 0.25 and h = 0.125 up to t = 1 and study the convergence and observed order.')
    expect(out.text).toContain('Observed order')
    expect(out.text).toContain('3.85')
  })

  // Bug report 2026-12-29: the engine was right but the gate never fired on
  // the student's phrasing, so unverified AI arithmetic (wrong Heun step 3,
  // wrong RK4 stages, wrong exact y(1.5), ratios ~4 instead of ~16) reached
  // the PDF. These are the report's own acceptance values and phrasings.
  it('acceptance: Heun step 3 and final, RK4 refined runs at t=2, ratios approach 16', () => {
    const heun = solveHeun(f, base)
    near(heun[2].y, 2.515625)
    near(heun[2].k1, 2.515625)
    near(heun[2].yPred, 3.7734375)
    near(heun[2].k2, 2.5234375)
    near(heun[2].yNext, 3.775390625) // the report's wrong value was 3.77578125
    near(heun[heun.length - 1].yNext, 4.916259765625)

    const runs = convergenceStudy(solveRk4, f, { t0: 0, y0: 0.5, tEnd: 2 }, [0.5, 0.25, 0.125], exact)
    near(runs[0].yEnd, 5.30160523, 1e-7); near(runs[0].error, 0.00386672, 1e-7)
    near(runs[1].yEnd, 5.30520972, 1e-7); near(runs[1].error, 0.00026223, 1e-7)
    near(runs[2].yEnd, 5.30545499, 1e-7); near(runs[2].error, 0.00001696, 1e-7)
    near(runs[0].error / runs[1].error, 14.7456, 0.01) // error-reduction ratios -> 16
    near(runs[1].error / runs[2].error, 15.4619, 0.01)
    expect(runs[2].order).toBeGreaterThan(3.9)

    const a = analyticalSolution(compileExpression('y - t^2 + 1').ast, 0, 0.5)
    near(a.fn(1.5), 4.00915546, 1e-7) // the report's wrong value was 4.0168693
    expect(verifyAnalytical(f, a.fn, 0, 2)).toEqual([]) // closed form satisfies the ODE itself

    const out = checkOde(reportQ)
    expect(out.text).toContain('3.77539063')
    expect(out.text).toContain('4.00915546') // exact-at-step-points table
    expect(out.text).not.toContain('3.77578125')
    expect(out.text).not.toContain('4.0168693')
    expect(out.text).not.toContain('5.11666687') // the report's wrong RK4 final
    const conv = checkOde('For dy/dt = y - t^2 + 1, y(0) = 0.5, use RK4 with h = 0.5, h = 0.25 and h = 0.125 up to t = 2 and study the convergence and observed order.')
    expect(conv.text).toContain('Error reduction ratio')
    expect(conv.text).toContain('14.75')
    expect(conv.text).toContain('15.46')
    // The error-vs-step-size graph is drawn from the same verified runs.
    const errGraph = JSON.parse(conv.text.match(/## Error Against Step Size[\s\S]*?```graph\n([\s\S]*?)\n```/)[1])
    expect(errGraph.title).not.toContain('(') // no parenthesis to lose/strip in the PDF
    near(errGraph.series[0].points[0][1], 0.00001696, 1e-7)
    near(errGraph.series[0].points[2][1], 0.00386672, 1e-7)
  })

  it('parses LaTeX, Unicode and superscript-stripped phrasings that bypassed the gate', () => {
    const variants = [
      '$$\\frac{dy}{dt}=y-t^2+1,\\qquad y(0)=0.5$$ on $0\\le t\\le 2$. Use Euler, Heun and RK4 with h=0.5 and discuss convergence.',
      '\\dfrac{dy}{dt}=y-t^2+1, y(0)=0.5, 0<=t<=2, forward euler, heun, rk4, h=0.5',
      'Consider y\u2032 = y \u2212 t\u00b2 + 1 with initial condition y(0) = 0.5 on 0 \u2264 t \u2264 2. Use Forward Euler, Improved Euler and RK4 with step h = 0.5.',
      'Let y\u2032(t) = y \u2212 t\u00b2 + 1, y(0)=0.5, 0 \u2264 t \u2264 2. Apply Euler, Heun and Runge-Kutta 4 with h = 0.5.',
      'dy/dx = y - x^2 + 1, y\u2080 = 0.5, 0 \u2264 x \u2264 2, Euler Heun RK4 h=0.5',
      'Solve dy/dt = y - t2 + 1, y(0) = 0.5, 0 <= t <= 2 using Euler, Heun, RK4, h=0.5.',
      'dy/dt = y - t squared + 1 with y(0) = 0.5 from t=0 to t=2 using Euler, Heun, RK4, h=0.5',
      // Exact/target values quoted in the question must not poison the IC.
      'dy/dt = y - t^2 + 1 with y(0) = 0.5 on [0, 2]. Compare Euler, Heun, RK4 (h=0.5) with the exact solution y(1) = 2.64086 and y(2) = 5.30547.',
    ]
    for (const q of variants) {
      const p = parseOdeQuestion(q)
      expect(p, q).toBeTruthy()
      expect(p.h).toBe(0.5)
      expect(p.tEnd).toBe(2)
      expect(p.y0).toBe(0.5)
      expect(looksLikeOdeQuestion(q), q).toBe(true)
      expect(checkOde(q).flagged).toBe(false)
    }
    expect(checkOde(variants[0]).text).toContain('5.30160523')
    expect(checkOde(variants[2]).text).toContain('5.30160523')
    // Conflicting explicitly-stated initial conditions still decline.
    expect(parseOdeQuestion('dy/dt = y - t^2 + 1, initial condition y(0) = 0.5, also given y(0) = 2, 0 <= t <= 2, RK4, h = 0.5')).toBeNull()
    expect(looksLikeOdeQuestion('Explain the Runge-Kutta method')).toBe(false)
  })

  // Follow-up presentation requests: show the closed form itself, connect
  // the error-graph points, and keep widening gate-reliability coverage.
  it('displays the actual closed-form analytical solution, from the same coefficients as the values', () => {
    const out = checkOde(reportQ)
    expect(out.text).toContain('The closed form is $$y(t) = t^2 + 2 t + 1 - 0.5e^{t}$$')
    const a = analyticalSolution(compileExpression('y - t^2 + 1').ast, 0, 0.5)
    expect(a.P).toEqual([1, 2, 1]) // P(t) = t^2 + 2t + 1
    near(a.C, -0.5)
    near(a.P[0] + a.P[1] * 1.5 + a.P[2] * 1.5 ** 2 + a.C * Math.exp(1.5), a.fn(1.5), 1e-12)
    // Other shapes of the supported family.
    expect(checkOde("y' = t - y, y(1) = 2, h = 0.25 to t = 2, RK4").text).toContain('y(t) = t - 1 + 2e^{-(t - 1)}')
    expect(checkOde('dy/dt = y, y(0) = 3, 0 <= t <= 1, RK4, h = 0.5').text).toContain('y(t) = 3e^{t}')
    expect(checkOde('dy/dt = t^2 + 1, y(0) = 0.5, 0 <= t <= 2, RK4, h = 0.5').text).toContain('y(t) = 0.333333 t^3 + t + 0.5')
    // Outside the family: no closed form is displayed or claimed.
    const outside = checkOde('dy/dt = t*y, y(0) = 1, 0 <= t <= 1, RK4, h = 0.25')
    expect(outside.text).not.toContain('The closed form is')
    expect(outside.text).toContain('No closed-form analytical solution is available')
    expect(outside.flagged).toBe(false)
    expect(outside.result.failures).toEqual([])
  })

  it('connects the points on the comparison and error graphs (line series, markers kept)', () => {
    const conv = checkOde('For dy/dt = y - t^2 + 1, y(0) = 0.5, use RK4 with h = 0.5, h = 0.25 and h = 0.125 up to t = 2 and study the convergence and observed order.')
    const graphs = [...conv.text.matchAll(/```graph\n([\s\S]*?)\n```/g)].map((x) => JSON.parse(x[1]))
    expect(graphs.length).toBe(2)
    for (const g of graphs) for (const s of g.series) expect(s.line).toBe(true)
    const pal = { text: '#111827', sub: '#4b5563', accent: '#16a34a', bg: '#ffffff', grid: '#d1d5db' }
    const errSvg = renderGraph(graphs[1], pal).svg
    expect(errSvg).toContain('<polyline') // points connected
    expect(errSvg).toContain('<circle') // markers still drawn on the points
    const dotsOnly = renderGraph({ ...graphs[1], series: graphs[1].series.map((s) => ({ name: s.name, points: s.points })) }, pal).svg
    expect(dotsOnly).not.toContain('<polyline')
  })

  it('parses more student phrasings, and declines unsupported shapes instead of half-solving them', () => {
    const shouldParse = [
      'Use fourth order Runge Kutta to solve dy/dt = y - t^2 + 1 with y(0)=0.5 for t in [0,2], step-size 0.5.',
      'dy/dt = y - t^2 + 1, initially y = 0.5 at t = 0, 0 <= t <= 2, RK4, h = 0.5',
      'Given dy/dt = y - t^2 + 1 and y(0) = 0.5, compute with Heun, RK4, h=0.5 up to t=2.',
      'Solve using the RK4 method: dy/dt = y - t^2 + 1, y(0) = 0.5, h = 0.5, 0 <= t <= 2.',
      'dy/dt = y - t^2 + 1, y(0) = 0.5, up to t = 2. Use RK4 with 4 steps.',
      'dy/dt = y - t^2 + 1; y(0) = 0.5; 0 <= t <= 2; RK4, h = 0.5; dy/dt = y - t^2 + 1',
    ]
    for (const q of shouldParse) {
      const p = parseOdeQuestion(q)
      expect(p, q).toBeTruthy()
      expect(p.h).toBe(0.5)
      expect(p.tEnd).toBe(2)
      expect(checkOde(q).flagged).toBe(false)
    }
    // Unsupported or ambiguous: decline (so the handler's unverified-working
    // warning applies) — never solve half of it and present that as whole.
    const shouldDecline = [
      'dy/dt = y; dz/dt = -z; y(0) = 1; z(0) = 2; 0 <= t <= 1; RK4, h = 0.5', // system
      "Solve y'' = -y with y(0)=1 using RK4, h=0.5, up to t=2", // second derivative
      'dy/dt + y = t, y(0) = 1, 0 <= t <= 2, RK4, h = 0.5', // implicit LHS
      'Q1: dy/dt = y; y(0)=1; RK4 h=0.5 up to t=1; Q2: dy/dt = -y; y(0)=2; Euler h=0.25 up to t=2', // two problems
      'dy/dt = y - t^2 + 1, y(0) = 0.5, 0 <= t <= 2, RK4', // no step size
    ]
    for (const q of shouldDecline) {
      expect(parseOdeQuestion(q) === null || checkOde(q) === null, q).toBe(true)
      expect(looksLikeOdeQuestion(q), q).toBe(true) // detector fires, so the warning path engages
    }
    // Singular at t0: parses, but explicit stepping overflows — the gate now
    // answers with a flagged diagnosis instead of declining to the AI.
    const singular = checkOde('dy/dt = 1/t, y(0) = 0.5, 0 <= t <= 2, RK4, h = 0.5')
    expect(singular.flagged).toBe(true)
    expect(singular.text).toContain('could not be completed')
  })
})

describe('LaTeX-typed first-order question (production phrasing)', () => {
  it('solves the mandatory regression equation typed with \\frac and \\cos-style LaTeX', () => {
    const out = checkOde(String.raw`\frac{dy}{dt} = y - t^2 + 1, y(0)=0.5, 0 <= t <= 2, Euler, Heun, RK4, h=0.5`)
    expect(out).not.toBeNull()
    expect(out.flagged).toBe(false)
    expect(out.result.byMethod.rk4.at(-1).yNext).toBeCloseTo(5.30160523, 6)
    expect(out.result.byMethod.euler.at(-1).yNext).toBeCloseTo(4.4375, 6)
  })
})

describe('clean presentation (scalar writer)', () => {
  it('RK4-only answer never mentions Heun and ends with the final answer, no verification footer', () => {
    const rk4Only = checkOde("dy/dt = y - t^2 + 1, y(0)=0.5, 0 <= t <= 2, RK4, h=0.5")
    expect(rk4Only.text).not.toContain('Heun')
    expect(rk4Only.text).not.toContain('each RK4 stage coordinate')
    expect(rk4Only.text).toContain('y(2) = 5.30160523 (Runge–Kutta 4 (RK4), h = 0.5)')
    expect(rk4Only.text.trimEnd().endsWith('y(2) = 5.30547195 (exact)')).toBe(true)
    const all = checkOde("dy/dt = y - t^2 + 1, y(0)=0.5, 0 <= t <= 2, Euler, Heun, RK4, h=0.5")
    expect(all.text).toContain('## Final Answer')
    expect(all.text).toContain('y(2) = 5.30547195 (exact)')
    expect(all.text).not.toContain('computed by code')
    expect(all.text).not.toContain('re-computed independently')
  })
})

describe('problem ID and method-less default (scalar)', () => {
  it('method-less question solves with RK4 and keeps a stable internal problem ID (never shown)', () => {
    const q = "dy/dt = y - t^2 + 1, y(0)=0.5, 0 <= t <= 2, h=0.5"
    const out = checkOde(q)
    expect(out).not.toBeNull()
    expect(out.result.p.methods).toEqual(['rk4'])
    expect(out.result.byMethod.rk4.at(-1).yNext).toBeCloseTo(5.30160523, 6)
    expect(out.result.problemId).toMatch(/^[0-9a-f]{8}$/)
    expect(out.text).not.toContain('Problem ID')
    expect(out.text.startsWith('## Given')).toBe(true)
    expect(checkOde(q).result.problemId).toBe(out.result.problemId)
    expect(checkOde("dy/dt = 2y, y(0)=1, 0 <= t <= 1, h=0.1").result.problemId).not.toBe(out.result.problemId)
  })
})

// --- Trial (16): scalar interval written "0\leq t\leq2" (digit right ---
// --- after \leq) must be read; shared normalise() fix.               ---
describe('interval with a digit directly after \\leq / \\le', () => {
  it('scalar problem with 0\\leq t\\leq2 solves', () => {
    const out = checkOde(String.raw`dy/dt = y - t^2 + 1, y(0)=0.5, 0\leq t\leq2, h=0.5, RK4`)
    expect(out).not.toBeNull()
    expect(out.result.byMethod.rk4.at(-1).yNext).toBeCloseTo(5.30160523, 7)
    const out2 = checkOde(String.raw`dy/dt = y - t^2 + 1, y(0)=0.5, 0\le t\le2, h=0.5, RK4`)
    expect(out2).not.toBeNull()
    expect(out2.result.byMethod.rk4.at(-1).yNext).toBeCloseTo(5.30160523, 7)
  })
})

// --- Log-log axes support in the graph renderer (error graphs) ---
describe('log-log error graphs (logx/logy spec support)', () => {
  it('renders decade ticks, no problems, and says logarithmic', () => {
    const pal = { text: '#111827', sub: '#4b5563', accent: '#16a34a', bg: '#ffffff', grid: '#d1d5db' }
    const spec = { type: 'graph', logx: true, logy: true, title: 'max error vs h', xlabel: 'h', ylabel: 'error', series: [{ name: 'err', points: [[0.1, 2.54e-5], [0.05, 1.44e-6], [0.025, 8.57e-8]], line: true }] }
    const r = renderGraph(spec, pal)
    expect(r.problems).toEqual([])
    expect(r.svg).not.toContain('NaN')
    expect(r.svg).toContain('1e-5')
    expect(r.svg).toContain('1e-8')
    expect(r.caption).toContain('logarithmic')
    const lin = renderGraph({ type: 'graph', title: 'plain', series: spec.series }, pal)
    expect(lin.caption).not.toContain('logarithmic')
  })
})
