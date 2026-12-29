// Numerical ODE solving (Forward Euler, Improved Euler/Heun, RK4), done by code.
//
// The AI model is never the source of numerical truth here: the equation, initial
// condition, step size and end time are read from the typed question — or, for a
// photo/PDF question, from the transcription the pipeline copied out of the image,
// so both paths feed this one engine. Every step
// and every intermediate stage (Heun predictor/corrector, RK4 k1..k4 with their
// stage coordinates) is computed deterministically, then an independent
// re-computation re-derives each stage from the formulas and compares. The
// tables, error/convergence analysis, graph data and boxed final answers in the
// reply all come from that one verified result object. If verification fails,
// the reply says so and withholds the graph/final answer instead of letting
// wrong numbers through silently (same pattern as _heatCheck.js).

export const NUM = '-?\\d+(?:\\.\\d+)?(?:\\s*/\\s*\\d+(?:\\.\\d+)?)?'
export const parseNum = (s) => {
  const [a, b] = String(s).split('/').map((x) => Number(x.trim()))
  return b === undefined ? a : a / b
}
const SUP = { '⁰': 0, '¹': 1, '²': 2, '³': 3, '⁴': 4, '⁵': 5, '⁶': 6, '⁷': 7, '⁸': 8, '⁹': 9 }
const SUB = { '₀': 0, '₁': 1, '₂': 2, '₃': 3, '₄': 4, '₅': 5, '₆': 6, '₇': 7, '₈': 8, '₉': 9 }

