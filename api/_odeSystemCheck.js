// Coupled first-order systems and second-order ODEs, solved deterministically.
//
// This extends the scalar engine in _odeCheck.js beyond one first-order
// equation: two dependent variables integrated together (dy/dt = f(t,y,z),
// dz/dt = g(t,y,z)), and second-order equations y'' = f(t,y,y') reduced to
// the equivalent first-order system y' = v, v' = f(t,y,v). The same rules as
// the scalar gate apply: code computes every stage, an independent
// re-computation verifies them, tables/graphs/final answers come from that
// one result, and no closed-form exact solution is claimed unless it is
// genuinely available (decoupled first-order linear equations only — a
// second-order equation is labelled numerical-only rather than dressed up
// with a fabricated closed form). Anything outside these shapes declines
// (returns null) so the handler can warn that the working is unverified.

import { NUM, parseNum, normalise, compileExpression, analyticalSolution, linearForm } from './_odeCheck.js'

const distinct = (values) => [...new Set(values.map((v) => Math.round(v * 1e12) / 1e12))]
const close = (a, b) => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b))
const f8 = (v) => v.toFixed(8)
const f5 = (v) => v.toFixed(5)
const g = (v) => Number(v.toPrecision(6)).toString()
const METHOD_NAME = { euler: 'Forward Euler', heun: 'Improved Euler (Heun)', rk4: 'Runge–Kutta 4 (RK4)' }
const METHOD_SHORT = { euler: 'Euler', heun: 'Heun', rk4: 'RK4' }

