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

import { NUM, parseNum, normalise, compileExpression, analyticalSolution, linearForm, problemIdFor } from './_odeCheck.js'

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

// ---------------------------------------------------------------------------
// Exact solution for linear second-order equations with constant coefficients:
//   y'' + B y' + C y = q(t),  q a sum of terms c·t^k·e^{αt}·{1, cos βt, sin βt}.
// Particular solutions are built per exponential monomial c·t^k·e^{λt} by
// solving the (complex) polynomial coefficient system; the homogeneous part
// comes from the characteristic roots. The result is only ever used after
// numeric substitution verification in solveSystem — anything that does not
// decompose cleanly simply declares no closed form.
// ---------------------------------------------------------------------------
function astEvalLocal(node, t, s) {
  switch (node.k) {
    case 'num': return node.v
    case 'var': return node.idx === -1 ? t : s[node.idx]
    case 'neg': return -astEvalLocal(node.a, t, s)
    case 'call': {
      const fn = { exp: Math.exp, sin: Math.sin, cos: Math.cos, tan: Math.tan, sqrt: Math.sqrt, abs: Math.abs, ln: Math.log, log: Math.log }[node.fn]
      return fn(astEvalLocal(node.a, t, s))
    }
    case 'bin': {
      const l = astEvalLocal(node.l, t, s)
      const r = astEvalLocal(node.r, t, s)
      if (node.op === '+') return l + r
      if (node.op === '-') return l - r
      if (node.op === '*') return l * r
      if (node.op === '/') return l / r
      return l ** r
    }
    default: return NaN
  }
}

function mapAst(node, fn) {
  if (!node || typeof node !== 'object') return node
  if (node.k === 'var') { const r = fn(node); if (r) return r; return { ...node } }
  const out = { ...node }
  if (node.a) out.a = mapAst(node.a, fn)
  if (node.l) out.l = mapAst(node.l, fn)
  if (node.r) out.r = mapAst(node.r, fn)
  return out
}

function astHasStateVar(node, idxs) {
  if (!node || typeof node !== 'object') return false
  if (node.k === 'var') return node.idx !== -1 && idxs.includes(node.idx)
  return astHasStateVar(node.a, idxs) || astHasStateVar(node.l, idxs) || astHasStateVar(node.r, idxs)
}

function linearInT(node) {
  if (astHasStateVar(node, [0, 1, 2])) return null
  const v0 = astEvalLocal(node, 0, [0, 0, 0])
  const v1 = astEvalLocal(node, 1, [0, 0, 0])
  if (!Number.isFinite(v0) || !Number.isFinite(v1)) return null
  return { a: v1 - v0, b: v0 }
}

// Decompose a forcing AST into exponential monomials {c:[re,im], k, lam:[a,b]}.
function decomposeForcing(ast) {
  const flatAdd = []
  const walkAdd = (node, sign) => {
    if (node.k === 'bin' && node.op === '+') { walkAdd(node.l, sign); walkAdd(node.r, sign) }
    else if (node.k === 'bin' && node.op === '-') { walkAdd(node.l, sign); walkAdd(node.r, -sign) }
    else if (node.k === 'bin' && node.op === '/' && node.r.k === 'num' && node.r.v !== 0) walkAdd(node.l, sign / node.r.v)
    else if (node.k === 'neg') walkAdd(node.a, -sign)
    else flatAdd.push({ node, sign })
  }
  walkAdd(ast, 1)
  const monomials = []
  for (const { node, sign } of flatAdd) {
    let coeff = sign
    let tPow = 0
    let expA = 0
    let trig = null
    const factors = []
    const walkMul = (n) => { if (n.k === 'bin' && n.op === '*') { walkMul(n.l); walkMul(n.r) } else factors.push(n) }
    walkMul(node)
    let ok = true
    while (factors.length && ok) {
      const f = factors.pop()
      if (f.k === 'num') coeff *= f.v
      else if (f.k === 'var' && f.idx === -1) tPow += 1
      else if (f.k === 'bin' && f.op === '^' && f.l.k === 'var' && f.l.idx === -1 && f.r.k === 'num' && Number.isInteger(f.r.v) && f.r.v >= 0) tPow += f.r.v
      else if (f.k === 'bin' && f.op === '^' && f.l.k === 'num' && f.l.v > 0) {
        // b^(linear in t) = e^{(ln b)·(linear)} — includes e^t, where the
        // parser represents e as the numeric constant Math.E.
        const lin = linearInT(f.r)
        if (!lin) { ok = false; break }
        const lnb = Math.log(f.l.v)
        expA += lnb * lin.a
        coeff *= Math.exp(lnb * lin.b)
      }
      else if (f.k === 'bin' && f.op === '/' && f.r.k === 'num' && f.r.v !== 0) { coeff /= f.r.v; factors.push(f.l) }
      else if (f.k === 'call' && f.fn === 'exp') {
        const lin = linearInT(f.a)
        if (!lin) { ok = false; break }
        expA += lin.a; coeff *= Math.exp(lin.b)
      } else if (f.k === 'call' && (f.fn === 'cos' || f.fn === 'sin')) {
        if (trig) { ok = false; break }
        const lin = linearInT(f.a)
        if (!lin) { ok = false; break }
        trig = { type: f.fn, beta: lin.a, phase: lin.b }
      } else ok = false
    }
    if (!ok) return null // an unclassifiable term: no exact solution, never skip it silently
    if (coeff === 0) continue
    if (!trig) monomials.push({ c: [coeff, 0], k: tPow, lam: [expA, 0] })
    else if (trig.type === 'cos') {
      monomials.push({ c: [coeff / 2 * Math.cos(trig.phase), coeff / 2 * Math.sin(trig.phase)], k: tPow, lam: [expA, trig.beta] })
      monomials.push({ c: [coeff / 2 * Math.cos(trig.phase), -coeff / 2 * Math.sin(trig.phase)], k: tPow, lam: [expA, -trig.beta] })
    } else {
      monomials.push({ c: [coeff / 2 * Math.sin(trig.phase), -coeff / 2 * Math.cos(trig.phase)], k: tPow, lam: [expA, trig.beta] })
      monomials.push({ c: [coeff / 2 * Math.sin(trig.phase), coeff / 2 * Math.cos(trig.phase)], k: tPow, lam: [expA, -trig.beta] })
    }
  }
  return monomials
}

// Complex helpers ([re, im] pairs) and a small Gaussian solver.
const cxAdd = (a, b) => [a[0] + b[0], a[1] + b[1]]
const cxSub = (a, b) => [a[0] - b[0], a[1] - b[1]]
const cxMul = (a, b) => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]]
const cxScale = (a, s) => [a[0] * s, a[1] * s]
const cxExp = (lam, t) => { const e = Math.exp(lam[0] * t); return [e * Math.cos(lam[1] * t), e * Math.sin(lam[1] * t)] }
const cxAbs = (a) => Math.hypot(a[0], a[1])