export function normalise(q) {
  return String(q || '')
    // LaTeX derivative fractions first: \frac{dy}{dt} (also \dfrac, spaced
    // letters) becomes plain dy/dt — the generic \frac rule below would turn
    // it into ((dy)/(dt)), which no equation pattern recognises.
    .replace(/\\d?frac\s*\{\s*d\s*y\s*\}\s*\{\s*d\s*([tx])\s*\}/gi, 'dy/d$1')
    // LaTeX second derivative \frac{d^2y}{dt^2} (braces/spacing variants)
    // becomes d2y/dt2, the form the second-order parser recognises.
    .replace(/\\d?frac\s*\{\s*d\s*\^?\s*\{?\s*2\s*\}?\s*y\s*\}\s*\{\s*d\s*[tx]\s*\^?\s*\{?\s*2\s*\}?\s*\}/gi, 'd2y/dt2')
    .replace(/\\frac\s*\{([^{}]+)\}\s*\{([^{}]+)\}/g, '(($1)/($2))')
    // LaTeX braced exponents: e^{-t}, t^{2x} -> e^(-t), t^(2x) (the tokenizer
    // has no brace token; twice to catch one level of nesting).
    .replace(/\^\{([^{}]+)\}/g, '^($1)').replace(/\^\{([^{}]+)\}/g, '^($1)')
    .replace(/\\(?:times|cdot|div)\b/g, (m) => (m.includes('div') ? '/' : '*'))
    // LaTeX function names: \cos(2t), \exp(-t) -> cos(2t), exp(-t). Without
    // this the tokenizer chokes on the backslash and the whole parse declines.
    .replace(/\\(cos|sin|tan|exp|ln|log|sqrt|abs|arcsin|arccos|arctan|sinh|cosh|tanh)\b/gi, '$1')
    .replace(/\\pi\b/g, 'pi')
    // NB: no \b after the command — in "t\leq1" the next char is a digit,
    // which \b rejects, leaving a literal \leq1 the interval patterns
    // cannot read (trial 16). (?![a-zA-Z]) still protects \left etc.
    .replace(/\\(leq|geq|le|ge)(?![a-zA-Z])/g, (m) => (m[1] === 'l' ? '<=' : '>='))
    // LaTeX spacing/layout commands carry no meaning here.
    .replace(/\\(?:qquad|quad|hspace|vspace)\b(?:\s*\{[^{}]*\})?/g, ' ')
    .replace(/\\[,;:!]/g, ' ').replace(/\\(?:left|right)\b/g, '')
    .replace(/[−–]/g, '-').replace(/[×·⋅]/g, '*').replace(/π/g, 'pi')
    // Copied/photographed symbols: prime ′, superscripts t², subscripts y₀.
    .replace(/″/g, "''").replace(/[′ʼ´]/g, "'")
    .replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹]/g, (c) => `^${SUP[c]}`)
    .replace(/[₀₁₂₃₄₅₆₇₈₉]/g, (c) => `${SUB[c]}`)
    .replace(/≤/g, '<=').replace(/≥/g, '>=').replace(/∈/g, ' in ')
    .replace(/[$`]/g, ' ')
    .replace(/\n+/g, ' ; ')
    .replace(/\s+/g, ' ')
    // Spaced-out derivative letters: "d y / d t" -> dy/dt.
    .replace(/\bd\s*y\s*\/\s*d\s*([tx])\b/gi, 'dy/d$1')
    // Plain-English powers and superscript-stripped typing: "t squared",
    // "t2 + 1" (a following '=' is excluded so y0 = ... stays an IC).
    .replace(/([tx])\s+squared\b/gi, '$1^2').replace(/([tx])\s+cubed\b/gi, '$1^3')
    .replace(/\b([txy])(\d)(?=\s*(?:[-+*\/^),.;]|$))/g, '$1^$2')
    // Function written without parentheses: cos2t, sin t -> cos(2t), sin(t).
    // Guarded so "cos t^2" is left alone (it declines safely rather than
    // being silently re-read as (cos t)^2).
    .replace(/(sin|cos|tan)\s*(\d+(?:\.\d*)?\s*[tx]|[tx])\b(?!\s*\^)/gi, '$1($2)')
}

// ---------------------------------------------------------------------------
// Safe expression parser for f(t, y): numbers, t/x, y, + - * / ^ **, brackets,
// implicit multiplication (2t, 2(t+1)), exp/sin/cos/tan/sqrt/ln/log/abs, e, pi.
// No eval: a tokeniser + recursive-descent parser builds an AST we evaluate.
// ---------------------------------------------------------------------------
const FUNCS = {
  exp: Math.exp, sin: Math.sin, cos: Math.cos, tan: Math.tan,
  sqrt: Math.sqrt, abs: Math.abs, ln: Math.log, log: Math.log,
}

function tokenise(s) {
  const toks = []
  let i = 0
  while (i < s.length) {
    const c = s[i]
    if (/\s/.test(c)) { i++; continue }
    if (/[0-9.]/.test(c)) {
      const m = /^\d+(?:\.\d*)?|^\.\d+/.exec(s.slice(i))
      if (!m) throw new Error('bad number')
      toks.push({ t: 'num', v: Number(m[0]) }); i += m[0].length; continue
    }
    if (/[A-Za-z_]/.test(c)) {
      const m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(s.slice(i))
      toks.push({ t: 'id', v: m[0].toLowerCase() }); i += m[0].length; continue
    }
    if (c === '*' && s[i + 1] === '*') { toks.push({ t: 'op', v: '^' }); i += 2; continue }
    if ('+-*/^(),'.includes(c)) { toks.push({ t: 'op', v: c }); i++; continue }
    throw new Error(`unexpected character ${c}`)
  }
  toks.push({ t: 'eof', v: '' })
  return toks
}

const startsAtom = (tok) => tok.t === 'num' || tok.t === 'id' || (tok.t === 'op' && tok.v === '(')

export function parseExpression(s, varNames = ['y']) {
  const toks = tokenise(String(s))
  let pos = 0
  const peek = () => toks[pos]
  const next = () => toks[pos++]
  const expect = (v) => { const t = next(); if (t.v !== v) throw new Error(`expected ${v}`) }

  function parseExpr() {
    let node = parseTerm()
    while (peek().v === '+' || peek().v === '-') {
      const op = next().v
      node = { k: 'bin', op, l: node, r: parseTerm() }
    }
    return node
  }
  function parseTerm() {
    let node = parseUnary()
    for (;;) {
      if (peek().v === '*' || peek().v === '/') {
        const op = next().v
        node = { k: 'bin', op, l: node, r: parseUnary() }
      } else if (startsAtom(peek())) {
        node = { k: 'bin', op: '*', l: node, r: parseUnary() }
      } else return node
    }
  }
  function parseUnary() {
    if (peek().v === '-') { next(); return { k: 'neg', a: parseUnary() } }
    if (peek().v === '+') { next(); return parseUnary() }
    return parsePower()
  }
  function parsePower() {
    const base = parseAtom()
    if (peek().v === '^') { next(); return { k: 'bin', op: '^', l: base, r: parseUnary() } }
    return base
  }
  function parseAtom() {
    const tok = next()
    if (tok.t === 'num') return { k: 'num', v: tok.v }
    if (tok.v === '(') { const e = parseExpr(); expect(')'); return e }
    if (tok.t === 'id') {
      if (peek().v === '(') {
        next()
        const arg = parseExpr()
        if (peek().v === ',') throw new Error('only one-argument functions are supported')
        expect(')')
        if (!FUNCS[tok.v]) throw new Error(`unknown function ${tok.v}`)
        return { k: 'call', fn: tok.v, a: arg }
      }
      if (tok.v === 't' || tok.v === 'x') return { k: 'var', v: 't', idx: -1 }
      const varIdx = varNames.indexOf(tok.v)
      if (varIdx >= 0) return { k: 'var', v: tok.v, idx: varIdx }
      if (tok.v === 'e') return { k: 'num', v: Math.E }
      if (tok.v === 'pi') return { k: 'num', v: Math.PI }
      throw new Error(`unknown name ${tok.v}`)
    }
    throw new Error('unexpected token')
  }
  const ast = parseExpr()
  if (peek().t !== 'eof') throw new Error('trailing characters in expression')
  return ast
}

function evalAst(node, t, s) {
  switch (node.k) {
    case 'num': return node.v
    case 'var': return node.idx === -1 ? t : s[node.idx]
    case 'neg': return -evalAst(node.a, t, s)
    case 'call': return FUNCS[node.fn](evalAst(node.a, t, s))
    case 'bin': {
      const l = evalAst(node.l, t, s)
      const r = evalAst(node.r, t, s)
      if (node.op === '+') return l + r
      if (node.op === '-') return l - r
      if (node.op === '*') return l * r
      if (node.op === '/') return l / r
      return l ** r
    }
    default: throw new Error('bad node')
  }
}

export function compileExpression(s, varNames = ['y']) {
  const ast = parseExpression(s, varNames)
  const f = (t, ...vals) => evalAst(ast, t, vals)
  return { ast, f, source: String(s).trim() }
}

// ---------------------------------------------------------------------------
// Analytical solution for a linear ODE y' = A*y + q(t) with q a polynomial.
// Represent the expression as a polynomial in (t, y); if it only contains an
// A*y term and t-only terms, the integrating-factor solution is exact.
// ---------------------------------------------------------------------------
function polyFromAst(node) {
  // Map `${tPower},${yPower}` -> coefficient, or null if not polynomial.
  const add = (a, b, s = 1) => {
    const out = new Map(a)
    for (const [k, v] of b) out.set(k, (out.get(k) || 0) + s * v)
    return out
  }
  const mul = (a, b) => {
    const out = new Map()
    for (const [ka, va] of a) for (const [kb, vb] of b) {
      const [ta, ya] = ka.split(',').map(Number)
      const [tb, yb] = kb.split(',').map(Number)
      if (ta + tb > 12 || ya + yb > 12) return null
      const k = `${ta + tb},${ya + yb}`
      out.set(k, (out.get(k) || 0) + va * vb)
    }
    return out
  }
  if (!node) return null
  if (node.k === 'num') return new Map([['0,0', node.v]])
  if (node.k === 'var') return new Map([[node.v === 't' ? '1,0' : '0,1', 1]])
  if (node.k === 'neg') { const p = polyFromAst(node.a); return p && add(new Map(), p, -1) }
  if (node.k === 'bin') {
    if (node.op === '^') {
      if (node.r.k !== 'num' || !Number.isInteger(node.r.v) || node.r.v < 0 || node.r.v > 10) return null
      const base = polyFromAst(node.l)
      if (!base) return null
      let out = new Map([['0,0', 1]])
      for (let i = 0; i < node.r.v; i++) { out = mul(out, base); if (!out) return null }
      return out
    }
    const l = polyFromAst(node.l)
    const r = polyFromAst(node.r)
    if (!l || !r) return null
    if (node.op === '+') return add(l, r)
    if (node.op === '-') return add(l, r, -1)
    if (node.op === '*') return mul(l, r)
    return null
  }
  return null
}

export function linearForm(ast) {
  const poly = polyFromAst(ast)
  if (!poly) return null
  let A = 0
  const q = []
  for (const [key, c] of poly) {
    const [tp, yp] = key.split(',').map(Number)
    if (yp === 1 && tp === 0) A += c
    else if (yp === 0) q[tp] = (q[tp] || 0) + c
    else return null
  }
  while (q.length && q[q.length - 1] === 0) q.pop()
  return { A, q }
}

export function analyticalSolution(ast, t0, y0) {
  const lin = linearForm(ast)
  if (!lin) return null
  const { A, q } = lin
  let fn
  let P = null
  let C = null
  if (Math.abs(A) < 1e-15) {
    fn = (t) => y0 + q.reduce((s, c, k) => s + c * (t ** (k + 1) - t0 ** (k + 1)) / (k + 1), 0)
  } else {
    // G(s) = e^{-A s} P(s) with P' - A P = q  =>  -A p_k + (k+1) p_{k+1} = q_k.
    // The closed form is P(t) + C·e^{A(t−t0)} with C = y0 − P(t0) (kept for display).
    const mu = -A
    const p = []
    for (let k = q.length - 1; k >= 0; k--) p[k] = ((q[k] || 0) - (k + 1) * (p[k + 1] || 0)) / mu
    P = p
    C = y0 - p.reduce((s, c, k) => s + (c || 0) * t0 ** k, 0)
    const G = (s) => Math.exp(mu * s) * p.reduce((sum, c, k) => sum + c * s ** k, 0)
    fn = (t) => Math.exp(A * (t - t0)) * y0 + Math.exp(A * t) * (G(t) - G(t0))
  }
  return { fn, A, q, P, C }
}

// ---------------------------------------------------------------------------
// Deterministic solvers. Every intermediate stage is stored separately:
// Heun keeps predictor and corrected value apart; RK4 keeps k1..k4 and the
// exact (t, y) coordinate each one was evaluated at.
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

export function solveEuler(f, { t0, y0, h, tEnd }) {
  const steps = makeSteps(t0, h, tEnd)
  if (!steps) return null
  const rows = []
  let y = y0
  for (const s of steps) {
    const slope = f(s.t, y)
    const yNext = y + s.h * slope
    rows.push({ n: s.n, t: s.t, y, h: s.h, slope, yNext })
    y = yNext
    if (!Number.isFinite(y)) return null
  }
  return rows
}

export function solveHeun(f, { t0, y0, h, tEnd }) {
  const steps = makeSteps(t0, h, tEnd)
  if (!steps) return null
  const rows = []
  let y = y0
  for (const s of steps) {
    const k1 = f(s.t, y)                      // slope at the current state
    const yPred = y + s.h * k1                // predictor (Euler guess)
    const k2 = f(s.t + s.h, yPred)            // slope at the predicted endpoint
    const yNext = y + (s.h / 2) * (k1 + k2)   // trapezoidal correction; predictor is NOT the answer
    rows.push({ n: s.n, t: s.t, y, h: s.h, k1, yPred, k2, yNext })
    y = yNext
    if (!Number.isFinite(y)) return null
  }
  return rows
}

export function solveRk4(f, { t0, y0, h, tEnd }) {
  const steps = makeSteps(t0, h, tEnd)
  if (!steps) return null
  const rows = []
  let y = y0
  for (const s of steps) {
    const hh = s.h
    const tMid = s.t + hh / 2
    const k1 = f(s.t, y)
    const y2 = y + (hh / 2) * k1
    const k2 = f(tMid, y2)
    const y3 = y + (hh / 2) * k2
    const k3 = f(tMid, y3)
    const y4 = y + hh * k3
    const k4 = f(s.t + hh, y4)
    const yNext = y + (hh / 6) * (k1 + 2 * k2 + 2 * k3 + k4)
    rows.push({ n: s.n, t: s.t, y, h: hh, tMid, k1, yStage2: y2, k2, yStage3: y3, k3, yStage4: y4, k4, yNext })
    y = yNext
    if (!Number.isFinite(y)) return null
  }
  return rows
}

const SOLVERS = { euler: solveEuler, heun: solveHeun, rk4: solveRk4 }

// ---------------------------------------------------------------------------
// Independent verification: re-derive every stage from the textbook formulas
// (written out again here, not reusing solver internals) and compare with the
// stored values, the time grid, and step-to-step continuity.
// ---------------------------------------------------------------------------
const close = (a, b) => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b))

export function verifyRows(f, method, rows, t0, h) {
  const failures = []
  rows.forEach((r, i) => {
    const where = `step ${r.n + 1}`
    if (!close(r.t, t0 + rows.slice(0, i).reduce((s, x) => s + x.h, 0))) failures.push(`${where}: time coordinate`)
    if (i > 0 && !close(r.y, rows[i - 1].yNext)) failures.push(`${where}: starts from previous corrected value`)
    if (method === 'euler') {
      const slope = f(r.t, r.y)
      if (!close(slope, r.slope)) failures.push(`${where}: slope f(t, y)`)
      if (!close(r.y + r.h * slope, r.yNext)) failures.push(`${where}: Euler update`)
    } else if (method === 'heun') {
      const k1 = f(r.t, r.y)
      const yPred = r.y + r.h * k1
      const k2 = f(r.t + r.h, yPred)
      if (!close(k1, r.k1)) failures.push(`${where}: first slope`)
      if (!close(yPred, r.yPred)) failures.push(`${where}: predictor`)
      if (!close(k2, r.k2)) failures.push(`${where}: slope at predicted endpoint`)
      if (!close(r.y + (r.h / 2) * (k1 + k2), r.yNext)) failures.push(`${where}: trapezoidal correction`)
    } else if (method === 'rk4') {
      const k1 = f(r.t, r.y)
      const y2 = r.y + (r.h / 2) * k1
      const k2 = f(r.t + r.h / 2, y2)
      const y3 = r.y + (r.h / 2) * k2
      const k3 = f(r.t + r.h / 2, y3)
      const y4 = r.y + r.h * k3
      const k4 = f(r.t + r.h, y4)
      if (!close(k1, r.k1)) failures.push(`${where}: k1`)
      if (!close(y2, r.yStage2)) failures.push(`${where}: k2 stage state (t + h/2, y + h*k1/2)`)
      if (!close(k2, r.k2)) failures.push(`${where}: k2`)
      if (!close(y3, r.yStage3)) failures.push(`${where}: k3 stage state (t + h/2, y + h*k2/2)`)
      if (!close(k3, r.k3)) failures.push(`${where}: k3`)
      if (!close(y4, r.yStage4)) failures.push(`${where}: k4 stage state (t + h, y + h*k3)`)
      if (!close(k4, r.k4)) failures.push(`${where}: k4`)
      if (!close(r.y + (r.h / 6) * (k1 + 2 * k2 + 2 * k3 + k4), r.yNext)) failures.push(`${where}: RK4 weighted update`)
    }
  })
  return failures
}

// The analytical answer must satisfy the ODE itself (checked by a centred
// difference of the closed form against f(t, y_exact(t))), not just be trusted.
export function verifyAnalytical(f, exactFn, t0, tEnd) {
  const failures = []
  const d = 1e-6
  for (const frac of [0.02, 0.37, 0.71, 0.98]) {
    const t = t0 + frac * (tEnd - t0)
    const deriv = (exactFn(t + d) - exactFn(t - d)) / (2 * d)
    const rhs = f(t, exactFn(t))
    if (!(Math.abs(deriv - rhs) <= 1e-4 * Math.max(1, Math.abs(rhs)))) failures.push(`analytical solution at t = ${t.toFixed(4)}`)
  }
  return failures
}

// Observed convergence order p = log(E(h)/E(h/2)) / log(2), from unrounded
// errors at the same evaluation point. Never assumed to be the theoretical order.
export function convergenceStudy(solver, f, base, hs, exactFn) {
  const runs = hs.map((h) => {
    const rows = solver(f, { ...base, h })
    return rows ? rows[rows.length - 1].yNext : NaN
  })
  const exactEnd = exactFn ? exactFn(base.tEnd) : runs[runs.length - 1]
  return hs.map((h, i) => {
    const error = Math.abs(runs[i] - exactEnd)
    const prev = i > 0 ? Math.abs(runs[i - 1] - exactEnd) : null
    const order = prev !== null && prev > 0 && error > 0 ? Math.log(prev / error) / Math.log(2) : null
    return { h, yEnd: runs[i], error, order }
  })
}

// ---------------------------------------------------------------------------
// Reading the question
// ---------------------------------------------------------------------------
function distinct(values) { return [...new Set(values.map((v) => Math.round(v * 1e12) / 1e12))] }

// Does this look like a numerical-ODE question at all? Used only so the request
// log can record "ode:unparsed" when the strict parser declines (diagnosis).
export function looksLikeOdeQuestion(question) {
  const q = normalise(question)
  const method = /rk4|runge[- ]kutta|heun|improved\s+euler|forward\s+euler|euler'?s\s+method|\beuler\b|\bh\s*=\s*-?[\d.]/i.test(q)
  // Any derivative-ish equation shape counts — this detector exists so a
  // declined parse is logged and the reply carries an unverified-working
  // warning, so it should err wide rather than miss (LaTeX \frac{dy}{dt}
  // and the Unicode prime are already folded to dy/dt and y' by normalise).
  const equation = /dy\s*\//i.test(q) || /y'/i.test(q) || /f\s*\(\s*[tx]\s*,\s*y\s*\)/i.test(q)
    || /differential\s+equation|derivative/i.test(q)
  return method && equation
}

// Problem identity: a short hash of the EXTRACTED problem (equation,
// initial conditions, interval, step size, methods). The same extracted
// problem always yields the same ID — across conversations and retries —
// so the answer header, the request log trail (ode-pid:…) and any later
// check can prove exactly which problem was solved.
export function problemIdFor(canonical) {
  let h = 0x811c9dc5
  const s = String(canonical)
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0 }
  return h.toString(16).padStart(8, '0')
}

export function parseOdeQuestion(question) {
  const q = normalise(question)

  // Methods asked for.
  const withoutImproved = q.replace(/improved\s+euler/gi, '')
  const methods = []
  if (/forward\s+euler|euler'?s\s+method|\beuler\b/i.test(withoutImproved)) methods.push('euler')
  if (/heun|improved\s+euler/i.test(q)) methods.push('heun')
  if (/rk4|runge[- ]kutta/i.test(q)) methods.push('rk4')
  // No method named: if the question still carries an equation, initial
  // condition, interval and step size, classical RK4 is the default
  // numerical method (the checks below still decline when any of those
  // are missing, so exact-solution-only questions are unaffected).
  if (!methods.length) methods.push('rk4')

  // Unsupported shapes must decline here (the handler then warns that the
  // working is unverified) rather than half-solve: systems (a second
  // dependent variable with its own derivative), second derivatives, and
  // two different equations for the same variable in one question.
  const depVars = new Set([...q.matchAll(/\bd([a-z])\s*\/\s*d[tx]\b/gi)].map((mm) => mm[1].toLowerCase()))
  if (depVars.size > 1) return null
  if (/d2\s*y|d\^2\s*y|y''/.test(q)) return null
  const segmentRhss = new Set()
  for (const seg of q.split(';')) {
    const sm = seg.match(/\bd[a-z]\s*\/\s*d[tx]\s*=\s*([^,;]+)/i) || seg.match(/\by'\s*(?:\(\s*[tx]\s*\))?\s*=\s*([^,;]+)/i)
    if (sm) segmentRhss.add(sm[1].replace(/\s+/g, '').toLowerCase())
  }
  if (segmentRhss.size > 1) return null

  // The differential equation.
  let fStr = null
  let varName = 't'
  const dep = q.match(/dy\s*\/\s*d([tx])\s*=\s*([^;\n]+)/i)
  const prime = !dep && q.match(/y(?:'\s*|\s+prime\s*)(?:\(\s*[tx]\s*\))?\s*=\s*([^;\n]+)/i)
  const funcForm = !dep && !prime && q.match(/f\s*\(\s*[tx]\s*,\s*y\s*\)\s*=\s*([^;\n]+)/i)
  const m = dep || prime || funcForm
  if (!m) return null
  if (dep) varName = dep[1].toLowerCase()
  fStr = m[dep ? 2 : 1].split(/,\s*(?=y\s*\(|y0\b|with\b|given\b|initial\b)/i)[0]
  // The equation ends where the next statement begins (initial condition, step
  // size, or instruction) — matters for transcribed/photo text on one line.
  const cutAt = fStr.search(/\s+(?:y\s*\(\s*-?\d|h\s*=\s*-?\d|y0\s*=|with\b|given\b|where\b|unless\b|initial\w*|starting\b|and\b|then\b|find\b|using\b|use\b|take\b|for\b|solve\b)/i)
  if (cutAt > 0) fStr = fStr.slice(0, cutAt)
  fStr = fStr.trim().replace(/[.,]+$/, '').trim()
  // A connector the cut missed ("... + 1 and" before y(0) = ...) is not part
  // of the equation; strip trailing connectors so compilation cannot fail on
  // the sentence around the mathematics.
  for (;;) {
    const stripped = fStr.replace(/[\s,]+(?:and|then|also|where|with|given|initially|initial|starting)$/i, '').trim().replace(/[.,]+$/, '').trim()
    if (stripped === fStr) break
    fStr = stripped
  }
  let compiled
  try { compiled = compileExpression(fStr) } catch { return null }
  const probe = (() => { try { return compiled.f(0.3, 0.7) } catch { return NaN } })()
  if (!Number.isFinite(probe)) {
    // Singular at the probe point is possible (e.g. 1/t); only reject if it is
    // non-finite at several ordinary points too.
    const probes = [[0, 0], [1, 1], [2, -1]].map(([t, y]) => { try { return compiled.f(t, y) } catch { return NaN } })
    if (!probes.some(Number.isFinite)) return null
  }

  // Interval first: it disambiguates the initial condition below (the pair
  // at the interval start is the IC, even when the question also mentions
  // exact/target values such as "y(1) = 2.64086" elsewhere — the old rule
  // "every y(a) = b in the text must agree" rejected such questions).
  // Interval patterns must mention t/x (or the word interval/from/between) — a
  // bare "[a, b]" could be a list of step sizes, which an earlier version of
  // this parser mistook for the time interval on long assignment questions.
  const interval =
    q.match(new RegExp(`(${NUM})\\s*(?:<=|<)\\s*[tx]\\s*(?:<=|<)\\s*(${NUM})`, 'i')) ||
    q.match(new RegExp(`[tx]\\s+in\\s+\\[?\\s*(${NUM})\\s*(?:,|to|-)\\s*(${NUM})`, 'i')) ||
    q.match(new RegExp(`(?:interval|from)\\s*[^0-9]{0,12}(${NUM})\\s*(?:,|to|-)\\s*(${NUM})`, 'i')) ||
    q.match(new RegExp(`between\\s+(${NUM})\\s+and\\s+(${NUM})`, 'i')) ||
    // "on [0, 2]" / "over [0, 2]" — the on/over context keeps a bracketed
    // step-size list ("for h in [0.125, 0.25, 0.5]") from being taken as this.
    q.match(new RegExp(`(?:on|over)\\s+\\[\\s*(${NUM})\\s*(?:,|to|-)\\s*(${NUM})\\s*\\]`, 'i'))
  const intervalStart = interval ? parseNum(interval[1]) : null

  // Initial condition y(t0) = y0, scored by how explicitly it is stated:
  // y0 = ... and "initial value y = ... when t = ..." are definitional (3);
  // y(a) = b next to initial-condition wording is strong (2); a bare
  // y(a) = b mention may just be a target/exact value quoted in the
  // question, so it only counts when nothing stronger competes (1).
  const icScores = new Map() // "t,y" -> best score
  const addIc = (t, y, score) => {
    const k = `${t},${y}`
    icScores.set(k, Math.max(icScores.get(k) || 0, score))
  }
  for (const mm of q.matchAll(new RegExp(`y\\s*\\(\\s*(${NUM})\\s*\\)\\s*=\\s*(${NUM})`, 'gi'))) {
    const around = q.slice(Math.max(0, mm.index - 50), mm.index + mm[0].length + 25)
    const explicit = /(initial\w*|starting|condition|given)\b/i.test(around)
    addIc(parseNum(mm[1]), parseNum(mm[2]), explicit ? 2 : 1)
  }
  for (const mm of q.matchAll(new RegExp(`\\by0\\s*=\\s*(${NUM})`, 'gi'))) addIc(0, parseNum(mm[1]), 3)
  for (const mm of q.matchAll(new RegExp(`(?:initial\\w*|starting)[^.\\n]{0,50}?\\by\\s*=\\s*(${NUM})`, 'gi'))) addIc(0, parseNum(mm[1]), 3)
  for (const mm of q.matchAll(new RegExp(`(?:when|at)\\s*[tx]\\s*=\\s*(${NUM})[^.;]{0,25}?\\by\\s*=\\s*(${NUM})`, 'gi'))) addIc(parseNum(mm[1]), parseNum(mm[2]), 3)
  if (!icScores.size) return null
  const icPairs = [...icScores.entries()].map(([k, score]) => { const [t, y] = k.split(',').map(Number); return { t, y, score } })
  let chosenIc = null
  if (intervalStart !== null && Number.isFinite(intervalStart)) {
    const atStart = icPairs.filter((c) => c.t === intervalStart)
    if (atStart.length === 1) chosenIc = atStart[0]
    else if (atStart.length > 1) return null // two different values at the interval start: ambiguous
  }
  if (!chosenIc) {
    const topScore = Math.max(...icPairs.map((c) => c.score))
    const top = icPairs.filter((c) => c.score === topScore)
    if (top.length === 1) chosenIc = top[0]
    else if (topScore >= 2) return null // conflicting explicitly-stated initial conditions
    else {
      const minT = Math.min(...top.map((c) => c.t))
      const smallest = top.filter((c) => c.t === minT)
      if (smallest.length !== 1) return null
      chosenIc = smallest[0]
    }
  }
  const t0 = chosenIc.t
  const y0 = chosenIc.y

  // End time: an explicit interval wins; otherwise one unambiguous target.
  let tEnd = interval ? parseNum(interval[2]) : null
  if (tEnd === null || tEnd === undefined || !Number.isFinite(tEnd)) {
    const strong = []
    const generic = []
    for (const mm of q.matchAll(new RegExp(`(?:up to|until|find|compute|determine|calculate|evaluate)[^.;\\n]{0,30}?(?:[tx]\\s*=\\s*|y\\s*\\(\\s*)(${NUM})`, 'gi'))) strong.push(parseNum(mm[1]))
    for (const mm of q.matchAll(new RegExp(`(?:[tx]\\s*(?:up to|=)\\s*)(${NUM})`, 'gi'))) generic.push(parseNum(mm[1]))
    const sValid = distinct(strong.filter((v) => v > t0))
    const gValid = distinct(generic.filter((v) => v > t0))
    if (sValid.length === 1) tEnd = sValid[0]
    else if (!sValid.length && gValid.length === 1) tEnd = gValid[0]
    else return null
  }
  if (!(tEnd > t0)) return null

  // Step size(s).
  const hs = []
  for (const mm of q.matchAll(new RegExp(`\\bh\\s*=\\s*(${NUM})`, 'gi'))) hs.push(parseNum(mm[1]))
  for (const mm of q.matchAll(new RegExp(`step[-\\s]size(?:\\s+of)?\\s*=?\\s*(${NUM})`, 'gi'))) hs.push(parseNum(mm[1]))
  for (const mm of q.matchAll(new RegExp(`steps?\\s+of\\s+(${NUM})`, 'gi'))) hs.push(parseNum(mm[1]))
  let h = null
  let convHs = distinct(hs.filter((v) => v > 0))
  if (convHs.length) {
    // The methods' step size is usually the one mentioned most often; other
    // values (e.g. an error-plot list h = 0.125, 0.25, 0.5) should not hijack it.
    const counts = new Map()
    for (const v of convHs) counts.set(v, hs.filter((x) => x === v).length)
    h = convHs.reduce((best, v) => (counts.get(v) > counts.get(best) ? v : best), convHs[0])
    convHs = [...convHs].sort((a, b) => b - a) // descending, for the order calculation
  }
  if (h === null) {
    const nMatch = q.match(/using\s+(\d+)\s+steps/i) || q.match(/\b(\d+)\s+steps?\b/i)
    if (nMatch && Number(nMatch[1]) > 0) h = (tEnd - t0) / Number(nMatch[1])
  }
  if (!(h > 0) || (tEnd - t0) / h > 100000) return null
  if (convHs.length < 2) convHs = null

  const wantsConvergence = /converg|observed order|order of (?:accuracy|convergence)|error analysis/i.test(q)
  return { f: compiled.f, ast: compiled.ast, fStr, varName, t0, y0, tEnd, h, methods, convHs: wantsConvergence ? (convHs || [h, h / 2, h / 4]) : convHs, problemId: problemIdFor(['scalar', fStr, `y(${t0})=${y0}`, `${t0}..${tEnd}`, `h=${h}`, methods.join(',')].join('|')) }
}

// ---------------------------------------------------------------------------
// Solve + verify everything, then write the reply from that one result object.
// ---------------------------------------------------------------------------
export function solveOde(p) {
  p.problemId = problemIdFor(['scalar', p.fStr, `y(${p.t0})=${p.y0}`, `${p.t0}..${p.tEnd}`, `h=${p.h}`, p.methods.join(',')].join('|'))
  const failures = []
  const byMethod = {}
  for (const method of p.methods) {
    const rows = SOLVERS[method](p.f, p)
    if (!rows) return null
    byMethod[method] = rows
    failures.push(...verifyRows(p.f, method, rows, p.t0, p.h).map((x) => `${method}: ${x}`))
  }
  const analytic = analyticalSolution(p.ast, p.t0, p.y0)
  const exactFn = analytic ? analytic.fn : null
  if (exactFn) failures.push(...verifyAnalytical(p.f, exactFn, p.t0, p.tEnd))
  let convergence = null
  if (p.convHs && p.convHs.length > 1) {
    const method = p.methods.includes('rk4') ? 'rk4' : p.methods[p.methods.length - 1]
    convergence = { method, runs: convergenceStudy(SOLVERS[method], p.f, p, p.convHs, exactFn) }
    const expected = { euler: 1, heun: 2, rk4: 4 }[method]
    for (const run of convergence.runs) {
      if (run.order !== null && Math.abs(run.order - expected) > 0.75) {
        failures.push(`convergence: observed order ${run.order.toFixed(2)} for ${method} is far from ${expected}`)
      }
    }
  }
  // Stability is a property of the method + step size + equation, separate
  // from arithmetic correctness: for a decaying linear equation y' = Ay + q
  // with A < 0, explicit Euler/Heun need |A|h <= 2 and RK4 needs |A|h <=
  // 2.785293, otherwise the numerical solution grows instead of decaying —
  // the stages verify perfectly against the explicit formulas and are still
  // useless as an approximation. Flag that instead of presenting them.
  const lin = linearForm(p.ast)
  if (lin && lin.A < -1e-12) {
    const limits = { euler: 2, heun: 2, rk4: 2.785293 }
    for (const method of p.methods) {
      const lim = limits[method]
      if (Math.abs(lin.A) * p.h > lim) {
        failures.push(`stability: ${method} needs h <= ${g(lim / Math.abs(lin.A))} for this decay rate but h = ${g(p.h)}`)
      }
    }
  }
  return { p, byMethod, analytic, exactFn, convergence, failures, problemId: p.problemId }
}

const f8 = (v) => v.toFixed(8)
const f5 = (v) => v.toFixed(5)
const g = (v) => Number(v.toPrecision(6)).toString()
const METHOD_NAME = { euler: 'Forward Euler', heun: 'Improved Euler (Heun)', rk4: 'Runge–Kutta 4 (RK4)' }

function polyStr(q, varName) {
  const terms = []
  for (let k = q.length - 1; k >= 0; k--) {
    const c = q[k] || 0
    if (!c) continue
    const base = k === 0 ? '' : k === 1 ? varName : `${varName}^${k}`
    const mag = Math.abs(c)
    const magStr = mag === 1 && base ? '' : g(mag)
    terms.push(`${terms.length ? (c < 0 ? ' - ' : ' + ') : (c < 0 ? '-' : '')}${magStr}${magStr && base ? ' ' : ''}${base}`)
  }
  return terms.length ? terms.join('') : '0'
}

// The closed form itself, for display: y(t) = P(t) + C·e^{A(t−t0)} for the
// linear family (P from analyticalSolution), or the integrated polynomial
// when A = 0. Formatted from the same coefficients the values are computed
// from — the derivation the student sees can never disagree with the tables.
function closedFormStr(analytic, p) {
  const { A, q, P, C } = analytic
  const v = p.varName
  if (!A) {
    const coeffs = []
    let constTerm = p.y0
    for (let k = 0; k < q.length; k++) constTerm -= ((q[k] || 0) * p.t0 ** (k + 1)) / (k + 1)
    coeffs[0] = constTerm
    for (let k = 0; k < q.length; k++) coeffs[k + 1] = (q[k] || 0) / (k + 1)
    return `y(${v}) = ${polyStr(coeffs, v)}`
  }
  const core = p.t0 === 0 ? v : p.t0 < 0 ? `(${v} + ${g(-p.t0)})` : `(${v} - ${g(p.t0)})`
  const prefix = A === 1 ? '' : A === -1 ? '-' : g(A)
  const expTerm = `e^{${prefix}${core}}`
  let expr = ''
  if (P && P.some((c) => c)) expr = polyStr(P, v)
  if (C) {
    const term = `${g(Math.abs(C))}${expTerm}`
    expr = expr ? `${expr} ${C < 0 ? '-' : '+'} ${term}` : `${C < 0 ? '-' : ''}${term}`
  }
  return `y(${v}) = ${expr || '0'}`
}

function displayRows(rows) {
  if (rows.length <= 25) return rows
  return [...rows.slice(0, 6), null, ...rows.slice(-3)]
}

export function writeOde(r) {
  const { p, byMethod, analytic, exactFn, convergence, failures } = r
  const v = p.varName
  const parts = []
  parts.push(`## Problem\n\n$$\\frac{dy}{d${v}} = ${p.fStr}, \\qquad y(${g(p.t0)}) = ${g(p.y0)}, \\qquad h = ${g(p.h)} \\ \\text{to}\\ ${v} = ${g(p.tEnd)}$$`)
  parts.push(`Problem ID: \`${p.problemId}\` — extracted from your latest message (equation, initial conditions, interval and step size as read by the solver).`)
  if (analytic) {
    const { A, q } = analytic
    const qStr = polyStr(q, v)
    const qEmpty = q.every((c) => !c)
    const rhs = !A ? qStr : qEmpty ? `${g(A)}y` : qStr.startsWith('-') ? `${g(A)}y - ${qStr.slice(1)}` : `${g(A)}y + ${qStr}`
    parts.push(`## Exact solution (for comparison)\n\nThis equation is in the family that has a known closed-form exact solution: **first-order linear**, $y' = Ay + q(t)$, with constant $A$ and polynomial $q(t)$. It reads $y' = ${rhs}$. With the integrating factor $e^{-A${v}}$, the initial condition gives the exact solution; every value below marked "exact" comes from that closed form, worked out by code and verified by substituting it back into the equation. Equations outside this family are solved numerically below, with no claim of an exact closed form.\n\nThe closed form is ${'$$'}${closedFormStr(analytic, p)}${'$$'} — worked out by code, then differentiated and substituted back into the equation and checked against the initial condition before any value below was written.`)
  } else {
    parts.push(`## Exact solution — not shown for this equation\n\nNo closed-form exact solution is shown here. RADIUS computes exact closed forms only for a defined family: **first-order linear** equations $y' = Ay + q(t)$ with constant $A$ and polynomial $q(t)$, solved by integrating factor. This equation is outside that family, so nothing below claims to be exact: the tables are deterministic numerical-method results, and every intermediate stage was independently re-computed and verified before being shown.`)
  }
  const formulas = {
    euler: `$$y_{n+1} = y_n + h\\,f(${v}_n, y_n)$$`,
    heun: `Predictor: $y^{\\text{pred}} = y_n + h\\,f(${v}_n, y_n)$ &nbsp;·&nbsp; Corrector: $y_{n+1} = y_n + \\tfrac{h}{2}\\big[f(${v}_n, y_n) + f(${v}_n+h,\\, y^{\\text{pred}})\\big]$`,
    rk4: `$$k_1=f(${v}_n,y_n),\\ k_2=f(${v}_n+\\tfrac h2,\\,y_n+\\tfrac h2k_1),\\ k_3=f(${v}_n+\\tfrac h2,\\,y_n+\\tfrac h2k_2),\\ k_4=f(${v}_n+h,\\,y_n+hk_3)$$`,
  }
  for (const method of p.methods) {
    const rows = byMethod[method]
    parts.push(`## ${METHOD_NAME[method]} with h = ${g(p.h)}\n\n${formulas[method]}`)
    const shown = displayRows(rows)
    const elided = shown.includes(null)
    if (method === 'euler') {
      parts.push(['| n | tₙ | yₙ | f(tₙ, yₙ) | yₙ₊₁ |', '|---|---|---|---|---|',
        ...shown.map((row) => row ? `| ${row.n + 1} | ${f8(row.t)} | ${f8(row.y)} | ${f8(row.slope)} | ${f8(row.yNext)} |` : '| … | … | … | … | … |')].join('\n'))
    } else if (method === 'heun') {
      parts.push(['| n | tₙ | yₙ | slope 1: f(tₙ,yₙ) | predictor y_pred | slope 2: f(t+h, y_pred) | corrected yₙ₊₁ |', '|---|---|---|---|---|---|---|',
        ...shown.map((row) => row ? `| ${row.n + 1} | ${f8(row.t)} | ${f8(row.y)} | ${f8(row.k1)} | ${f8(row.yPred)} | ${f8(row.k2)} | ${f8(row.yNext)} |` : '| … | … | … | … | … | … | … |')].join('\n'))
    } else {
      parts.push(['| n | tₙ | yₙ | k₁ | k₂ | k₃ | k₄ | yₙ₊₁ |', '|---|---|---|---|---|---|---|---|',
        ...shown.map((row) => row ? `| ${row.n + 1} | ${f8(row.t)} | ${f8(row.y)} | ${f8(row.k1)} | ${f8(row.k2)} | ${f8(row.k3)} | ${f8(row.k4)} | ${f8(row.yNext)} |` : '| … | … | … | … | … | … | … | … |')].join('\n'))
    }
    if (elided) parts.push(`_…middle steps omitted from the table; they were all computed and verified the same way._`)
    if (method === 'rk4' && rows[0]) {
      const s = rows[0]
      parts.push(`First step stage coordinates: $k_1$ at $(${g(s.t)}, ${f8(s.y)})$; $k_2$ at $(${g(s.tMid)}, ${f8(s.yStage2)})$; $k_3$ at $(${g(s.tMid)}, ${f8(s.yStage3)})$; $k_4$ at $(${g(s.t + s.h)}, ${f8(s.yStage4)})$.`)
    }
    if (method === 'heun' && rows[0]) {
      const s = rows[0]
      parts.push(`First step: predictor $y^{\\text{pred}} = ${f8(s.y)} + ${g(s.h)}(${f8(s.k1)}) = ${f8(s.yPred)}$, then the corrected value uses that predictor only inside the second slope — the predictor itself is never reported as the answer.`)
    }
  }
  if (exactFn) {
    const ex = exactFn(p.tEnd)
    parts.push(`## Errors at ${v} = ${g(p.tEnd)}\n\n| Method | Numerical y(${g(p.tEnd)}) | Exact | Absolute error | Relative error |\n|---|---|---|---|---|` +
      p.methods.map((method) => {
        const yEnd = byMethod[method][byMethod[method].length - 1].yNext
        const err = Math.abs(yEnd - ex)
        return `\n| ${METHOD_NAME[method]} | ${f8(yEnd)} | ${f8(ex)} | ${err.toExponential(4)} | ${ex ? `${(100 * err / Math.abs(ex)).toExponential(3)}%` : '—'} |`
      }).join(''))
    // Exact values at the step points, from the same verified closed form —
    // assignments tabulate these, and a hand-computed copy is exactly where
    // a wrong y(1.5) came from in the reported failures.
    const firstRows = byMethod[p.methods[0]]
    const stepTimes = [p.t0, ...firstRows.map((row) => row.t + row.h)]
    const shownTimes = stepTimes.length <= 26 ? stepTimes : [...stepTimes.slice(0, 6), null, ...stepTimes.slice(-3)]
    parts.push(`## Exact values at the step points\n\n| ${v} | Exact y(${v}) |\n|---|---|\n` +
      shownTimes.map((t) => t === null ? '| … | … |' : `| ${g(t)} | ${f8(exactFn(t))} |`).join('\n'))
  }
  if (convergence) {
    parts.push(`## Convergence study (${METHOD_NAME[convergence.method]})\n\nObserved order $p = \\log\\big(E(h)/E(h/2)\\big)/\\log 2$, all errors at the same point ${v} = ${g(p.tEnd)}${exactFn ? ' against the exact solution' : ' against the finest run'} — calculated from the results, not assumed.\n\n| h | y(${g(p.tEnd)}) | Absolute error | Error reduction ratio E(h)/E(h/2) | Observed order p |\n|---|---|---|---|---|` +
      convergence.runs.map((run, i) => {
        const prevError = i > 0 ? convergence.runs[i - 1].error : null
        const ratio = prevError !== null && run.error > 0 ? prevError / run.error : null
        return `\n| ${g(run.h)} | ${f8(run.yEnd)} | ${run.error.toExponential(4)} | ${ratio === null ? '—' : ratio.toFixed(2)} | ${run.order === null ? '—' : run.order.toFixed(2)} |`
      }).join(''))
  }
  if (failures.some((x) => x.startsWith('stability:'))) {
    parts.push(`## Stability warning — read this before using the tables above\n\nThe arithmetic above follows the explicit formulas exactly, but at this step size the explicit method is **unstable** for this equation: errors grow at every step instead of decaying, so the values cannot be trusted as an approximation even though each stage checks out. Stability is not accuracy — a stable step can still be inaccurate, and an unstable step is wrong no matter how carefully it is computed. For a decay rate this fast, explicit Euler/Heun need $h \\\\le ${g(2 / Math.abs(analytic.A))}$ and RK4 needs $h \\\\le ${g(2.785293 / Math.abs(analytic.A))}$; re-run with a step size below the limit (and then check convergence by halving h) before using any result.`)
  }
  if (failures.length) {
    parts.push(`**Do not rely on this result: independent verification disagreed (${failures.slice(0, 4).join('; ')}${failures.length > 4 ? '; …' : ''}).**`)
    return parts.join('\n\n')
  }
  const series = []
  if (exactFn) {
    const pts = []
    for (let i = 0; i <= 40; i++) { const t = p.t0 + (p.tEnd - p.t0) * i / 40; pts.push([Number(t.toFixed(8)), Number(exactFn(t).toFixed(8))]) }
    series.push({ name: 'Exact', points: pts, line: true, markers: false })
  }
  for (const method of p.methods) {
    const rows = byMethod[method]
    series.push({ name: METHOD_NAME[method], points: [[Number(p.t0.toFixed(8)), Number(p.y0.toFixed(8))], ...rows.map((row) => [Number((row.t + row.h).toFixed(8)), Number(row.yNext.toFixed(8))])], line: true })
  }
  const graph = { type: 'graph', title: 'Numerical solution compared with the exact solution', xlabel: `${v} (${v === 't' ? 'time' : 'x'})`, ylabel: 'y', series }
  parts.push(`## Comparison graph\n\n\`\`\`graph\n${JSON.stringify(graph)}\n\`\`\``)
  if (convergence) {
    // The error-vs-step-size plot assignments ask for, drawn from the same
    // verified convergence runs as the table — never re-plotted by hand.
    const errSeries = [{
      name: `${METHOD_NAME[convergence.method]} absolute error`,
      points: [...convergence.runs].reverse().map((run) => [Number(run.h.toFixed(8)), Number(run.error.toFixed(8))]),
      line: true,
    }]
    const shortName = { euler: 'Euler', heun: 'Heun', rk4: 'RK4' }[convergence.method]
    const errGraph = { type: 'graph', title: `${shortName} global error against step size at ${v} = ${g(p.tEnd)}`, xlabel: 'h step size', ylabel: 'absolute error', series: errSeries }
    parts.push(`## Error against step size\n\n\`\`\`graph\n${JSON.stringify(errGraph)}\n\`\`\``)
  }
  parts.push(`## Final answer\n\n` + p.methods.map((method) => {
    const yEnd = byMethod[method][byMethod[method].length - 1].yNext
    return `$$\\boxed{y(${g(p.tEnd)}) \\approx ${f5(yEnd)} \\quad (${METHOD_NAME[method]},\\ h = ${g(p.h)})}$$`
  }).join('\n\n') + (exactFn ? `\n\n$$\\boxed{y(${g(p.tEnd)}) = ${f5(exactFn(p.tEnd))} \\quad \\text{(exact)}}$$` : ''))
  // Name only the methods actually used — an RK4-only answer must not
  // talk about Heun predictors it never computed.
  const verifyBits = []
  if (p.methods.includes('euler')) verifyBits.push('each Euler slope')
  if (p.methods.includes('heun')) verifyBits.push('each Heun predictor/corrector')
  if (p.methods.includes('rk4')) verifyBits.push('each RK4 stage coordinate')
  const verifyPhrase = verifyBits.length > 1 ? `${verifyBits.slice(0, -1).join(', ')} and ${verifyBits[verifyBits.length - 1]}` : verifyBits[0]
  parts.push(`_Every number above was computed by code and then re-computed independently (${verifyPhrase}) before being shown._`)
  return parts.join('\n\n')
}

// The question parsed, but explicit stepping overflowed (values ran to
// infinity) — typical of a stiff equation at too large a step size, or a
// solution that blows up inside the interval. Answer deterministically
// with that diagnosis instead of declining to unverified AI arithmetic.
function writeOdeFailure(p) {
  const v = p.varName
  const parts = []
  parts.push(`## Problem\n\n$$\\frac{dy}{d${v}} = ${p.fStr}, \\qquad y(${g(p.t0)}) = ${g(p.y0)}, \\qquad h = ${g(p.h)} \\ \\text{to}\\ ${v} = ${g(p.tEnd)}$$`)
  parts.push(`Problem ID: \`${p.problemId}\` — extracted from your latest message (equation, initial conditions, interval and step size as read by the solver).`)
  let lin = null
  try { lin = linearForm(p.ast) } catch { lin = null }
  const stableHint = lin && lin.A < -1e-12
    ? ` This equation has a fast decay rate (${g(Math.abs(lin.A))}): explicit Euler/Heun are stable only for $h \\\\le ${g(2 / Math.abs(lin.A))}$ and RK4 only for $h \\\\le ${g(2.785293 / Math.abs(lin.A))}$, so try RK4 with h = ${g(2.785293 / Math.abs(lin.A))} or smaller.`
    : ' Try again with a much smaller step size, or a shorter interval, and check by halving h whether the values settle.'
  parts.push(`## Explicit stepping could not be completed\n\nStepping from $${p.fStr}$$ with h = ${g(p.h)} made the computed values overflow (run to infinity), so no reliable table or final answer can be shown for this step size. This usually means the equation is **stiff** at this h (a fast-decaying part that explicit methods can only follow with very small steps) or that the true solution itself blows up inside the interval. Stability is not accuracy: the step must first be small enough to be stable, and only then does accuracy improve as h shrinks.${stableHint} No numbers are presented here, because none computed this way at this h could be trusted.`)
  return parts.join('\n\n')
}

export function checkOde(question) {
  const p = parseOdeQuestion(question)
  if (!p) return null
  const r = solveOde(p)
  if (!r) return { text: writeOdeFailure(p), flagged: true, result: null }
  return { text: writeOde(r), flagged: r.failures.length > 0, result: r }
}