// ---------------------------------------------------------------------------
// Reading the question (same shapes the scalar parser accepts)
// ---------------------------------------------------------------------------
function extractMethods(q) {
  const withoutImproved = q.replace(/improved\s+euler/gi, '')
  const methods = []
  if (/forward\s+euler|euler'?s\s+method|\beuler\b/i.test(withoutImproved)) methods.push('euler')
  if (/heun|improved\s+euler/i.test(q)) methods.push('heun')
  if (/rk4|runge[- ]kutta/i.test(q)) methods.push('rk4')
  return methods
}

function extractInterval(q) {
  const interval =
    q.match(new RegExp(`(${NUM})\\s*(?:<=|<)\\s*[tx]\\s*(?:<=|<)\\s*(${NUM})`, 'i')) ||
    q.match(new RegExp(`[tx]\\s+in\\s+\\[?\\s*(${NUM})\\s*(?:,|to|-)\\s*(${NUM})`, 'i')) ||
    q.match(new RegExp(`(?:interval|from)\\s*[^0-9]{0,12}(${NUM})\\s*(?:,|to|-)\\s*(${NUM})`, 'i')) ||
    q.match(new RegExp(`between\\s+(${NUM})\\s+and\\s+(${NUM})`, 'i')) ||
    q.match(new RegExp(`(?:on|over)\\s+\\[\\s*(${NUM})\\s*(?:,|to|-)\\s*(${NUM})\\s*\\]`, 'i'))
  return interval ? { start: parseNum(interval[1]), end: parseNum(interval[2]) } : null
}

function extractEnd(q, t0, interval) {
  if (interval) return interval.end
  const strong = []
  const generic = []
  for (const mm of q.matchAll(new RegExp(`(?:up to|until|find|compute|determine|calculate|evaluate|integrate)[^.;\\n]{0,30}?(?:[tx]\\s*=\\s*|[yz]\\s*\\(\\s*)(${NUM})`, 'gi'))) strong.push(parseNum(mm[1]))
  for (const mm of q.matchAll(new RegExp(`(?:[tx]\\s*(?:up to|=)\\s*)(${NUM})`, 'gi'))) generic.push(parseNum(mm[1]))
  const sValid = distinct(strong.filter((v) => v > t0))
  const gValid = distinct(generic.filter((v) => v > t0))
  if (sValid.length === 1) return sValid[0]
  if (!sValid.length && gValid.length === 1) return gValid[0]
  return null
}

function extractStep(q, t0, tEnd) {
  const hs = []
  for (const mm of q.matchAll(new RegExp(`\\bh\\s*=\\s*(${NUM})`, 'gi'))) hs.push(parseNum(mm[1]))
  for (const mm of q.matchAll(new RegExp(`step[-\\s]size(?:\\s+of)?\\s*=?\\s*(${NUM})`, 'gi'))) hs.push(parseNum(mm[1]))
  for (const mm of q.matchAll(new RegExp(`steps?\\s+of\\s+(${NUM})`, 'gi'))) hs.push(parseNum(mm[1]))
  let h = null
  let convHs = distinct(hs.filter((v) => v > 0))
  if (convHs.length) {
    const counts = new Map()
    for (const v of convHs) counts.set(v, hs.filter((x) => x === v).length)
    h = convHs.reduce((best, v) => (counts.get(v) > counts.get(best) ? v : best), convHs[0])
    convHs = [...convHs].sort((a, b) => b - a)
  }
  if (h === null) {
    const nMatch = q.match(/using\s+(\d+)\s+steps/i) || q.match(/\b(\d+)\s+steps?\b/i)
    if (nMatch && Number(nMatch[1]) > 0) h = (tEnd - t0) / Number(nMatch[1])
  }
  if (!(h > 0) || (tEnd - t0) / h > 100000) return null
  const wantsConvergence = /converg|observed order|order of (?:accuracy|convergence)|error analysis/i.test(q)
  if (convHs.length < 2) convHs = null
  return { h, convHs: wantsConvergence ? (convHs || [h, h / 2, h / 4]) : convHs }
}

function trimRhs(rhs) {
  let s = String(rhs).trim()
  const cutAt = s.search(/\s*,?\s*(?:d[yz]\s*\/\s*d[tx]\s*=|[yz]'\s*=|[yz]\s*\(\s*-?\d|\by0\s*=|\bz0\s*=|h\s*=\s*-?\d|with\b|given\b|where\b|unless\b|initial\w*|starting\b|and\b|then\b|find\b|using\b|use\b|take\b|for\b|solve\b|compute\b)/i)
  if (cutAt > 0) s = s.slice(0, cutAt)
  s = s.trim().replace(/[.,]+$/, '').trim()
  for (;;) {
    const stripped = s.replace(/[\s,]+(?:and|then|also|where|with|given|initially|initial|starting)$/i, '').trim().replace(/[.,]+$/, '').trim()
    if (stripped === s) break
    s = stripped
  }
  return s
}

// One [t, value] initial pair for a variable letter, or null if absent/ambiguous.
function icFor(q, letter, intervalStart, extraPatterns = []) {
  const pairs = []
  for (const mm of q.matchAll(new RegExp(`\\b${letter}\\s*\\(\\s*(${NUM})\\s*\\)\\s*=\\s*(${NUM})`, 'gi'))) pairs.push([parseNum(mm[1]), parseNum(mm[2])])
  for (const re of extraPatterns) {
    for (const mm of q.matchAll(re)) pairs.push([parseNum(mm[1]), parseNum(mm[2])])
  }
  const uniq = [...new Map(pairs.map(([t, val]) => [`${t},${val}`, [t, val]])).values()]
  if (!uniq.length) return null
  if (intervalStart !== null && intervalStart !== undefined && Number.isFinite(intervalStart)) {
    const atStart = uniq.filter(([t]) => t === intervalStart)
    if (atStart.length === 1) return atStart[0]
    if (atStart.length > 1) return null
  }
  if (uniq.length === 1) return uniq[0]
  const minT = Math.min(...uniq.map(([t]) => t))
  const smallest = uniq.filter(([t]) => t === minT)
  return smallest.length === 1 ? smallest[0] : null
}

function coupledEquations(q) {
  // Collect every equation left-hand side first, then slice each right-hand
  // side up to the next equation (equations are often comma-separated in a
  // single segment, which a greedy capture would swallow whole).
  const hits = []
  for (const mm of q.matchAll(/\bd([yz])\s*\/\s*d([tx])\s*=\s*/gi)) {
    hits.push({ idx: mm.index, end: mm.index + mm[0].length, letter: mm[1].toLowerCase(), varName: mm[2].toLowerCase() })
  }
  for (const mm of q.matchAll(/(?:^|[^\w])([yz])'\s*(?:\(\s*[tx]\s*\))?\s*=\s*/gi)) {
    hits.push({ idx: mm.index, end: mm.index + mm[0].length, letter: mm[1].toLowerCase(), varName: 't' })
  }
  hits.sort((a, b) => a.idx - b.idx)
  const eqs = new Map()
  hits.forEach((hit, i) => {
    if (eqs.has(hit.letter)) return
    let sliceEnd = i + 1 < hits.length ? hits[i + 1].idx : q.length
    const semi = q.indexOf(';', hit.end)
    if (semi !== -1 && semi < sliceEnd) sliceEnd = semi
    eqs.set(hit.letter, { rhs: trimRhs(q.slice(hit.end, sliceEnd)), varName: hit.varName })
  })
  return eqs
}

export function parseSystemQuestion(question) {
  const q = normalise(question)
  const methods = extractMethods(q)
  if (!methods.length) return null
  const interval = extractInterval(q)
  const intervalStart = interval ? interval.start : null

  // Second-order form first: y'' = f(t, y, y')  ->  system y' = v, v' = f.
  const second = q.match(/(?:y''|d2\s*y\s*\/\s*d[tx]\s*2|d\^2\s*y\s*\/\s*d[tx]\s*\^2)\s*=\s*([^;]+)/i)
  if (second) {
    const rhsRaw = trimRhs(second[1])
    const rhs = rhsRaw.replace(/\bdy\s*\/\s*d[tx]\b/gi, 'v').replace(/\by'\s*(?:\(\s*[tx]\s*\))?/gi, 'v')
    const yIc = icFor(q, 'y', intervalStart)
    if (!yIc) return null
    const t0 = yIc[0]
    const vPatterns = [
      new RegExp(`y'\\s*\\(\\s*(${NUM})\\s*\\)\\s*=\\s*(${NUM})`, 'gi'),
      new RegExp(`dy\\s*\\/\\s*d[tx]\\s*\\(\\s*(${NUM})\\s*\\)\\s*=\\s*(${NUM})`, 'gi'),
    ]
    let vIc = icFor(q, 'y', intervalStart, vPatterns)
    // icFor with letter y also re-reads y(t)=... pairs; the velocity pair must
    // come from the v patterns — take the pair at t0 from those matches only.
    const vPairs = []
    for (const re of vPatterns) for (const mm of q.matchAll(re)) vPairs.push([parseNum(mm[1]), parseNum(mm[2])])
    const vUniq = [...new Map(vPairs.map(([t, val]) => [`${t},${val}`, [t, val]])).values()]
    if (vUniq.length === 1 && vUniq[0][0] === t0) vIc = vUniq[0]
    else if (!vUniq.length) {
      const vel = q.match(new RegExp(`(?:initial\\s+)?velocity\\s*(?:v0\\s*)?=\\s*(${NUM})`, 'i'))
      vIc = vel ? [t0, parseNum(vel[1])] : null
    } else return null
    if (!vIc || vIc[0] !== t0) return null
    const tEnd = extractEnd(q, t0, interval)
    if (tEnd === null || !(tEnd > t0)) return null
    const step = extractStep(q, t0, tEnd)
    if (!step) return null
    let compiled
    try { compiled = compileExpression(rhs, ['y', 'v']) } catch { return null }
    const probe = (() => { try { return compiled.f(0.3, 0.7, 0.2) } catch { return NaN } })()
    if (!Number.isFinite(probe)) return null
    return {
      kind: 'second', varName: 't', t0, tEnd, h: step.h, convHs: step.convHs, methods,
      stateNames: ['y', "y'"], stateSymbols: ['y', 'v'],
      rhsStrs: [null, rhsRaw],
      F: [(t, y, v) => v, (t, y, v) => compiled.f(t, y, v)],
      s0: [yIc[1], vIc[1]],
    }
  }

  // Coupled form: exactly the two dependent variables y and z.
  const eqs = coupledEquations(q)
  const depVars = new Set([
    ...[...q.matchAll(/\bd([a-z])\s*\/\s*d[tx]\b/gi)].map((mm) => mm[1].toLowerCase()),
    ...eqs.keys(),
  ])
  if (depVars.size !== 2 || ![...depVars].every((d) => d === 'y' || d === 'z')) return null
  if (!eqs.has('y') || !eqs.has('z')) return null
  const yIc = icFor(q, 'y', intervalStart)
  const zIc = icFor(q, 'z', intervalStart)
  if (!yIc || !zIc || yIc[0] !== zIc[0]) return null
  const t0 = yIc[0]
  const tEnd = extractEnd(q, t0, interval)
  if (tEnd === null || !(tEnd > t0)) return null
  const step = extractStep(q, t0, tEnd)
  if (!step) return null
  let fy, fz
  try {
    fy = compileExpression(eqs.get('y').rhs, ['y', 'z'])
    fz = compileExpression(eqs.get('z').rhs, ['y', 'z'])
  } catch { return null }
  const probe = (() => { try { return [fy.f(0.3, 0.7, -0.2), fz.f(0.3, 0.7, -0.2)] } catch { return [NaN, NaN] } })()
  if (!probe.every(Number.isFinite)) return null
  return {
    kind: 'coupled', varName: eqs.get('y').varName, t0, tEnd, h: step.h, convHs: step.convHs, methods,
    stateNames: ['y', 'z'], stateSymbols: ['y', 'z'],
    rhsStrs: [eqs.get('y').rhs, eqs.get('z').rhs],
    F: [(t, y, z) => fy.f(t, y, z), (t, y, z) => fz.f(t, y, z)],
    s0: [yIc[1], zIc[1]],
  }
}

// ---------------------------------------------------------------------------
// Deterministic vector solvers with every stage stored
// ---------------------------------------------------------------------------
function makeSteps(t0, h, tEnd) {
  const span = tEnd - t0
  const n = Math.ceil(span / h - 1e-9)
  if (!Number.isFinite(n) || n < 1 || n > 100000) return null
  const steps = []
  for (let i = 0; i < n; i++) {
    const t = t0 + i * h
    const hStep = i === n - 1 ? tEnd - t : h
    if (!(hStep > 0)) return null
    steps.push({ n: i, t, h: hStep })
  }
  return steps
}

const F = (p, t, s) => [p.F[0](t, s[0], s[1]), p.F[1](t, s[0], s[1])]
const finiteState = (s) => s.every(Number.isFinite)
const addScaled = (s, k, scale) => [s[0] + scale * k[0], s[1] + scale * k[1]]

export function solveSystemMethod(p, method, hOverride) {
  const steps = makeSteps(p.t0, hOverride ?? p.h, p.tEnd)
  if (!steps) return null
  const rows = []
  let s = [...p.s0]
  for (const st of steps) {
    const hh = st.h
    let row
    if (method === 'euler') {
      const k1 = F(p, st.t, s)
      const sNext = addScaled(s, k1, hh)
      row = { n: st.n, t: st.t, h: hh, s, k1, sNext }
      s = sNext
    } else if (method === 'heun') {
      const k1 = F(p, st.t, s)
      const sPred = addScaled(s, k1, hh)
      const k2 = F(p, st.t + hh, sPred)
      const sNext = [s[0] + (hh / 2) * (k1[0] + k2[0]), s[1] + (hh / 2) * (k1[1] + k2[1])]
      row = { n: st.n, t: st.t, h: hh, s, k1, sPred, k2, sNext }
      s = sNext
    } else {
      const k1 = F(p, st.t, s)
      const s2 = addScaled(s, k1, hh / 2)
      const k2 = F(p, st.t + hh / 2, s2)
      const s3 = addScaled(s, k2, hh / 2)
      const k3 = F(p, st.t + hh / 2, s3)
      const s4 = addScaled(s, k3, hh)
      const k4 = F(p, st.t + hh, s4)
      const sNext = [s[0] + (hh / 6) * (k1[0] + 2 * k2[0] + 2 * k3[0] + k4[0]), s[1] + (hh / 6) * (k1[1] + 2 * k2[1] + 2 * k3[1] + k4[1])]
      row = { n: st.n, t: st.t, h: hh, s, k1, s2, k2, s3, k3, s4, k4, sNext }
      s = sNext
    }
    if (!finiteState(row.sNext)) return null
    rows.push(row)
  }
  return rows
}

// Independent re-derivation of every stage from the textbook formulas.
export function verifySystemRows(p, method, rows) {
  const failures = []
  const eq = (a, b) => close(a, b)
  rows.forEach((r, i) => {
    const where = `step ${r.n + 1}`
    if (i > 0 && !(eq(r.s[0], rows[i - 1].sNext[0]) && eq(r.s[1], rows[i - 1].sNext[1]))) failures.push(`${where}: starts from previous corrected value`)
    const Fc = (t, s) => F(p, t, s)
    if (method === 'euler') {
      const k1 = Fc(r.t, r.s)
      if (!(eq(k1[0], r.k1[0]) && eq(k1[1], r.k1[1]))) failures.push(`${where}: slopes`)
      if (!(eq(r.s[0] + r.h * k1[0], r.sNext[0]) && eq(r.s[1] + r.h * k1[1], r.sNext[1]))) failures.push(`${where}: Euler update`)
    } else if (method === 'heun') {
      const k1 = Fc(r.t, r.s)
      const sPred = addScaled(r.s, k1, r.h)
      const k2 = Fc(r.t + r.h, sPred)
      if (!(eq(k1[0], r.k1[0]) && eq(k1[1], r.k1[1]))) failures.push(`${where}: first slopes`)
      if (!(eq(sPred[0], r.sPred[0]) && eq(sPred[1], r.sPred[1]))) failures.push(`${where}: predictor`)
      if (!(eq(k2[0], r.k2[0]) && eq(k2[1], r.k2[1]))) failures.push(`${where}: slopes at predicted endpoint`)
      if (!(eq(r.s[0] + (r.h / 2) * (k1[0] + k2[0]), r.sNext[0]) && eq(r.s[1] + (r.h / 2) * (k1[1] + k2[1]), r.sNext[1]))) failures.push(`${where}: trapezoidal correction`)
    } else if (method === 'rk4') {
      const k1 = Fc(r.t, r.s)
      const s2 = addScaled(r.s, k1, r.h / 2)
      const k2 = Fc(r.t + r.h / 2, s2)
      const s3 = addScaled(r.s, k2, r.h / 2)
      const k3 = Fc(r.t + r.h / 2, s3)
      const s4 = addScaled(r.s, k3, r.h)
      const k4 = Fc(r.t + r.h, s4)
      const stages = [['k1', k1, r.k1], ['k2 stage state', s2, r.s2], ['k2', k2, r.k2], ['k3 stage state', s3, r.s3], ['k3', k3, r.k3], ['k4 stage state', s4, r.s4], ['k4', k4, r.k4]]
      for (const [label, want, got] of stages) if (!(eq(want[0], got[0]) && eq(want[1], got[1]))) failures.push(`${where}: ${label}`)
      if (!(eq(r.s[0] + (r.h / 6) * (k1[0] + 2 * k2[0] + 2 * k3[0] + k4[0]), r.sNext[0]) && eq(r.s[1] + (r.h / 6) * (k1[1] + 2 * k2[1] + 2 * k3[1] + k4[1]), r.sNext[1]))) failures.push(`${where}: RK4 weighted update`)
    }
  })
  return failures
}

// Exact closed forms are claimed only per-variable, only when that variable
// own equation is first-order linear in that variable alone (decoupled).
function decoupledExact(p) {
  if (p.kind !== 'coupled') return [null, null]
  return p.stateSymbols.map((sym, i) => {
    try {
      const scalar = compileExpression(p.rhsStrs[i], [sym])
      const lin = linearForm(scalar.ast)
      if (!lin) return null
      const a = analyticalSolution(scalar.ast, p.t0, p.s0[i])
      return a ? a.fn : null
    } catch { return null }
  })
}

export function solveSystem(p) {
  const failures = []
  const byMethod = {}
  for (const method of p.methods) {
    const rows = solveSystemMethod(p, method)
    if (!rows) return null
    byMethod[method] = rows
    failures.push(...verifySystemRows(p, method, rows).map((x) => `${method}: ${x}`))
  }
  const exactFns = decoupledExact(p)
  let convergence = null
  if (p.convHs && p.convHs.length > 1) {
    const method = p.methods.includes('rk4') ? 'rk4' : p.methods[p.methods.length - 1]
    const runs0 = p.convHs.map((h) => {
      const rows = solveSystemMethod(p, method, h)
      return rows ? rows[rows.length - 1].sNext : null
    })
    if (runs0.every(Boolean)) {
      const bothExact = exactFns[0] && exactFns[1]
      const ref = bothExact ? [exactFns[0](p.tEnd), exactFns[1](p.tEnd)] : runs0[runs0.length - 1]
      const runs = p.convHs.map((h, i) => {
        const error = Math.max(Math.abs(runs0[i][0] - ref[0]), Math.abs(runs0[i][1] - ref[1]))
        const prev = i > 0 ? Math.max(Math.abs(runs0[i - 1][0] - ref[0]), Math.abs(runs0[i - 1][1] - ref[1])) : null
        const order = prev !== null && prev > 0 && error > 0 ? Math.log(prev / error) / Math.log(2) : null
        return { h, yEnd: runs0[i][0], zEnd: runs0[i][1], error, order }
      })
      convergence = { method, runs }
      const expected = { euler: 1, heun: 2, rk4: 4 }[method]
      for (const run of runs) {
        if (run.order !== null && Math.abs(run.order - expected) > 0.75) {
          failures.push(`convergence: observed order ${run.order.toFixed(2)} for ${method} is far from ${expected}`)
        }
      }
    }
  }
  return { p, byMethod, exactFns, convergence, failures }
}

// ---------------------------------------------------------------------------
// Writer (same one-verified-result rules as the scalar engine)
// ---------------------------------------------------------------------------
function displayRows(rows) {
  if (rows.length <= 25) return rows
  return [...rows.slice(0, 6), null, ...rows.slice(-3)]
}

function problemLine(p) {
  const v = p.varName
  if (p.kind === 'second') {
    return `## Problem\n\n$$y'' = ${p.rhsStrs[1]}, \\qquad y(${g(p.t0)}) = ${g(p.s0[0])}, \\qquad y'(${g(p.t0)}) = ${g(p.s0[1])}, \\qquad h = ${g(p.h)} \\ \\text{to}\\ ${v} = ${g(p.tEnd)}$$\n\nSolved by reducing it to the first-order system $y' = w$, $w' = ${p.rhsStrs[1]}$, integrating both variables together, and verifying every stage by re-computation. In the tables the second variable w is labelled y′.`
  }
  return `## Problem\n\n$$\\frac{dy}{d${v}} = ${p.rhsStrs[0]}, \\qquad \\frac{dz}{d${v}} = ${p.rhsStrs[1]}, \\qquad y(${g(p.t0)}) = ${g(p.s0[0])}, \\qquad z(${g(p.t0)}) = ${g(p.s0[1])}, \\qquad h = ${g(p.h)} \\ \\text{to}\\ ${v} = ${g(p.tEnd)}$$`
}

function writeSystem(r) {
  const { p, byMethod, exactFns, convergence, failures } = r
  const v = p.varName
  const [n0, n1] = p.stateNames
  const parts = [problemLine(p)]
  const bothExact = exactFns[0] && exactFns[1]
  if (bothExact) {
    parts.push(`## Exact solution (for comparison)\n\nEach equation is first-order linear in its own variable alone, so each has a known closed-form exact solution; every value below marked "exact" comes from those closed forms, worked out and verified by code (substituted back into its equation, and checked against its initial condition).`)
    const rows0 = byMethod[p.methods[0]]
    const times = [p.t0, ...rows0.map((row) => row.t + row.h)]
    const shownTimes = times.length <= 26 ? times : [...times.slice(0, 6), null, ...times.slice(-3)]
    parts.push(`## Exact values at the step points\n\n| ${v} | Exact y(${v}) | Exact z(${v}) |\n|---|---|---|\n` +
      shownTimes.map((t) => t === null ? '| … | … | … |' : `| ${g(t)} | ${f8(exactFns[0](t))} | ${f8(exactFns[1](t))} |`).join('\n'))
  } else if (p.kind === 'second') {
    parts.push(`## Exact solution — not shown for this equation\n\nNo closed-form exact solution is shown here. RADIUS displays exact closed forms only for decoupled first-order linear equations $y' = Ay + q(t)$; this second-order equation is solved by deterministic numerical integration of its reduced system, with every stage independently re-computed and verified before being shown. Nothing below claims to be exact.`)
  } else {
    parts.push(`## Exact solution — not shown for this system\n\nNo closed-form exact solution is shown here. RADIUS displays exact closed forms only when each variable own equation is first-order linear in that variable alone; this coupled system is integrated numerically as a whole, with every stage independently re-computed and verified before being shown. Nothing below claims to be exact.`)
  }
  const formulas = {
    euler: `$$s_{n+1} = s_n + h\\,F(${v}_n, s_n)$$ applied to both variables together`,
    heun: `Predictor: $s^{\\text{pred}} = s_n + h\\,F(${v}_n, s_n)$ · Corrector: $s_{n+1} = s_n + \\tfrac{h}{2}\\big[F(${v}_n, s_n) + F(${v}_n+h,\\, s^{\\text{pred}})\\big]$`,
    rk4: `$$k_1=F(${v}_n,s_n),\\ k_2=F(${v}_n+\\tfrac h2,\\,s_n+\\tfrac h2k_1),\\ k_3=F(${v}_n+\\tfrac h2,\\,s_n+\\tfrac h2k_2),\\ k_4=F(${v}_n+h,\\,s_n+hk_3)$$`,
  }
  for (const method of p.methods) {
    const rows = byMethod[method]
    parts.push(`## ${METHOD_NAME[method]} with h = ${g(p.h)}\n\n${formulas[method]}`)
    const shown = displayRows(rows)
    if (method === 'rk4') {
      parts.push([`| n | tₙ | ${n0}ₙ | ${n1}ₙ | ${n0}ₙ₊₁ | ${n1}ₙ₊₁ |`, '|---|---|---|---|---|---|',
        ...shown.map((row) => row ? `| ${row.n + 1} | ${f8(row.t)} | ${f8(row.s[0])} | ${f8(row.s[1])} | ${f8(row.sNext[0])} | ${f8(row.sNext[1])} |` : '| … | … | … | … | … | … |')].join('\n'))
      const s = rows[0]
      parts.push(`First step stage coordinates: $k_1$ at $(${g(s.t)}, ${f8(s.s[0])}, ${f8(s.s[1])})$; $k_2$ at $(${g(s.t + s.h / 2)}, ${f8(s.s2[0])}, ${f8(s.s2[1])})$; $k_3$ at $(${g(s.t + s.h / 2)}, ${f8(s.s3[0])}, ${f8(s.s3[1])})$; $k_4$ at $(${g(s.t + s.h)}, ${f8(s.s4[0])}, ${f8(s.s4[1])})$.`)
    } else if (method === 'heun') {
      parts.push([`| n | tₙ | ${n0}ₙ | ${n1}ₙ | predictor ${n0} | predictor ${n1} | corrected ${n0}ₙ₊₁ | corrected ${n1}ₙ₊₁ |`, '|---|---|---|---|---|---|---|---|',
        ...shown.map((row) => row ? `| ${row.n + 1} | ${f8(row.t)} | ${f8(row.s[0])} | ${f8(row.s[1])} | ${f8(row.sPred[0])} | ${f8(row.sPred[1])} | ${f8(row.sNext[0])} | ${f8(row.sNext[1])} |` : '| … | … | … | … | … | … | … | … |')].join('\n'))
    } else {
      parts.push([`| n | tₙ | ${n0}ₙ | ${n1}ₙ | ${n0}ₙ₊₁ | ${n1}ₙ₊₁ |`, '|---|---|---|---|---|---|',
        ...shown.map((row) => row ? `| ${row.n + 1} | ${f8(row.t)} | ${f8(row.s[0])} | ${f8(row.s[1])} | ${f8(row.sNext[0])} | ${f8(row.sNext[1])} |` : '| … | … | … | … | … | … | … | … |')].join('\n'))
    }
    if (shown.includes(null)) parts.push(`_…middle steps omitted from the table; they were all computed and verified the same way._`)
  }
  if (bothExact) {
    parts.push(`## Errors at ${v} = ${g(p.tEnd)}\n\n| Method | Variable | Numerical | Exact | Absolute error |\n|---|---|---|---|---|` +
      p.methods.map((method) => {
        const end = byMethod[method][byMethod[method].length - 1].sNext
        return [0, 1].map((i) => {
          const ex = exactFns[i](p.tEnd)
          return `\n| ${METHOD_NAME[method]} | ${p.stateNames[i]} | ${f8(end[i])} | ${f8(ex)} | ${Math.abs(end[i] - ex).toExponential(4)} |`
        }).join('')
      }).join(''))
  }
  if (convergence) {
    parts.push(`## Convergence study (${METHOD_NAME[convergence.method]})\n\nObserved order $p = \\log\\big(E(h)/E(h/2)\\big)/\\log 2$ on the larger of the two variables errors, all errors at the same point ${v} = ${g(p.tEnd)}${bothExact ? ' against the exact solutions' : ' against the finest run'} — calculated from the results, not assumed.\n\n| h | ${n0}(${g(p.tEnd)}) | ${n1}(${g(p.tEnd)}) | Max absolute error | Error reduction ratio | Observed order p |\n|---|---|---|---|---|---|` +
      convergence.runs.map((run, i) => {
        const ratio = i > 0 && run.error > 0 ? convergence.runs[i - 1].error / run.error : null
        return `\n| ${g(run.h)} | ${f8(run.yEnd)} | ${f8(run.zEnd)} | ${run.error.toExponential(4)} | ${ratio === null ? '—' : ratio.toFixed(2)} | ${run.order === null ? '—' : run.order.toFixed(2)} |`
      }).join(''))
  }
  if (failures.length) {
    parts.push(`**Do not rely on this result: independent verification disagreed (${failures.slice(0, 4).join('; ')}${failures.length > 4 ? '; …' : ''}).**`)
    return parts.join('\n\n')
  }
  const series = []
  if (bothExact) {
    for (let i = 0; i < 2; i++) {
      const pts = []
      for (let k = 0; k <= 40; k++) { const t = p.t0 + (p.tEnd - p.t0) * k / 40; pts.push([Number(t.toFixed(8)), Number(exactFns[i](t).toFixed(8))]) }
      series.push({ name: `${p.stateNames[i]} exact`, points: pts, line: true, markers: false })
    }
  }
  for (const method of p.methods) {
    const rows = byMethod[method]
    for (let i = 0; i < 2; i++) {
      series.push({
        name: `${p.stateNames[i]} ${METHOD_SHORT[method]}`,
        points: [[Number(p.t0.toFixed(8)), Number(p.s0[i].toFixed(8))], ...rows.map((row) => [Number((row.t + row.h).toFixed(8)), Number(row.sNext[i].toFixed(8))])],
        line: true,
      })
    }
  }
  const graph = { type: 'graph', title: p.kind === 'second' ? 'Second-order solution compared across methods' : 'Coupled solution compared across methods', xlabel: `${v} (${v === 't' ? 'time' : 'x'})`, ylabel: `${n0}, ${n1}`, series }
  parts.push(`## Comparison graph\n\n\`\`\`graph\n${JSON.stringify(graph)}\n\`\`\``)
  if (convergence) {
    const errGraph = {
      type: 'graph',
      title: `${METHOD_SHORT[convergence.method]} max error against step size at ${v} = ${g(p.tEnd)}`,
      xlabel: 'h step size', ylabel: 'max absolute error',
      series: [{ name: `${METHOD_NAME[convergence.method]} max absolute error`, points: [...convergence.runs].reverse().map((run) => [Number(run.h.toFixed(8)), Number(run.error.toFixed(10))]), line: true }],
    }
    parts.push(`## Error against step size\n\n\`\`\`graph\n${JSON.stringify(errGraph)}\n\`\`\``)
  }
  parts.push(`## Final answer\n\n` + p.methods.map((method) => {
    const end = byMethod[method][byMethod[method].length - 1].sNext
    return `$$\\boxed{y(${g(p.tEnd)}) \\approx ${f5(end[0])},\\qquad ${n1}(${g(p.tEnd)}) \\approx ${f5(end[1])} \\quad (${METHOD_NAME[method]},\\ h = ${g(p.h)})}$$`
  }).join('\n\n'))
  parts.push(`_Every number above was computed by code and then re-computed independently (each Heun predictor/corrector and each RK4 stage) before being shown._`)
  return parts.join('\n\n')
}

function writeSystemFailure(p) {
  const parts = [problemLine(p)]
  parts.push(`## Explicit stepping could not be completed\n\nStepping this system with h = ${g(p.h)} made the computed values overflow (run to infinity), so no reliable table or final answer can be shown for this step size. This usually means the system is **stiff** at this h (a fast-decaying part that explicit methods can only follow with very small steps) or that a solution blows up inside the interval. Stability is not accuracy: the step must first be small enough to be stable, and only then does accuracy improve as h shrinks. Try again with a much smaller step size, or a shorter interval, and check by halving h whether the values settle. No numbers are presented here, because none computed this way at this h could be trusted.`)
  return parts.join('\n\n')
}

export function checkOdeSystem(question) {
  const p = parseSystemQuestion(question)
  if (!p) return null
  const r = solveSystem(p)
  if (!r) return { text: writeSystemFailure(p), flagged: true, result: null }
  return { text: writeSystem(r), flagged: r.failures.length > 0, result: r }
}