function solveComplexSystem(mat, rhs) {
  const n = rhs.length
  const aug = mat.map((row, i) => [...row.map((v) => [v[0], v[1]]), [rhs[i][0], rhs[i][1]]])
  for (let col = 0; col < n; col++) {
    let piv = col
    for (let r = col + 1; r < n; r++) if (cxAbs(aug[r][col]) > cxAbs(aug[piv][col])) piv = r
    if (cxAbs(aug[piv][col]) < 1e-14) return null
    if (piv !== col) [aug[col], aug[piv]] = [aug[piv], aug[col]]
    const d = aug[col][col]
    const inv = [d[0] / (d[0] * d[0] + d[1] * d[1]), -d[1] / (d[0] * d[0] + d[1] * d[1])]
    for (let j = col; j <= n; j++) aug[col][j] = cxMul(aug[col][j], inv)
    for (let r = 0; r < n; r++) {
      if (r === col) continue
      const factor = aug[r][col]
      if (cxAbs(factor) < 1e-300) continue
      for (let j = col; j <= n; j++) aug[r][j] = cxSub(aug[r][j], cxMul(factor, aug[col][j]))
    }
  }
  return aug.map((row) => row[n])
}

function particularForMonomial(B, Cc, mono) {
  const lam = mono.lam
  const Lval = [lam[0] * lam[0] - lam[1] * lam[1] + B * lam[0] + Cc, 2 * lam[0] * lam[1] + B * lam[1]]
  const Lp = [2 * lam[0] + B, 2 * lam[1]]
  const tol = 1e-10 * Math.max(1, Math.abs(B), Math.abs(Cc), lam[0] * lam[0] + lam[1] * lam[1])
  const s = cxAbs(Lval) > tol ? 0 : (cxAbs(Lp) > tol ? 1 : 2)
  // Ansatz y_p = t^s · Q(t) · e^{λt} with Q of degree k: when λ is a
  // characteristic root the lower coefficients are free homogeneous modes,
  // so only Q's k+1 coefficients are unknowns, matched against the
  // t^0..t^k coefficients of L(λ+D)[t^s Q].
  const n = mono.k + 1
  const mat = []
  const rhs = []
  for (let p = 0; p <= mono.k; p++) {
    const row = Array.from({ length: n }, () => [0, 0])
    for (let i = 0; i < n; i++) {
      const j = i + s
      if (p === j) row[i] = cxAdd(row[i], Lval)
      if (p === j - 1) row[i] = cxAdd(row[i], cxScale(Lp, j))
      if (p === j - 2) row[i] = cxAdd(row[i], [j * (j - 1), 0])
    }
    mat.push(row)
    rhs.push(p === mono.k ? mono.c : [0, 0])
  }
  const sol = solveComplexSystem(mat, rhs)
  if (!sol) return null
  const q = Array.from({ length: s + n }, () => [0, 0])
  sol.forEach((v, i) => { q[i + s] = v })
  return { lam, q }
}

function evalExponentialTerms(terms, t) {
  // terms: [{lam, k, c}] meaning c * t^k * e^{lam t}; returns [value, derivative] complex.
  let y = [0, 0]
  let yp = [0, 0]
  for (const { lam, k, c } of terms) {
    const e = cxExp(lam, t)
    const tk = t ** k
    y = cxAdd(y, cxMul(c, cxScale(e, tk)))
    const derivCoeff = cxAdd(cxScale(lam, tk), [k * (k >= 1 ? t ** (k - 1) : 0), 0])
    yp = cxAdd(yp, cxMul(c, cxMul(derivCoeff, e)))
  }
  return [y, yp]
}

function polyStrLocal(q, varName) {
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

function formatSecondFormula(varName, contribs, comboTerms, label = null) {
  const terms = []
  for (const { lam, q } of contribs) q.forEach((c, k) => terms.push({ lam, k, c }))
  for (const t of comboTerms) terms.push(t)
  const groups = new Map()
  for (const { lam, k, c } of terms) {
    const key = `${lam[0].toFixed(9)},${lam[1].toFixed(9)}`
    if (!groups.has(key)) groups.set(key, { a: lam[0], b: lam[1], coeffs: new Map() })
    const grp = groups.get(key)
    const prev = grp.coeffs.get(k) || [0, 0]
    grp.coeffs.set(k, cxAdd(prev, c))
  }
  const pieces = []
  const addPiece = (poly, factorStrs) => {
    const maxK = Math.max(-1, ...poly.keys())
    if (maxK < 0) return
    const coeffs = Array.from({ length: maxK + 1 }, (_, k) => poly.get(k) || 0)
    if (coeffs.every((c) => Math.abs(c) <= 1e-12)) return
    // Factor out the sign of the HIGHEST-degree term by negating every
    // coefficient (never by taking absolute values: for a mixed-sign
    // polynomial like 5t - 3 that would print -(5t + 3), a different
    // function). The rendered polynomial then starts positive and carries
    // its internal signs correctly.
    let hi = -1
    for (let k = coeffs.length - 1; k >= 0; k--) if (Math.abs(coeffs[k]) > 1e-12) { hi = k; break }
    const sign = coeffs[hi] < 0 ? -1 : 1
    const flipped = coeffs.map((c) => sign * c)
    const parts = []
    let ps = polyStrLocal(flipped, varName)
    // A multi-term polynomial times e^{at}/trig must be parenthesised, or
    // "0.5 t + 0.75 e^{-t}" reads as a different function entirely.
    const nTerms = coeffs.filter((c) => Math.abs(c) > 1e-12).length
    if (ps !== '1' && nTerms >= 2 && factorStrs.some(Boolean)) ps = `(${ps})`
    if (ps !== '1' && ps !== '(1)') parts.push(ps)
    for (const f of factorStrs) if (f) parts.push(f)
    pieces.push({ sign, mag: parts.join(' ') || '1' })
  }
  const expStr = (a) => {
    if (Math.abs(a) <= 1e-12) return ''
    if (Math.abs(a - 1) <= 1e-12) return `e^{${varName}}`
    if (Math.abs(a + 1) <= 1e-12) return `e^{-${varName}}`
    return `e^{${g(a)}${varName}}`
  }
  const consumed = new Set()
  for (const [key, grp] of groups) {
    if (consumed.has(key)) continue
    const ks = [...new Set([...grp.coeffs.keys()])]
    if (Math.abs(grp.b) > 1e-10) {
      const conjKey = `${grp.a.toFixed(9)},${(-grp.b).toFixed(9)}`
      const conj = groups.get(conjKey)
      if (!conj) throw new Error('unpaired conjugate')
      consumed.add(key); consumed.add(conjKey)
      const allK = [...new Set([...grp.coeffs.keys(), ...conj.coeffs.keys()])]
      const P = new Map()
      const Q = new Map()
      for (const k of allK) {
        const cp = grp.coeffs.get(k) || [0, 0]
        const cm = conj.coeffs.get(k) || [0, 0]
        if (Math.abs(cm[0] - cp[0]) > 1e-7 * Math.max(1, Math.abs(cp[0])) || Math.abs(cm[1] + cp[1]) > 1e-7 * Math.max(1, Math.abs(cp[1]))) throw new Error('not conjugate pair')
        if (Math.abs(2 * cp[0]) > 1e-12) P.set(k, 2 * cp[0])
        if (Math.abs(-2 * cp[1]) > 1e-12) Q.set(k, -2 * cp[1])
      }
      const beta = Math.abs(grp.b)
      const trigStr = (kind) => (Math.abs(beta - 1) <= 1e-12 ? `\\${kind}(${varName})` : `\\${kind}(${g(beta)} ${varName})`)
      addPiece(P, [expStr(grp.a), trigStr('cos')])
      addPiece(Q, [expStr(grp.a), trigStr('sin')])
    } else {
      consumed.add(key)
      const poly = new Map()
      for (const k of ks) {
        const c = grp.coeffs.get(k) || [0, 0]
        if (Math.abs(c[1]) > 1e-7 * Math.max(1, Math.abs(c[0]))) throw new Error('imaginary residue')
        if (Math.abs(c[0]) > 1e-12) poly.set(k, c[0])
      }
      addPiece(poly, [expStr(grp.a)])
    }
  }
  const joined = pieces.map((pc, i) => (i === 0 ? `${pc.sign < 0 ? '-' : ''}${pc.mag}` : ` ${pc.sign < 0 ? '-' : '+'} ${pc.mag}`)).join('')
  return `${label || `y(${varName})`} = ${joined || '0'}`
}

function derivTermsOf(terms) {
  const out = []
  for (const { lam, k, c } of terms) {
    const cl = cxMul(c, lam)
    if (Math.abs(cl[0]) > 1e-15 || Math.abs(cl[1]) > 1e-15) out.push({ lam, k, c: cl })
    if (k >= 1) { const ck = cxScale(c, k); if (Math.abs(ck[0]) > 1e-15 || Math.abs(ck[1]) > 1e-15) out.push({ lam, k: k - 1, c: ck }) }
  }
  return out
}

function buildSecondExact(lin, t0, s0, varName) {
  const { B, Cc, monomials } = lin
  const contribs = []
  for (const mono of monomials) {
    const pc = particularForMonomial(B, Cc, mono)
    if (!pc) return null
    contribs.push(pc)
  }
  const partTerms = []
  for (const { lam, q } of contribs) q.forEach((c, k) => partTerms.push({ lam, k, c }))
  const [yp0, ypd0] = evalExponentialTerms(partTerms, t0)
  const scale0 = Math.max(1, Math.abs(yp0[0]), Math.abs(ypd0[0]))
  if (Math.abs(yp0[1]) > 1e-7 * scale0 || Math.abs(ypd0[1]) > 1e-7 * scale0) return null
  const disc = B * B - 4 * Cc
  const discTol = 1e-12 * Math.max(1, B * B, Math.abs(Cc))
  let basis
  if (disc > discTol) {
    const sq = Math.sqrt(disc)
    basis = [{ lam: [(-B + sq) / 2, 0], k: 0, c: [1, 0] }, { lam: [(-B - sq) / 2, 0], k: 0, c: [1, 0] }]
  } else if (disc < -discTol) {
    const a = -B / 2
    const b = Math.sqrt(-disc) / 2
    basis = [{ lam: [a, b], k: 0, c: [1, 0] }, { lam: [a, -b], k: 0, c: [1, 0] }]
  } else {
    const r = -B / 2
    basis = [{ lam: [r, 0], k: 0, c: [1, 0] }, { lam: [r, 0], k: 1, c: [1, 0] }]
  }
  const basisAt = (t) => basis.map((term) => evalExponentialTerms([term], t))
  const at0 = basisAt(t0)
  const mat = [[at0[0][0], at0[1][0]], [at0[0][1], at0[1][1]]]
  const combo = solveComplexSystem(mat, [[s0[0] - yp0[0], 0], [s0[1] - ypd0[0], 0]])
  if (!combo) return null
  const comboTerms = basis.map((term, i) => ({ lam: term.lam, k: term.k, c: combo[i] }))
  const allTerms = [...partTerms, ...comboTerms]
  const pair = [
    (t) => evalExponentialTerms(allTerms, t)[0][0],
    (t) => evalExponentialTerms(allTerms, t)[1][0],
  ]
  let formula = null
  try { formula = formatSecondFormula(varName, contribs, comboTerms) } catch { formula = null }
  let derivFormula = null
  try { derivFormula = formatSecondFormula(varName, [], derivTermsOf(allTerms), `y'(${varName})`) } catch { derivFormula = null }
  return { pair, formula, derivFormula, parts: { B, Cc, disc, basisLams: basis.map((t) => t.lam), contribs, comboTerms, partTerms, allTerms, monomials: lin.monomials } }
}

function verifySecondExact(p, pair) {
  const failures = []
  const d = Math.max(1e-4, (p.tEnd - p.t0) * 1e-3)
  for (const frac of [0.13, 0.47, 0.81]) {
    const t = p.t0 + frac * (p.tEnd - p.t0)
    const y2 = (pair[0](t + d) - 2 * pair[0](t) + pair[0](t - d)) / (d * d)
    const rhs = p.F[1](t, pair[0](t), pair[1](t))
    if (!(Math.abs(y2 - rhs) <= 2e-3 * Math.max(1, Math.abs(rhs)))) failures.push(`exact solution does not satisfy the equation near t = ${t.toFixed(4)}`)
  }
  if (Math.abs(pair[0](p.t0) - p.s0[0]) > 1e-7 || Math.abs(pair[1](p.t0) - p.s0[1]) > 1e-7) failures.push('exact solution misses an initial condition')
  return failures
}

export function parseSystemQuestion(question) {
  const q = normalise(question)
  const methods = extractMethods(q)
  // No method named: RK4 default (downstream checks still require the
  // equation, both initial conditions, interval and step size).
  if (!methods.length) methods.push('rk4')
  const interval = extractInterval(q)
  const intervalStart = interval ? interval.start : null

  // Second-order form first, isolated (y'' = f) or standard form
  // (y'' + 4y = ...): both rearrange to v' = F(t, y, v) by treating the
  // acceleration coefficient, giving the system y' = v, v' = F.
  let secondEq = null
  for (const seg of q.split(';')) {
    const tok = seg.match(/y''|d2\s*y\s*\/\s*d[tx]\s*2|d\^2\s*y\s*\/\s*d[tx]\s*\^2/i)
    if (!tok) continue
    const eqIdx = seg.indexOf('=', tok.index)
    if (eqIdx === -1) continue
    let lhsStart = tok.index
    while (lhsStart > 0 && /[0-9yvd\s+\-*/^().']/.test(seg[lhsStart - 1])) lhsStart--
    secondEq = { lhsRaw: seg.slice(lhsStart, eqIdx).trim(), rhsRaw: trimRhs(seg.slice(eqIdx + 1)) }
    break
  }
  if (secondEq) {
    const { lhsRaw, rhsRaw } = secondEq
    if (/y''|d2\s*y\s*\/\s*d[tx]\s*2|d\^2\s*y\s*\/\s*d[tx]\s*\^2/i.test(rhsRaw)) return null
    const toVarString = (s) => s
      .replace(/y''|d2\s*y\s*\/\s*d[tx]\s*2|d\^2\s*y\s*\/\s*d[tx]\s*\^2/gi, 'a')
      .replace(/\bdy\s*\/\s*d[tx]\b/gi, 'v')
      .replace(/y'\s*(?:\(\s*[tx]\s*\))?/gi, 'v')
    const lhsT = toVarString(lhsRaw)
    const rhsT = toVarString(rhsRaw)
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
    // Take the velocity pair AT t0. Other y'(t)=... statements in the text
    // (exact reference values like y'(1)=0.0209…, derivative formulas) are
    // not initial conditions and must not reject the problem — but two
    // DIFFERENT values claimed at t0 itself remain ambiguous and decline.
    const atT0 = vUniq.filter(([t]) => t === t0)
    if (atT0.length === 1) vIc = atT0[0]
    else if (!vUniq.length) {
      const vel = q.match(new RegExp(`(?:initial\\s+)?velocity\\s*(?:v0\\s*)?=\\s*(${NUM})`, 'i'))
      vIc = vel ? [t0, parseNum(vel[1])] : null
    } else return null
    if (!vIc || vIc[0] !== t0) return null
    const tEnd = extractEnd(q, t0, interval)
    if (tEnd === null || !(tEnd > t0)) return null
    const step = extractStep(q, t0, tEnd)
    if (!step) return null
    let lhsC, rhsC
    try {
      lhsC = compileExpression(lhsT, ['y', 'v', 'a'])
      rhsC = compileExpression(rhsT, ['y', 'v', 'a'])
    } catch { return null }
    const Lf = (t, y, v, a) => lhsC.f(t, y, v, a)
    const Rf = (t, y, v, a) => rhsC.f(t, y, v, a)
    const probePts = [[0.3, 0.7, 0.2], [1.1, -0.4, 0.9], [2.0, 0.3, -1.2]]
    const coeffs = probePts.map(([t, y, v]) => Lf(t, y, v, 1) - Lf(t, y, v, 0))
    if (!coeffs.every(Number.isFinite)) return null
    const coeffA = coeffs[0]
    if (Math.abs(coeffA) < 1e-9 || !coeffs.every((c) => Math.abs(c - coeffA) <= 1e-7 * Math.max(1, Math.abs(coeffA)))) return null
    // The acceleration coefficient must be constant AND affine: probe a^2
    // style traps (y''^2 would pass an a in {0,1} probe but not a = 2/-1).
    const affineOK = probePts.slice(0, 2).every(([t, y, v]) =>
      [-1, 0.5, 2, 3].every((a) => Number.isFinite(Lf(t, y, v, a)) && Math.abs((Lf(t, y, v, a) - Lf(t, y, v, 0)) - a * coeffA) <= 1e-7 * Math.max(1, Math.abs(coeffA))))
    if (!affineOK) return null
    const F2 = (t, y, v) => (Rf(t, y, v, 0) - Lf(t, y, v, 0)) / coeffA
    if (!Number.isFinite(F2(0.3, 0.7, 0.2))) return null
    // Constant-coefficient linear check for an exact closed form:
    // y'' = alpha*y + beta*v + q(t) with alpha/beta constant?
    let secondLinear = null
    try {
      const alphas = probePts.map(([t, y, v]) => F2(t, y + 1, v) - F2(t, y, v))
      const betas = probePts.map(([t, y, v]) => F2(t, y, v + 1) - F2(t, y, v))
      const consistent = (arr) => arr.every((x) => Number.isFinite(x) && Math.abs(x - arr[0]) <= 1e-7 * Math.max(1, Math.abs(arr[0])))
      const alpha = alphas[0]
      const beta = betas[0]
      const residualOK = probePts.every(([t, y, v]) => Math.abs((F2(t, y, v) - alpha * y - beta * v) - F2(t, 0, 0)) <= 1e-7 * Math.max(1, Math.abs(F2(t, 0, 0))))
      if (consistent(alphas) && consistent(betas) && residualOK) {
        const lhs0Ast = mapAst(lhsC.ast, (node) => node.idx === 2 ? { k: 'num', v: 0 } : null)
        const f2Ast = { k: 'bin', op: '/', l: { k: 'bin', op: '-', l: rhsC.ast, r: lhs0Ast }, r: { k: 'num', v: coeffA } }
        const qAst = mapAst(f2Ast, (node) => (node.idx === 0 || node.idx === 1) ? { k: 'num', v: 0 } : null)
        const monomials = decomposeForcing(qAst)
        if (monomials) secondLinear = { B: -beta, Cc: -alpha, monomials }
      }
    } catch { secondLinear = null }
    const varName = (lhsRaw.match(/\/\s*d([tx])/i)?.[1] || 't').toLowerCase()
    return {
      kind: 'second', varName, t0, tEnd, h: step.h, convHs: step.convHs, methods,
      stateNames: ['y', "y'"], stateSymbols: ['y', 'v'],
      rhsStrs: [null, rhsRaw],
      displayEq: `${lhsRaw} = ${rhsRaw}`,
      problemId: problemIdFor(['second', `${lhsRaw} = ${rhsRaw}`, `y(${t0})=${yIc[1]},y'(${t0})=${vIc[1]}`, `${t0}..${tEnd}`, `h=${step.h}`, methods.join(',')].join('|')),
      secondLinear,
      F: [(t, y, v) => v, (t, y, v) => F2(t, y, v)],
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
    problemId: problemIdFor(['coupled', `${eqs.get('y').rhs} ; ${eqs.get('z').rhs}`, `y(${t0})=${yIc[1]},z(${t0})=${zIc[1]}`, `${t0}..${tEnd}`, `h=${step.h}`, methods.join(',')].join('|')),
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
  let exactFns = decoupledExact(p)
  if (p.kind === 'second' && p.secondLinear) {
    // The exact closed form is a bonus: any internal flaw or failed check
    // just means no exact values are shown — the verified numerics stand.
    try {
      const built = buildSecondExact(p.secondLinear, p.t0, p.s0, p.varName)
      if (built && !verifySecondExact(p, built.pair).length) {
        exactFns = built.pair
        p.exactFormula = built.formula
        p.exactDerivFormula = built.derivFormula
        p.exactParts = built.parts
      }
    } catch { /* keep exactFns as [null, null] */ }
  }
  let convergence = null
  if (p.convHs && p.convHs.length > 1) {
    const method = p.methods.includes('rk4') ? 'rk4' : p.methods[p.methods.length - 1]
    const allRows = p.convHs.map((h) => solveSystemMethod(p, method, h))
    if (allRows.every(Boolean)) {
      const bothExact = !!(exactFns[0] && exactFns[1])
      const refEnd = bothExact ? [exactFns[0](p.tEnd), exactFns[1](p.tEnd)] : allRows[allRows.length - 1].at(-1).sNext
      // Errors are the MAXIMA over every step (initial state included),
      // tracked separately per variable with the time each occurs. The
      // overall error E(h) = max of the two drives the reduction ratio,
      // the observed order and the error graph. Without an exact solution
      // there is no per-step reference, so fall back to endpoint errors
      // against the finest run (labelled as such in the answer).
      const base = p.convHs.map((h, i) => {
        const rows = allRows[i]
        const end = rows[rows.length - 1].sNext
        let maxErrY, maxErrV, tMaxY, tMaxV
        if (bothExact) {
          maxErrY = 0; maxErrV = 0; tMaxY = p.t0; tMaxV = p.t0
          const states = [[...p.s0], ...rows.map((r) => r.sNext)]
          const times = [p.t0, ...rows.map((r) => r.t + r.h)]
          states.forEach((st, j) => {
            const ey = Math.abs(st[0] - exactFns[0](times[j]))
            const ev = Math.abs(st[1] - exactFns[1](times[j]))
            if (ey > maxErrY) { maxErrY = ey; tMaxY = times[j] }
            if (ev > maxErrV) { maxErrV = ev; tMaxV = times[j] }
          })
        } else {
          maxErrY = Math.abs(end[0] - refEnd[0]); maxErrV = Math.abs(end[1] - refEnd[1])
          tMaxY = p.tEnd; tMaxV = p.tEnd
        }
        return { h, yEnd: end[0], zEnd: end[1], maxErrY, maxErrV, tMaxY, tMaxV, error: Math.max(maxErrY, maxErrV) }
      })
      const runs = base.map((run, i) => {
        const prev = i > 0 ? base[i - 1].error : null
        const order = prev !== null && prev > 0 && run.error > 0 ? Math.log(prev / run.error) / Math.log(2) : null
        return { ...run, order }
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
  return { p, byMethod, exactFns, convergence, failures, problemId: p.problemId }
}

// ---------------------------------------------------------------------------
// Writer (same one-verified-result rules as the scalar engine)
// ---------------------------------------------------------------------------
function displayRows(rows) {
  if (rows.length <= 25) return rows
  return [...rows.slice(0, 6), null, ...rows.slice(-3)]
}

function forcingDisplay(p) {
  // q(t) in y'' + B y' + Cc y = q(t), formatted from the forcing monomials.
  try {
    return formatSecondFormula(p.varName, [], p.secondLinear.monomials).replace(/^[^=]*= /, '')
  } catch { return null }
}

function systemRhsDisplay(p) {
  // The explicit w' = ... shown when the problem was read as a constant-
  // coefficient linear equation (w' = q(t) - B w - Cc y).
  const lin = p.secondLinear
  if (!lin) return `F(${p.varName}, y, w)`
  const q = forcingDisplay(p)
  if (q === null) return `F(${p.varName}, y, w)`
  const signedTerm = (coef, sym) => {
    if (Math.abs(coef) <= 1e-12) return null
    const mag = Math.abs(Math.abs(coef) - 1) <= 1e-12 ? sym : `${g(Math.abs(coef))} ${sym}`
    return `${coef < 0 ? '-' : '+'} ${mag}`
  }
  const bits = []
  if (q && q !== '0') bits.push(q)
  const tw = signedTerm(-lin.B, 'w'); if (tw) bits.push(tw)
  const ty = signedTerm(-lin.Cc, 'y'); if (ty) bits.push(ty)
  return bits.join(' ').replace(/^\+ /, '') || '0'
}

function problemLine(p) {
  const v = p.varName
  const idLine = `Problem ID: \`${p.problemId}\` — extracted from your latest message (equation, initial conditions, interval and step size as read by the solver).`
  if (p.kind === 'second') {
    const eqStr = p.displayEq || `y'' = ${p.rhsStrs[1]}`
    return `${idLine}\n\n## Problem\n\n$$${eqStr}, \\qquad y(${g(p.t0)}) = ${g(p.s0[0])}, \\qquad y'(${g(p.t0)}) = ${g(p.s0[1])}, \\qquad h = ${g(p.h)} \\ \\text{to}\\ ${v} = ${g(p.tEnd)}$$\n\nSolved by reducing it to a first-order system ($y' = w$ and $w' = ${systemRhsDisplay(p)}$, from rearranging the equation above), integrating both variables together with shared stage times, and recomputing every stage independently before showing it. In the tables the second variable w is labelled y′.`
  }
  return `${idLine}\n\n## Problem\n\n$$\\frac{dy}{d${v}} = ${p.rhsStrs[0]}, \\qquad \\frac{dz}{d${v}} = ${p.rhsStrs[1]}, \\qquad y(${g(p.t0)}) = ${g(p.s0[0])}, \\qquad z(${g(p.t0)}) = ${g(p.s0[1])}, \\qquad h = ${g(p.h)} \\ \\text{to}\\ ${v} = ${g(p.tEnd)}$$`
}

function exactSectionSecond(p, exactFns) {
  const v = p.varName
  const fallback = `## Exact solution (for comparison)\n\nThis is a linear second-order equation with constant coefficients, so its closed-form exact solution is known${p.exactFormula ? `: $$${p.exactFormula}$$ — every value below marked "exact" comes from that closed form, worked out by code and verified by differentiating it twice, substituting back into the equation, and checking both initial conditions before anything was shown.` : '.'}`
  const parts = p.exactParts
  if (!parts || !p.exactFormula) return fallback
  try {
    const { B, Cc, disc, basisLams, contribs, comboTerms, partTerms, allTerms, monomials } = parts
    const strip = (x) => x.replace(/^[^=]*= /, '')
    const signedCoef = (coef, sym) => {
      if (Math.abs(coef) <= 1e-12) return ''
      const a = Math.abs(coef)
      const mag = !sym ? g(a) : (Math.abs(a - 1) <= 1e-12 ? sym : `${g(a)} ${sym}`)
      return `${coef < 0 ? ' - ' : ' + '}${mag}`
    }
    const signedVal = (x) => `${x < 0 ? ' - ' : ' + '}${f8(Math.abs(x))}`
    const expDisp = (a) => {
      if (Math.abs(a) <= 1e-12) return ''
      if (Math.abs(a - 1) <= 1e-12) return `e^{${v}}`
      if (Math.abs(a + 1) <= 1e-12) return `e^{-${v}}`
      return `e^{${g(a)}${v}}`
    }
    const linOp = `y''${signedCoef(B, `y'`)}${signedCoef(Cc, 'y')}`
    const charEq = `\\lambda^2${signedCoef(B, '\\lambda')}${signedCoef(Cc, '')}`
    const qStr = strip(formatSecondFormula(v, [], monomials))
    const lines = [`The equation is linear with constant coefficients: $${linOp} = q(${v})$, where the forcing is $q(${v}) = ${qStr}$.`]
    const [l1, l2] = basisLams
    const discTol = 1e-12 * Math.max(1, B * B, Math.abs(Cc))
    const distinctReal = Math.abs(l1[1]) <= 1e-10 && Math.abs(l2[1]) <= 1e-10 && disc > discTol
    if (Math.abs(l1[1]) > 1e-10) {
      const a = l1[0], b = Math.abs(l1[1])
      const bStr = Math.abs(b - 1) <= 1e-12 ? v : `${g(b)} ${v}`
      lines.push(`Characteristic equation $${charEq} = 0$ has roots $\\lambda = ${g(a)} \\pm ${g(b)}i$, so $y_h = ${expDisp(a)}(C_1 \\cos(${bStr}) + C_2 \\sin(${bStr}))$.`)
    } else if (distinctReal) {
      lines.push(`Characteristic equation $${charEq} = 0$ has roots $\\lambda_1 = ${g(l1[0])}$ and $\\lambda_2 = ${g(l2[0])}$, so $y_h = C_1 ${expDisp(l1[0])} + C_2 ${expDisp(l2[0])}$.`)
      const rootCheck = [l1[0], l2[0]].map((r) => `(${g(r)})^2${signedCoef(B * r, '')}${signedCoef(Cc, '')} = ${g(r * r + B * r + Cc)}`).join('; ')
      lines.push(`Root check: ${rootCheck} — each root annuls $L = D^2${signedCoef(B, 'D')}${signedCoef(Cc, '')}$, so $L[y_h] = 0$.`)
    } else {
      const e = expDisp(l1[0])
      lines.push(`Characteristic equation $${charEq} = 0$ has the repeated root $\\lambda = ${g(l1[0])}$, so $y_h = (C_1 + C_2 ${v})${e ? ` ${e}` : ''}$.`)
    }
    const ypStr = strip(formatSecondFormula(v, contribs, []))
    const yhStr = strip(formatSecondFormula(v, [], comboTerms))
    if (distinctReal) {
      lines.push(`A particular solution is $y_p = ${ypStr}$, so $y = y_h + y_p$. Matching $y(${g(p.t0)}) = ${g(p.s0[0])}$ and $y'(${g(p.t0)}) = ${g(p.s0[1])}$ gives $C_1 = ${g(comboTerms[0].c[0])}$ and $C_2 = ${g(comboTerms[1].c[0])}$, i.e. $y_h = ${yhStr}$.`)
    } else {
      lines.push(`A particular solution is $y_p = ${ypStr}$, so $y = y_h + y_p$. Matching $y(${g(p.t0)}) = ${g(p.s0[0])}$ and $y'(${g(p.t0)}) = ${g(p.s0[1])}$ fixes the constants, giving $y_h = ${yhStr}$.`)
    }
    lines.push(`Closed forms (differentiating the first gives the second):\n\n$$${p.exactFormula}$$${p.exactDerivFormula ? `\n\n$$${p.exactDerivFormula}$$` : ''}`)
    const span = p.tEnd - p.t0
    const y2Terms = derivTermsOf(derivTermsOf(allTerms))
    const subLines = []
    for (const frac of [0.17, 0.53, 0.89]) {
      const t = p.t0 + frac * span
      const yv = exactFns[0](t), y1 = exactFns[1](t)
      const y2c = evalExponentialTerms(y2Terms, t)[0]
      const rhsc = evalExponentialTerms(monomials, t)[0]
      if (Math.abs(y2c[1]) > 1e-7 || Math.abs(rhsc[1]) > 1e-7) throw new Error('complex residue in substitution display')
      const y2 = y2c[0], rhs = rhsc[0]
      const lhs = y2 + B * y1 + Cc * yv
      if (!(Math.abs(lhs - rhs) <= 1e-6 * Math.max(1, Math.abs(rhs)))) throw new Error('substitution display mismatch')
      subLines.push(`at ${v} = ${g(t)}: $${linOp} = ${f8(y2)}${signedVal(B * y1)}${signedVal(Cc * yv)} = ${f8(lhs)}$, and $q(${v}) = ${f8(rhs)}$ ✓`)
    }
    lines.push(`Check by substitution (computed by code — the operator applied to the closed form equals the forcing):\n\n${subLines.map((x) => `- ${x}`).join('\n')}`)
    const yh0 = evalExponentialTerms(comboTerms, p.t0)
    const yp0 = evalExponentialTerms(partTerms, p.t0)
    if (Math.abs(yh0[0][1]) > 1e-7 || Math.abs(yp0[0][1]) > 1e-7 || Math.abs(yh0[1][1]) > 1e-7 || Math.abs(yp0[1][1]) > 1e-7) throw new Error('complex IC parts')
    lines.push(`Initial-condition checks: $y(${g(p.t0)}) = ${f8(yh0[0][0])} + ${f8(yp0[0][0])} = ${f8(yh0[0][0] + yp0[0][0])}$ ✓ (required ${g(p.s0[0])}); $y'(${g(p.t0)}) = ${f8(yh0[1][0])} + ${f8(yp0[1][0])} = ${f8(yh0[1][0] + yp0[1][0])}$ ✓ (required ${g(p.s0[1])}). Every value below marked "exact" comes from these closed forms.`)
    return `## Exact solution (for comparison)\n\n${lines.join('\n\n')}`
  } catch { return fallback }
}

function writeSystem(r) {
  const { p, byMethod, exactFns, convergence, failures } = r
  const v = p.varName
  const [n0, n1] = p.stateNames
  const parts = [problemLine(p)]
  const bothExact = exactFns[0] && exactFns[1]
  if (bothExact) {
    if (p.kind === 'second') {
      parts.push(exactSectionSecond(p, exactFns))
    } else {
      parts.push(`## Exact solution (for comparison)\n\nEach equation is first-order linear in its own variable alone, so each has a known closed-form exact solution; every value below marked "exact" comes from those closed forms, worked out and verified by code (substituted back into its equation, and checked against its initial condition).`)
    }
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
      // Full stage breakdown, split into one narrower table per variable so
      // every column fits a phone page/PDF (the combined 14-column table
      // lost its last four columns in print export).
      const sep8 = '|---|---|---|---|---|---|---|---|'
      const ell8 = '| … | … | … | … | … | … | … | … |'
      parts.push([`**Stages and values for ${n0}:**`, '', `| n | tₙ | ${n0}ₙ | k₁(${n0}) | k₂(${n0}) | k₃(${n0}) | k₄(${n0}) | ${n0}ₙ₊₁ |`, sep8,
        ...shown.map((row) => row ? `| ${row.n + 1} | ${f8(row.t)} | ${f8(row.s[0])} | ${f8(row.k1[0])} | ${f8(row.k2[0])} | ${f8(row.k3[0])} | ${f8(row.k4[0])} | ${f8(row.sNext[0])} |` : ell8)].join('\n'))
      parts.push([`**Stages and values for ${n1}:**`, '', `| n | tₙ | ${n1}ₙ | k₁(${n1}) | k₂(${n1}) | k₃(${n1}) | k₄(${n1}) | ${n1}ₙ₊₁ |`, sep8,
        ...shown.map((row) => row ? `| ${row.n + 1} | ${f8(row.t)} | ${f8(row.s[1])} | ${f8(row.k1[1])} | ${f8(row.k2[1])} | ${f8(row.k3[1])} | ${f8(row.k4[1])} | ${f8(row.sNext[1])} |` : ell8)].join('\n'))
      const s = rows[0]
      const h2 = g(s.h / 2)
      // Slope lines show the numbers substituted into each derivative
      // evaluation: for a second-order problem w' = q(t) - B w - Cc y is
      // evaluated term by term at the stage state.
      const slopeLine = (stage, tStage, st, kk) => {
        const lin = p.secondLinear
        const qStr = lin ? forcingDisplay(p) : null
        const at = stage === 1 ? ` at ${v} = ${g(tStage)}` : ''
        if (!lin || qStr === null) return `- Stage ${stage} slopes${at}: $k_{${stage},1} = ${f8(kk[0])}$, $k_{${stage},2} = ${f8(kk[1])}$`
        const qVal = kk[1] + lin.Cc * st[0] + lin.B * st[1]
        const qExpr = qStr.replace(new RegExp(`\\b${v}\\b`, 'g'), g(tStage))
        const symTerm = (coef, val) => Math.abs(coef) <= 1e-12 ? '' : `${coef < 0 ? ' - ' : ' + '}${Math.abs(Math.abs(coef) - 1) <= 1e-12 ? `(${f8(val)})` : `${g(Math.abs(coef))}(${f8(val)})`}`
        const valTerm = (coef, val) => Math.abs(coef) <= 1e-12 ? '' : `${coef * val < 0 ? ' - ' : ' + '}${f8(Math.abs(coef * val))}`
        const expr = `${qExpr}${symTerm(-lin.B, st[1])}${symTerm(-lin.Cc, st[0])}`
        const vals = `${f8(qVal)}${valTerm(-lin.B, st[1])}${valTerm(-lin.Cc, st[0])}`
        return `- Stage ${stage} slopes${at}: $k_{${stage},1} = w = ${f8(st[1])}$, $k_{${stage},2} = w' = ${expr} = ${vals} = ${f8(kk[1])}$`
      }
      parts.push([
        `First iteration in full (stage $k_{i,j}$: stage $i$, variable $j$ — variable 1 is ${n0}, variable 2 is ${n1}; both variables share the same stage times and stage states):`,
        '',
        slopeLine(1, s.t, s.s, s.k1),
        `- Stage 2 state at ${v} = ${g(s.t + s.h / 2)}: ${n0} = ${f8(s.s[0])} + ${h2}(${f8(s.k1[0])}) = ${f8(s.s2[0])}; ${n1} = ${f8(s.s[1])} + ${h2}(${f8(s.k1[1])}) = ${f8(s.s2[1])}`,
        slopeLine(2, s.t + s.h / 2, s.s2, s.k2),
        `- Stage 3 state at ${v} = ${g(s.t + s.h / 2)}: ${n0} = ${f8(s.s[0])} + ${h2}(${f8(s.k2[0])}) = ${f8(s.s3[0])}; ${n1} = ${f8(s.s[1])} + ${h2}(${f8(s.k2[1])}) = ${f8(s.s3[1])}`,
        slopeLine(3, s.t + s.h / 2, s.s3, s.k3),
        `- Stage 4 state at ${v} = ${g(s.t + s.h)}: ${n0} = ${f8(s.s[0])} + ${g(s.h)}(${f8(s.k3[0])}) = ${f8(s.s4[0])}; ${n1} = ${f8(s.s[1])} + ${g(s.h)}(${f8(s.k3[1])}) = ${f8(s.s4[1])}`,
        slopeLine(4, s.t + s.h, s.s4, s.k4),
        `- Update: ${n0} = ${f8(s.s[0])} + (${g(s.h)}/6)(${f8(s.k1[0])} + 2(${f8(s.k2[0])}) + 2(${f8(s.k3[0])}) + ${f8(s.k4[0])}) = ${f8(s.sNext[0])}; ${n1} = ${f8(s.s[1])} + (${g(s.h)}/6)(${f8(s.k1[1])} + 2(${f8(s.k2[1])}) + 2(${f8(s.k3[1])}) + ${f8(s.k4[1])}) = ${f8(s.sNext[1])}`,
      ].join('\n'))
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
    const cmpMethod = p.methods.includes('rk4') ? 'rk4' : p.methods[0]
    const cmpRows = byMethod[cmpMethod]
    const cmpStates = [[...p.s0], ...cmpRows.map((r) => r.sNext)]
    const cmpTimes = [p.t0, ...cmpRows.map((r) => r.t + r.h)]
    const fe = (d) => Math.abs(d) < 1e-12 ? '0' : `${d < 0 ? '-' : '+'}${Math.abs(d).toExponential(4)}`
    const cmpLine = (i) => {
      const t = cmpTimes[i]
      const ey = exactFns[0](t), ev = exactFns[1](t)
      return `| ${g(t)} | ${f8(cmpStates[i][0])} | ${f8(ey)} | ${fe(cmpStates[i][0] - ey)} | ${f8(cmpStates[i][1])} | ${f8(ev)} | ${fe(cmpStates[i][1] - ev)} |`
    }
    const cmpIdx = cmpStates.map((_, i) => i)
    const cmpShown = cmpIdx.length <= 26 ? cmpIdx : [...cmpIdx.slice(0, 6), null, ...cmpIdx.slice(-3)]
    parts.push(`## Numerical vs exact comparison (${METHOD_NAME[cmpMethod]}, h = ${g(p.h)})\n\nErrors are numerical - exact at every step (signed; a negative error means the numerical value is below the exact one).\n\n| ${v} | ${n0} (${METHOD_SHORT[cmpMethod]}) | ${n0} exact | error in ${n0} | ${n1} (${METHOD_SHORT[cmpMethod]}) | ${n1} exact | error in ${n1} |\n|---|---|---|---|---|---|---|\n` +
      cmpShown.map((i) => i === null ? '| … | … | … | … | … | … | … |' : cmpLine(i)).join('\n'))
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
    parts.push(`## Convergence study (${METHOD_NAME[convergence.method]})\n\nObserved order $p = \\log\\big(E(h)/E(h/2)\\big)/\\log 2$, where $E(h)$ is the maximum absolute error over every step${bothExact ? ' against the exact solutions' : ' at the endpoint against the finest run (no exact solution is available for this system)'}. The maxima for ${n0} and ${n1} are tracked separately, with the time each maximum occurs; the reduction ratio and observed order use the larger of the two. Calculated from the results, not assumed.\n\n| h | Max error in ${n0} | at ${v} | Max error in ${n1} | at ${v} | Error reduction ratio | Observed order p |\n|---|---|---|---|---|---|---|` +
      convergence.runs.map((run, i) => {
        const ratio = i > 0 && run.error > 0 ? convergence.runs[i - 1].error / run.error : null
        return `\n| ${g(run.h)} | ${run.maxErrY.toExponential(4)} | ${g(run.tMaxY)} | ${run.maxErrV.toExponential(4)} | ${g(run.tMaxV)} | ${ratio === null ? '—' : ratio.toFixed(2)} | ${run.order === null ? '—' : run.order.toFixed(2)} |`
      }).join(''))
  }
  if (failures.length) {
    parts.push(`**Do not rely on this result: independent verification disagreed (${failures.slice(0, 4).join('; ')}${failures.length > 4 ? '; …' : ''}).**`)
    return parts.join('\n\n')
  }
  // One graph per variable on its own axis — overlaying y and y' on a
  // shared axis (the old combined graph) hides how each variable behaves.
  const methodLabel = p.methods.length === 1 ? METHOD_SHORT[p.methods[0]] : null
  for (let i = 0; i < 2; i++) {
    const series = []
    if (bothExact) {
      const pts = []
      for (let k = 0; k <= 40; k++) { const t = p.t0 + (p.tEnd - p.t0) * k / 40; pts.push([Number(t.toFixed(8)), Number(exactFns[i](t).toFixed(8))]) }
      series.push({ name: `${p.stateNames[i]} exact`, points: pts, line: true, markers: false })
    }
    for (const method of p.methods) {
      const rows = byMethod[method]
      series.push({
        name: `${p.stateNames[i]} ${METHOD_SHORT[method]}`,
        points: [[Number(p.t0.toFixed(8)), Number(p.s0[i].toFixed(8))], ...rows.map((row) => [Number((row.t + row.h).toFixed(8)), Number(row.sNext[i].toFixed(8))])],
        line: true,
      })
    }
    const title = bothExact
      ? `${p.stateNames[i]}(${v}): exact${methodLabel ? ` and ${methodLabel}` : ''} numerical`
      : `${p.stateNames[i]}(${v}): ${p.methods.map((m) => METHOD_SHORT[m]).join(', ')} numerical`
    const graph = { type: 'graph', title, xlabel: `${v} (${v === 't' ? 'time' : 'x'})`, ylabel: p.stateNames[i], series }
    const block = `\`\`\`graph\n${JSON.stringify(graph)}\n\`\`\``
    if (i === 0) {
      const heading = bothExact
        ? (methodLabel ? `Exact and ${methodLabel} numerical solution comparison` : 'Exact and numerical solution comparison')
        : 'Numerical solution comparison'
      parts.push(`## ${heading}\n\n${block}`)
    } else {
      parts.push(block)
    }
  }
  if (convergence) {
    const errGraph = {
      type: 'graph', logx: true, logy: true,
      title: `${METHOD_SHORT[convergence.method]} max error (over all steps) against step size (log-log)`,
      xlabel: 'h step size', ylabel: 'max absolute error',
      series: [{ name: `${METHOD_NAME[convergence.method]} max absolute error`, points: [...convergence.runs].reverse().map((run) => [Number(run.h.toFixed(8)), Number(run.error.toFixed(10))]), line: true }],
    }
    parts.push(`## Error against step size\n\n\`\`\`graph\n${JSON.stringify(errGraph)}\n\`\`\``)
  }
  parts.push(`## Final answer\n\n` + p.methods.map((method) => {
    const end = byMethod[method][byMethod[method].length - 1].sNext
    return `$$\\boxed{y(${g(p.tEnd)}) \\approx ${f5(end[0])},\\qquad ${n1}(${g(p.tEnd)}) \\approx ${f5(end[1])} \\quad (${METHOD_NAME[method]},\\ h = ${g(p.h)})}$$`
  }).join('\n\n'))
  // Name only the methods actually used — an RK4-only answer must not
  // talk about Heun predictors it never computed.
  const verifyBits = []
  if (p.methods.includes('euler')) verifyBits.push('each Euler slope')
  if (p.methods.includes('heun')) verifyBits.push('each Heun predictor/corrector')
  if (p.methods.includes('rk4')) verifyBits.push('each RK4 stage')
  const verifyPhrase = verifyBits.length > 1 ? `${verifyBits.slice(0, -1).join(', ')} and ${verifyBits[verifyBits.length - 1]}` : verifyBits[0]
  // Name exactly what was checked: the stages were recomputed independently;
  // exact values, errors, maxima and orders were computed from a closed
  // form that was itself checked (substitution + both initial conditions)
  // before use. Graph points are plotted from these same computed values.
  const checkedBits = [`${verifyPhrase} recomputed independently from the system equations`]
  if (bothExact) checkedBits.push('the exact values, comparison errors, maxima and observed orders computed from the closed-form solution, which was checked by substitution into the equation and against both initial conditions before use')
  else if (convergence) checkedBits.push('the convergence errors computed against the finest run')
  checkedBits.push('all graph points plotted from these computed values')
  parts.push(`_Checked by code before being shown: ${checkedBits.join('; ')}._`)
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
