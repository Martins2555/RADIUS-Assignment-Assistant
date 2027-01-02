// RADIUS maths guard. Plain code, runs in a few milliseconds, never calls the AI,
// so it adds no thinking time.
//
//  1. verifiedFacts(question): for problems where the maths is fixed (Miller
//     indices from intercepts, thin lens, simply supported beam, resistors in
//     series or parallel) it works out the exact answer from the student's own
//     numbers. The text goes into the AI's instructions, so every run gives the
//     same correct numbers. It returns '' unless it is sure of what it read.
//  2. auditArithmetic(reply): re-calculates the plain number lines in a worked
//     solution (like "13.75 x 6 = 82.4") and reports the ones that do not add up.
//     M6: degree-marked trig (sin 30°), ln/log/log_b and exp/e^x display-math
//     segments are audited too. Trig without a degree mark stays unaudited
//     (radians would be a guess), as do inverse trig and symbolic segments.

const num = (s) => Number(String(s).replace(/,/g, ''))
const fmt = (n, dp = 2) => {
  if (!Number.isFinite(n)) return String(n)
  const r = Math.round(n * 10 ** dp) / 10 ** dp
  return String(Object.is(r, -0) ? 0 : r)
}
const sig = (n, s = 4) => String(Number(n.toPrecision(s)))
const gcd = (a, b) => (b ? gcd(b, a % b) : Math.abs(a))
const lcm = (a, b) => Math.abs(a * b) / gcd(a, b)

// ---------------------------------------------------------------------------
// 1. Exact answers
// ---------------------------------------------------------------------------
function toFraction(x) {
  // x is a finite number such as 0.5 or 1.5; returns [numerator, denominator]
  for (let d = 1; d <= 1000; d++) {
    const n = Math.round(x * d)
    if (Math.abs(n / d - x) < 1e-9) return [n, d]
  }
  return null
}

function parseIntercept(tok) {
  const t = String(tok).trim().replace(/[a-c]$/i, '').replace(/\s+/g, '')
  if (/^(?:\\infty|\u221E|inf|infinity)$/i.test(t)) return Infinity
  const f = /^(-?\d+(?:\.\d+)?)\/(\d+(?:\.\d+)?)$/.exec(t)
  if (f) return Number(f[1]) / Number(f[2])
  if (/^-?\d+(?:\.\d+)?$/.test(t)) return Number(t)
  return NaN
}

function millerFacts(q) {
  if (!/miller|crystal|lattice|unit cell|\bplanes?\b/i.test(q) || !/intercept/i.test(q)) return null
  const lines = []
  const TOK = '(-?[\\d./]+\\s*[a-c]?|\\\\infty|\\u221E|infinity|inf)'
  const re = new RegExp('intercepts?[^.\\n]{0,80}?(?:at|of|are|=|:|\\()\\s*\\(?\\s*' + TOK + '\\s*(?:,|and|;)\\s*' + TOK + '\\s*(?:,|and|;)\\s*' + TOK, 'i')
  const m = re.exec(q)
  if (m) {
    const v = [m[1], m[2], m[3]].map(parseIntercept)
    if (v.every((x) => !Number.isNaN(x)) && v.some((x) => Number.isFinite(x) && x !== 0) && v.every((x) => x !== 0)) {
      const recips = v.map((x) => (x === Infinity ? 0 : 1 / x))
      const fr = recips.map((x) => toFraction(x))
      if (fr.every(Boolean)) {
        const L = fr.reduce((a, [, d]) => lcm(a, d), 1)
        let ints = fr.map(([n, d]) => (n * L) / d)
        const g = ints.reduce((a, b) => gcd(a, b), 0) || 1
        ints = ints.map((x) => x / g)
        lines.push(`The plane's Miller indices are (hkl) = (${ints.join(' ')}). Intercept reciprocals are (${recips.map((x) => fmt(x, 4)).join(', ')}) before clearing fractions. Any diagram must use h=${ints[0]}, k=${ints[1]}, l=${ints[2]}.`)
        const a = /(?:lattice (?:parameter|constant)|\ba\b)\s*(?:=|of|is)?\s*(\d+(?:\.\d+)?)\s*(\u00C5|A\b|\u00E5|nm|pm)/i.exec(q)
        if (a && /cubic|cube|sc\b|fcc|bcc/i.test(q + ' ')) {
          const dsp = Number(a[1]) / Math.sqrt(ints.reduce((s, x) => s + x * x, 0))
          lines.push(`For a cubic lattice with a = ${a[1]} ${a[2]}, the spacing d_hkl = a / sqrt(h^2 + k^2 + l^2) = ${sig(dsp)} ${a[2]}.`)
        }
      }
    }
  }
  return lines.length ? lines : null
}

function lensFacts(q, K) {
  if (!/\blens\b/i.test(q) || /\bmirror\b/i.test(q)) return null
  const f = /\bf\s*=\s*(-?\d+(?:\.\d+)?)\s*(cm|mm|m)\b|focal length[^\d-]{0,25}(-?\d+(?:\.\d+)?)\s*(cm|mm|m)\b/i.exec(q)
  const u = /\bu\s*=\s*(-?\d+(?:\.\d+)?)\s*(cm|mm|m)\b|object (?:distance|is placed|placed)[^\d-]{0,30}(-?\d+(?:\.\d+)?)\s*(cm|mm|m)\b/i.exec(q)
  if (!f || !u) return null
  const unit = (f[2] || f[4]).toLowerCase()
  if (unit !== (u[2] || u[4]).toLowerCase()) return null
  let fv = Math.abs(num(f[1] || f[3]))
  const uv = Math.abs(num(u[1] || u[3]))
  const diverging = /diverging|concave lens/i.test(q) || num(f[1] || f[3]) < 0
  if (diverging) fv = -fv
  if (!fv || !uv) return null
  if (Math.abs(uv - fv) < 1e-9) return [`Object at the focal point: the image forms at infinity.`]
  const v = (fv * uv) / (uv - fv) // real-is-positive: 1/v = 1/f - 1/u
  const m = -v / uv
  if (K) K.items.push({ label: 'image distance', value: Math.abs(v), unit })
  const nature = v > 0 ? 'real and inverted' : 'virtual and upright (same side as the object)'
  return [`Thin lens (1/f = 1/v + 1/u, real-is-positive): image distance |v| = ${sig(Math.abs(v))} ${unit}, magnification |m| = ${sig(Math.abs(m))}, image is ${nature}.`]
}

function beamFacts(q, K) {
  if (!/simply[- ]supported/i.test(q)) return null
  if (/overhang|cantilever|fixed|moment|couple|triangular|varying|uvl|inclined|hinge|continuous|three supports|\bfrom (?:support )?B\b|from the right/i.test(q)) return null
  const L = /(?:span|length|long)\D{0,12}?(\d+(?:\.\d+)?)\s*m\b|(\d+(?:\.\d+)?)\s*m\s*(?:long|span)/i.exec(q)
  if (!L) return null
  const len = num(L[1] || L[2])
  if (!(len > 0)) return null
  const loads = []
  let rest = q
  const udl = /(\d+(?:\.\d+)?)\s*kN\s*\/\s*m/gi
  let um
  while ((um = udl.exec(q))) {
    // the words that describe this load, up to "and", a comma or a full stop
    const tail = q.slice(um.index + um[0].length, um.index + um[0].length + 80).split(/\band\b|[,;]|\.(?!\d)|\n/i)[0]
    const seg = um[0] + tail
    const w = num(um[1])
    let from = 0
    let to = len
    const r = /(?:from|between)\s*(\d+(?:\.\d+)?)\s*m?\s*(?:to|and)\s*(\d+(?:\.\d+)?)\s*m/i.exec(q.slice(um.index, um.index + um[0].length + 80))
    if (r) { from = num(r[1]); to = num(r[2]) } else if (!/entire|whole|full|over the span|across|throughout|total/i.test(seg)) return null
    if (!(to > from) || to > len + 1e-9) return null
    loads.push({ P: w * (to - from), x: (from + to) / 2 })
    rest = rest.replace(seg, ' ')
  }
  const pt = /(\d+(?:\.\d+)?)\s*kN(?!\s*\/|\s*m\b|\s*\.m)[^.\n]{0,40}?(?:at|@)\s*(\d+(?:\.\d+)?)\s*m\b/gi
  let pm
  while ((pm = pt.exec(rest))) {
    const x = num(pm[2])
    if (x < 0 || x > len + 1e-9) return null
    loads.push({ P: num(pm[1]), x })
  }
  if (!loads.length) return null
  // Every kN figure in the text must have been understood, or we stay silent.
  const kn = (q.match(/\d+(?:\.\d+)?\s*kN(?!\s*\/\s*m|\s*m\b)/gi) || []).length
  const knm = (q.match(/\d+(?:\.\d+)?\s*kN\s*\/\s*m/gi) || []).length
  const pointCount = loads.length - (q.match(/\d+(?:\.\d+)?\s*kN\s*\/\s*m/gi) || []).length
  if (pointCount !== kn || knm !== loads.length - pointCount) return null
  const total = loads.reduce((s, l) => s + l.P, 0)
  const RB = loads.reduce((s, l) => s + l.P * l.x, 0) / len
  const RA = total - RB
  if (K) { K.items.push({ label: 'reaction R_A', value: RA, unit: 'kN' }); K.items.push({ label: 'reaction R_B', value: RB, unit: 'kN' }) }
  return [`Simply supported beam, span ${fmt(len, 3)} m, supports at both ends (A at the left end, B at the right end), loads measured from A. Total load ${fmt(total, 3)} kN. Reactions (upward): R_A = ${fmt(RA, 3)} kN and R_B = ${fmt(RB, 3)} kN. Any diagram must show these loads and supports.`]
}

function resistorFacts(q, K) {
  const series = /\bseries\b/i.test(q)
  const parallel = /\bparallel\b/i.test(q)
  if (series === parallel) return null
  if (/internal resistance|emf|capacitor|inductor|bridge|wheatstone|delta|star|\bY\b|and then|connected to|combined with/i.test(q)) return null
  const vals = [...q.matchAll(/(\d+(?:\.\d+)?)\s*(?:\u03A9|\u2126|ohms?|\bR\b)/gi)].map((m) => num(m[1]))
  if (vals.length < 2 || vals.some((v) => !(v > 0))) return null
  const req = series ? vals.reduce((a, b) => a + b, 0) : 1 / vals.reduce((a, b) => a + 1 / b, 0)
  if (K) K.items.push({ label: 'equivalent resistance', value: req, unit: 'ohms' })
  const lines = [`${vals.length} resistors (${vals.join(', ')} ohms) in ${series ? 'series' : 'parallel'}: equivalent resistance R_eq = ${sig(req)} ohms.`]
  const V = /(\d+(?:\.\d+)?)\s*V\b(?!\s*\/)/.exec(q)
  if (V) {
    const v = num(V[1])
    const I = v / req
    lines.push(`With a ${v} V supply the total current is ${sig(I)} A. ${series ? 'Voltage across each resistor: ' + vals.map((r) => `${sig(I * r)} V`).join(', ') : 'Current in each branch: ' + vals.map((r) => `${sig(v / r)} A`).join(', ')} (in the order given).`)
  }
  return lines
}


// Open channels (trapezoidal, rectangular): optimum section or normal depth, Chezy or Manning.
function solveDepth(Qt, fn) {
  // fn(y) = discharge at depth y; increasing in y. Bisection, so it cannot be wrong by rounding.
  let lo = 1e-6
  let hi = 1
  for (let k = 0; k < 60 && fn(hi) < Qt; k++) hi *= 2
  if (fn(hi) < Qt) return NaN
  for (let k = 0; k < 200; k++) {
    const mid = (lo + hi) / 2
    if (fn(mid) < Qt) lo = mid
    else hi = mid
  }
  return (lo + hi) / 2
}

function channelOne(q, col, qno) {
  if (!/trapezoid|rectangular (?:channel|section)|open channel/i.test(q)) return null
  if (/compound|triangular|circular|pipe|weir|flume|hydraulic jump|specific energy|critical depth|gradually|backwater/i.test(q)) return null
  const rect = /rectangular/i.test(q) && !/trapezoid/i.test(q)
  let m = rect ? 0 : NaN
  if (!rect) {
    const hv = /(\d+(?:\.\d+)?)\s*H\s*(?::|to)\s*(\d+(?:\.\d+)?)\s*V/i.exec(q)
    const vh = /(\d+(?:\.\d+)?)\s*V\s*(?::|to)\s*(\d+(?:\.\d+)?)\s*H/i.exec(q)
    if (hv) m = num(hv[1]) / num(hv[2])
    else if (vh) m = num(vh[2]) / num(vh[1])
  }
  if (!Number.isFinite(m) || m < 0) return null
  const Qm = /(\d+(?:\.\d+)?)\s*m\s*(?:\^\s*3|\u00B3|3)\s*\/\s*s/i.exec(q)
  if (!Qm) return null
  const Q = num(Qm[1])
  let S = NaN
  const s1 = /\b1\s*in\s*(\d+(?:\.\d+)?)/i.exec(q)
  const s2 = /\b1\s*(?:\/|:)\s*(\d{2,})\b/.exec(q)
  const s3 = /(?:slope|gradient)\s*(?:of|=|is)?\s*(0?\.\d+)/i.exec(q)
  const s4 = /\bS(?:_?0)?\s*=\s*(0?\.\d+)/.exec(q)
  if (s1) S = 1 / num(s1[1])
  else if (s2) S = 1 / num(s2[1])
  else if (s3) S = num(s3[1])
  else if (s4) S = num(s4[1])
  if (!(S > 0) || !(Q > 0)) return null
  const ch = /chezy[^\d]{0,40}?(\d+(?:\.\d+)?)/i.exec(q)
  const mn = /(?:manning[^\d]{0,30}?|\bn\s*=\s*)(0?\.\d+)/i.exec(q)
  let kind
  let K
  if (ch && !mn) { kind = 'chezy'; K = num(ch[1]) } else if (mn && !ch) { kind = 'manning'; K = num(mn[1]) } else return null
  const Qof = (A, R) => (kind === 'chezy' ? A * K * Math.sqrt(R * S) : (1 / K) * A * Math.pow(R, 2 / 3) * Math.sqrt(S))
  const optimum = /optimum|most (?:efficient|economical)|best hydraulic|economical section|most economic/i.test(q)
  const bm = /(?:bottom|base) width(?: of| is| =)?\s*(\d+(?:\.\d+)?)\s*m\b|(\d+(?:\.\d+)?)\s*m\s*(?:wide )?bottom width|\bb\s*=\s*(\d+(?:\.\d+)?)\s*m\b/i.exec(q)
  const out = []
  const law = kind === 'chezy' ? `Chezy C = ${K}, Q = A C sqrt(R S)` : `Manning n = ${K}, Q = (1/n) A R^(2/3) S^(1/2)`
  if (optimum && !bm) {
    const r1 = Math.sqrt(1 + m * m)
    const bRatio = 2 * (r1 - m) // b = bRatio * y
    const aRatio = bRatio + m // A = aRatio * y^2
    const y = solveDepth(Q, (yy) => Qof(aRatio * yy * yy, yy / 2))
    if (!Number.isFinite(y)) return null
    const b = bRatio * y
    const A = aRatio * y * y
    const T = b + 2 * m * y
    const V = Q / A
    const coef = kind === 'chezy' ? aRatio * K * Math.sqrt(S / 2) : (aRatio / K) * Math.pow(0.5, 2 / 3) * Math.sqrt(S)
    const pw = kind === 'chezy' ? 2.5 : 8 / 3
    if (col) {
      const tag = qno ? `Q${qno} ` : ''
      col.given.push(`${tag}optimum trapezoidal channel, side slope ${sig(m)}H:1V, S = ${sig(S)}, Q = ${Q} m3/s, ${kind === 'chezy' ? 'Chezy C' : 'Manning n'} = ${K}`)
      col.items.push({ label: tag + 'depth y', value: y, unit: 'm' }, { label: tag + 'bottom width b', value: b, unit: 'm' }, { label: tag + 'top width T', value: T, unit: 'm' })
    }
    out.push(`Optimum (most efficient) trapezoidal section, side slope m = ${sig(m)} horizontal per 1 vertical, bed slope S = ${sig(S)}, Q = ${Q} m^3/s, ${law}. Conditions: R = y/2 and b = 2y(sqrt(1+m^2) - m) = ${sig(bRatio)} y. Then A = (b + m y) y = ${sig(aRatio)} y^2. The equation reduces to Q = ${sig(coef)} y^${pw}, so y^${pw} = ${sig(Q / coef)}.`)
    out.push(`Exact answers: depth y = ${sig(y)} m, bottom width b = ${sig(b)} m, top width T = b + 2 m y = ${sig(T)} m, area A = ${sig(A)} m^2, R = ${sig(y / 2)} m, velocity V = ${sig(V)} m/s. Give y, b and T in the final answer.`)
    return out
  }
  if (bm && /normal depth|depth of flow|depth of water|find the depth|determine the depth/i.test(q) && !optimum) {
    const b = num(bm[1] || bm[2] || bm[3])
    if (!(b > 0)) return null
    const Af = (y) => (b + m * y) * y
    const Pf = (y) => b + 2 * y * Math.sqrt(1 + m * m)
    const y = solveDepth(Q, (yy) => Qof(Af(yy), Af(yy) / Pf(yy)))
    if (!Number.isFinite(y)) return null
    const A = Af(y)
    const P = Pf(y)
    const R = A / P
    const target = kind === 'chezy' ? Q / (K * Math.sqrt(S)) : (Q * K) / Math.sqrt(S)
    if (col) {
      const tag = qno ? `Q${qno} ` : ''
      col.given.push(`${tag}trapezoidal channel, b = ${b} m, side slope ${sig(m)}H:1V, S = ${sig(S)}, Q = ${Q} m3/s, ${kind === 'chezy' ? 'Chezy C' : 'Manning n'} = ${K}`)
      col.items.push({ label: tag + 'normal depth y', value: y, unit: 'm' })
    }
    out.push(`Normal depth in a trapezoidal channel, b = ${b} m, side slope m = ${sig(m)}, Q = ${Q} m^3/s, S = ${sig(S)}, ${law}. The equation to solve for y is ${kind === 'chezy' ? 'A R^(1/2)' : 'A R^(2/3)'} = ${sig(target)}, with A = (b + m y) y and P = b + 2 y sqrt(1+m^2) = ${b} + ${sig(2 * Math.sqrt(1 + m * m))} y.`)
    out.push(`Exact answer: normal depth y = ${sig(y)} m (A = ${sig(A)} m^2, P = ${sig(P)} m, R = ${sig(R)} m, V = ${sig(Q / A)} m/s). Show a trial-and-error table of at least 3 trials that brackets this value, and check Q at the end.`)
    return out
  }
  return null
}

function channelFacts(q, K) {
  // A message may hold several numbered questions: solve each one on its own.
  const parts = q.split(/(?:^|\n)\s*(?=\d{1,2}[.)]\s)/).filter((x) => x.trim())
  const segs = parts.length > 1 ? parts : [q]
  const lines = []
  segs.forEach((seg, i) => {
    const qn = (/^\s*(\d{1,2})[.)]/.exec(seg) || [])[1]
    const r = channelOne(seg, K, segs.length > 1 ? qn || i + 1 : '')
    if (r) {
      const tag = segs.length > 1 ? `(Question ${(/^\s*(\d{1,2})[.)]/.exec(seg) || [])[1] || i + 1}) ` : ''
      lines.push(...r.map((l) => tag + l))
    }
  })
  return lines.length ? lines : null
}

function runFacts(question, K) {
  const q = String(question || '').replace(/^\[The student is replying to [\s\S]*?"\]\s*/i, '').slice(0, 4000)
  if (!q.trim()) return []
  const all = []
  for (const fn of [millerFacts, lensFacts, beamFacts, resistorFacts, channelFacts]) {
    try { const r = fn(q, K); if (r) all.push(...r) } catch (e) { /* skip this one */ }
  }
  return all
}

export function verifiedFacts(question) {
  try {
    const all = runFacts(question, null)
    if (!all.length) return ''
    return `VERIFIED RESULTS (calculated exactly by RADIUS's own calculator from the numbers in the student's message). These are correct: use them exactly, and make every step, the final answer and any drawing agree with them. Show the method as normal. If the student's problem clearly differs from the assumptions stated here, ignore this block.\n${all.map((l) => '- ' + l).join('\n')}`
  } catch (e) {
    return ''
  }
}

// For questions that arrive as a photo: the question text was read from the photo by a
// small separate AI call (running at the same time as the main answer, so nothing waits).
// Once the answer is finished, the exact results worked out from that text are compared with
// the numbers in the answer. A short note is added only when they disagree.
const numsIn = (t) => [...String(t || '').replace(/(\d),(\d{3})(?!\d)/g, '$1$2').matchAll(/-?\d+(?:\.\d+)?/g)].map((m) => Number(m[0]))

export function imageCheckNote(reply, transcript) {
  try {
    const K = { items: [], given: [] }
    runFacts(transcript, K)
    if (!K.items.length) return ''
    const nums = numsIn(String(reply || '').replace(/```[\s\S]*?```/g, ' '))
    const wrong = K.items.filter((it) => !nums.some((n) => Math.abs(n - it.value) <= Math.abs(it.value) * 0.01 + 1e-9))
    if (!wrong.length) return ''
    const list = K.items.map((it) => `${it.label} = ${sig(it.value, 4)} ${it.unit}`).join('; ')
    const bad = wrong.map((it) => it.label).join(', ')
    return `\n\n> **Calculator check:** I read your photo as: ${K.given.length ? K.given.join(' | ') : 'the values in the question'}. RADIUS's own calculator gets **${list}**. The working does not match on: ${bad}. Please use the calculator values, or tap Regenerate.`
  } catch (e) {
    return ''
  }
}

// ---------------------------------------------------------------------------
// 2. Re-checking the number lines of a worked solution
// ---------------------------------------------------------------------------
function evalNumeric(src) {
  const s = String(src).replace(/\s+/g, '')
  let i = 0
  const fail = () => { throw new Error('x') }
  function expr() {
    let v = term()
    while (s[i] === '+' || s[i] === '-') { const op = s[i++]; const r = term(); v = op === '+' ? v + r : v - r }
    return v
  }
  const FUNCS = ['sinD', 'cosD', 'tanD', 'secD', 'cscD', 'cotD', 'log10', 'logb', 'ln', 'exp', 'sqrt']
  function term() {
    let v = unary()
    for (;;) {
      if (s[i] === '*') { i++; v *= unary() } else if (s[i] === '/') { i++; v /= unary() } else if (s[i] === '(' || s.startsWith('pi', i) || FUNCS.some((f) => s.startsWith(f, i))) v *= power()
      else return v
    }
  }
  // A minus sign binds looser than a power, as in maths: -3^2 is -(3^2) = -9, and -pi^2 is -(pi^2).
  function unary() {
    if (s[i] === '-') { i++; return -unary() }
    if (s[i] === '+') { i++; return unary() }
    return power()
  }
  function power() {
    const b = atom()
    if (s[i] === '^') { i++; return Math.pow(b, unary()) }
    return b
  }
  function atom() {
    if (s[i] === '(') { i++; const v = expr(); if (s[i] !== ')') fail(); i++; return v }
    const fn = FUNCS.find((f) => s.startsWith(f, i))
    if (fn) {
      i += fn.length
      if (s[i] !== '(') fail()
      i++
      const a = expr()
      let b
      if (fn === 'logb') { if (s[i] !== ';') fail(); i++; b = expr() }
      if (s[i] !== ')') fail()
      i++
      const rad = (a * Math.PI) / 180
      const pole = ((a % 180) + 180) % 180 // degrees, folded to [0, 180)
      switch (fn) {
        case 'sinD': return Math.sin(rad)
        case 'cosD': return Math.cos(rad)
        case 'tanD': if (Math.abs(pole - 90) < 1e-9) fail(); return Math.tan(rad)
        case 'secD': if (Math.abs(pole - 90) < 1e-9) fail(); return 1 / Math.cos(rad)
        case 'cscD': if (pole < 1e-9) fail(); return 1 / Math.sin(rad)
        case 'cotD': if (pole < 1e-9) fail(); return 1 / Math.tan(rad)
        case 'ln': if (!(a > 0)) fail(); return Math.log(a)
        case 'log10': if (!(a > 0)) fail(); return Math.log10(a)
        case 'logb': if (!(a > 0) || a === 1 || !(b > 0)) fail(); return Math.log(b) / Math.log(a)
        case 'exp': return Math.exp(a)
        case 'sqrt': return Math.sqrt(a)
        default: return fail()
      }
    }
    if (s.startsWith('pi', i)) { i += 2; return Math.PI }
    const m = /^(?:\d+\.?\d*|\.\d+)/.exec(s.slice(i))
    if (!m) fail()
    i += m[0].length
    return Number(m[0])
  }
  const v = expr()
  if (i !== s.length || !Number.isFinite(v)) fail()
  return v
}

function topLevelSplit(block) {
  // splits on = and \approx outside braces; returns [{text, op}] where op is the operator before it
  const parts = []
  let depth = 0
  let cur = ''
  let op = ''
  for (let i = 0; i < block.length; i++) {
    const ch = block[i]
    if (ch === '{') depth++
    else if (ch === '}') depth--
    if (depth === 0 && block.startsWith('\\approx', i)) { parts.push({ text: cur, op }); cur = ''; op = '~'; i += 6; continue }
    if (depth === 0 && ch === '\u2248') { parts.push({ text: cur, op }); cur = ''; op = '~'; continue }
    if (depth === 0 && ch === '=' && block[i - 1] !== '\\' && block[i - 1] !== '<' && block[i - 1] !== '>' && block[i - 1] !== '!') { parts.push({ text: cur, op }); cur = ''; op = '='; continue }
    cur += ch
  }
  parts.push({ text: cur, op })
  return parts
}

// M6: rewrite unambiguous function segments into the internal forms
// evalNumeric understands: sinD(30) for degree-marked trig only, ln(x),
// log10(x) for plain log, logb(base;arg), exp(x) for exp and e^x. Anything
// ambiguous (trig with no degree mark, sin^-1, e^x with a letter exponent,
// a function of a variable) is left as letters, so cleanSegment rejects the
// segment and it stays unaudited rather than guessed at.
function extractBalanced(s, start, open, close) {
  if (s[start] !== open) return null
  let depth = 0
  for (let i = start; i < s.length; i++) {
    if (s[i] === open) depth++
    else if (s[i] === close) { depth--; if (depth === 0) return [s.slice(start + 1, i), i + 1] }
  }
  return null
}

// One function argument at position pos: a parenthesised expression, a
// \frac/\sqrt form, or a bare number / e / pi. Returns [text, end, paren].
function functionArgument(s, pos) {
  let i = pos
  while (s[i] === ' ') i++
  if (s[i] === '(') {
    const r = extractBalanced(s, i, '(', ')')
    return r ? [r[0], r[1], true] : null
  }
  const frac = /^\\[dt]?frac\s*/.exec(s.slice(i))
  if (frac) {
    let j = i + frac[0].length
    const a = extractBalanced(s, j, '{', '}')
    if (!a) return null
    j = a[1]
    while (s[j] === ' ') j++
    const b = extractBalanced(s, j, '{', '}')
    return b ? [s.slice(i, b[1]), b[1], false] : null
  }
  const sqrt = /^\\sqrt\s*/.exec(s.slice(i))
  if (sqrt) {
    const a = extractBalanced(s, i + sqrt[0].length, '{', '}')
    return a ? [s.slice(i, a[1]), a[1], false] : null
  }
  const bare = /^[+-]?(?:\d+\.?\d*|\.\d+)|^\\pi\b|^pi\b|^e\b/.exec(s.slice(i))
  return bare ? [bare[0], i + bare[0].length, false] : null
}

function transformFunctions(s) {
  let out = s
  let from = 0
  for (;;) {
    const m = /\b(sin|cos|tan|sec|csc|cot|ln|log|exp)(?![a-z])/.exec(out.slice(from))
    if (!m) break
    const start = from + m.index
    const name = m[1]
    let pos = start + name.length
    const isTrig = ['sin', 'cos', 'tan', 'sec', 'csc', 'cot'].includes(name)
    let replacement = null
    let end = pos
    if (isTrig) {
      let power = ''
      const pw = /^\s*\^\s*(?:\{\s*(-?\d+)\s*\}|(-?\d+))/.exec(out.slice(pos))
      if (pw) { power = pw[1] || pw[2]; pos += pw[0].length }
      if (power !== '-1') {
        const arg = functionArgument(out, pos)
        if (arg) {
          const [text, argEnd, paren] = arg
          if (paren && text.includes('°')) {
            replacement = `${name}D(${transformFunctions(text.replace(/°/g, ' '))})`
            end = argEnd
          } else if (!paren && /^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(text.trim())) {
            const deg = /^\s*°/.exec(out.slice(argEnd))
            if (deg) { replacement = `${name}D(${text.trim()})`; end = argEnd + deg[0].length }
          }
          if (replacement && power) replacement = `(${replacement})^${power}`
        }
      }
    } else {
      let base = null
      if (name === 'log') {
        const attached = /^(\d+(?:\.\d+)?)(?=\s*\()/.exec(out.slice(pos)) // plain log2(8)
        if (attached) { base = attached[1]; pos += attached[0].length }
        const bs = base == null ? /^\s*_\s*/.exec(out.slice(pos)) : null
        if (bs) {
          const at = pos + bs[0].length
          const braced = extractBalanced(out, at, '{', '}')
          const bareBase = braced ? null : /^(?:\d+\.?\d*|\.\d+)/.exec(out.slice(at))
          if (braced) { base = braced[0]; pos = braced[1] } else if (bareBase) { base = bareBase[0]; pos = at + bareBase[0].length }
        }
      }
      const arg = functionArgument(out, pos)
      if (arg) {
        let argText = arg[0]
        end = arg[1]
        // A bare argument keeps its exponent: \ln e^2 is ln(e^2), \log 10^3
        // is log(1000), not (ln e)^2 or (log 10)^3.
        if (!arg[2]) {
          const pw = /^\s*\^\s*/.exec(out.slice(end))
          if (pw) {
            const at = end + pw[0].length
            const braced = extractBalanced(out, at, '{', '}')
            const paren = braced ? null : extractBalanced(out, at, '(', ')')
            const bare = braced || paren ? null : /^[+-]?(?:\d+\.?\d*|\.\d+)/.exec(out.slice(at))
            if (braced) { argText += `^{${braced[0]}}`; end = braced[1] } else if (paren) { argText += `^(${paren[0]})`; end = paren[1] } else if (bare) { argText += `^${bare[0]}`; end = at + bare[0].length }
          }
        }
        // Inside a log/exp argument a standalone e is Euler's number.
        const inner = transformFunctions(argText).replace(/\be\b/g, 'exp(1)')
        const baseText = base != null ? transformFunctions(base).replace(/\be\b/g, 'exp(1)') : null
        replacement = name === 'log' ? (baseText != null ? `logb(${baseText};${inner})` : `log10(${inner})`) : `${name}(${inner})`
      }
    }
    if (replacement == null) { from = pos; continue } // leave the letters; segment stays unaudited
    out = out.slice(0, start) + replacement + out.slice(end)
    from = start + replacement.length
  }
  // e^x with a numeric/function exponent becomes exp(x). A letter exponent
  // (e^x, e^t) is symbolic and stays unaudited.
  let eFrom = 0
  for (;;) {
    const m = /\be\s*\^\s*/.exec(out.slice(eFrom))
    if (!m) break
    const start = eFrom + m.index
    const pos = start + m[0].length
    let replacement = null
    let end = pos
    const braced = extractBalanced(out, pos, '{', '}')
    const paren = braced ? null : extractBalanced(out, pos, '(', ')')
    const bare = braced || paren ? null : /^[+-]?(?:\d+\.?\d*|\.\d+)/.exec(out.slice(pos))
    if (braced) { replacement = `exp(${braced[0]})`; end = braced[1] } else if (paren) { replacement = `exp(${paren[0]})`; end = paren[1] } else if (bare) { replacement = `exp(${bare[0]})`; end = pos + bare[0].length }
    if (replacement == null) { eFrom = pos; continue }
    out = out.slice(0, start) + replacement + out.slice(end)
    eFrom = start + replacement.length
  }
  return out
}

// Student-readable form of an audited segment for the check note.
function showSegment(text) {
  return text
    .replace(/\b(sin|cos|tan|sec|csc|cot)D\(([^()]*)\)/g, '$1($2°)')
    .replace(/\b(sin|cos|tan|sec|csc|cot)D\(/g, '$1(')
    .replace(/\blogb\(([^;()]*);([^()]*)\)/g, 'log_$1($2)')
    .replace(/\blog10\(/g, 'log(')
    .replace(/\bexp\(([^()]*)\)/g, 'e^($1)')
}

function cleanSegment(raw) {
  let s = raw
  // A written-out degree mark counts the same as ° (sin 30 degrees).
  s = s.replace(/\\(?:text|mathrm)\{\s*degrees?\s*\}/gi, '°').replace(/\bdegrees?\b/gi, '°')
  const units = []
  s = s.replace(/\\(?:text|mathrm|textbf)\{([^}]*)\}(\s*\^\{?-?\d+\}?)?/g, (m, u, p) => { units.push(u + (p || '')); return ' ' })
  const unit = units.join('').replace(/\s+/g, '')
  if (/%|\\%|\\infty|\\pm|\\mp|\\le(?![a-z])|\\ge(?![a-z])|\\neq|<|>/.test(s)) return { numeric: false }
  s = s.replace(/\\(?:left|right|quad|qquad|displaystyle|boxed)|\\[,;:!]|~/g, ' ').replace(/\\boxed/g, ' ')
  // Degree marks become °; transformFunctions consumes them only as a trig
  // argument, and any ° left over (an angle result, say) rejects the segment.
  s = s.replace(/\^\s*\{\s*\\(?:circ|degree)\s*\}/g, '°').replace(/\^\s*\\(?:circ|degree)\b/g, '°').replace(/\\(?:circ|degree)\b/g, '°')
  s = s.replace(/\\(sin|cos|tan|sec|csc|cot|ln|log|exp)(?![a-z])/g, '$1')
  s = transformFunctions(s)
  for (let k = 0; k < 8 && /\\frac\{/.test(s); k++) s = s.replace(/\\[dt]?frac\{([^{}]*)\}\{([^{}]*)\}/g, '(($1)/($2))')
  s = s.replace(/\\sqrt\{([^{}]*)\}/g, 'sqrt($1)')
    .replace(/\\times|\\cdot|\u00D7|\u00B7/g, '*').replace(/\\div|\u00F7/g, '/')
    .replace(/\\pi|\u03C0/g, 'pi').replace(/[\u2212\u2013]/g, '-')
    .replace(/\^\{([^{}]*)\}/g, '^($1)').replace(/[{}]/g, (c) => (c === '{' ? '(' : ')'))
    .replace(/(\d),(\d{3})(?!\d)/g, '$1$2')
  s = s.replace(/\\\s/g, ' ').trim()
  if (!s) return { numeric: false }
  const letters = s.replace(/sinD|cosD|tanD|secD|cscD|cotD|log10|logb|ln|exp|sqrt|pi/g, '')
  if (/[A-Za-z\\_&°]/.test(letters)) return { numeric: false }
  let value
  try { value = evalNumeric(s) } catch (e) { return { numeric: false } }
  const plain = /^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(s.replace(/\s+/g, ''))
  const dp = plain ? (s.split('.')[1] || '').replace(/\D/g, '').length : null
  const text = s.replace(/\s+/g, ' ')
  return { numeric: true, value, unit, plain, dp, hasDec: /\d\.\d/.test(s), text, show: showSegment(text) }
}

export function auditArithmetic(reply) {
  const out = []
  try {
    const noCode = String(reply || '').replace(/```[\s\S]*?```/g, ' ')
    const raw = [...noCode.matchAll(/\$\$([\s\S]*?)\$\$|\\\[([\s\S]*?)\\\]/g)].map((m) => (m[1] != null ? m[1] : m[2])).slice(0, 80)
    // A line that starts with "=" continues the line before it (the step layout puts each "= ..." on its own line).
    const blocks = []
    for (const b of raw) {
      const t = b.replace(/\\begin\{[a-z*]+\}|\\end\{[a-z*]+\}/gi, ' ').replace(/&/g, ' ').trim()
      if (/^=/.test(t) && blocks.length) blocks[blocks.length - 1] += ' ' + t
      else blocks.push(t)
    }
    for (const block of blocks) {
      const parts = block.replace(/\\\\/g, ' ')
      const rawSegs = topLevelSplit(parts).map((p) => ({ ...p, c: cleanSegment(p.text) }))
      // Two equations written side by side in one block, e.g.
      // "sin 25° = 0.4226 cos 25° = 0.9063" (Martins, 2027-01-02), split on
      // "=" into [sin 25°, "0.4226 cos 25°", 0.9063], and the middle segment
      // reads as a product, so a correct line was flagged. When a segment is
      // "plain number + function" and BOTH readings check out (previous =
      // number, function = next), it is two equations, not a product: split
      // it and do not compare across the boundary. A genuine product like
      // "y = 2 sin 30° = 1" fails that check and is audited as before.
      const closeEnough = (a, b) => {
        let tol = Math.max(Math.abs(a.value), Math.abs(b.value)) * 0.003 + 1e-9
        for (const s of [a, b]) if (s.plain) tol = Math.max(tol, 0.5 * 10 ** -s.dp * 1.0001)
        return Math.abs(a.value - b.value) <= tol
      }
      const segs = []
      for (let i = 0; i < rawSegs.length; i++) {
        const seg = rawSegs[i]
        const m = /^\s*([+-]?(?:\d+\.?\d*|\.\d+))(?:\s*(?:,|;|\\quad|\\qquad|\\;|\\,)\s*|\s+)(\\?(?:sin|cos|tan|sec|csc|cot|ln|log|exp)(?![a-z])[\s\S]*)$/.exec(seg.text)
        const prev = segs[segs.length - 1]
        const next = rawSegs[i + 1]
        if (m && prev && next && prev.c.numeric && next.c.numeric) {
          const numC = cleanSegment(m[1])
          const fnC = cleanSegment(m[2])
          if (numC.numeric && fnC.numeric && closeEnough(prev.c, numC) && closeEnough(fnC, next.c)) {
            segs.push({ text: m[1], op: seg.op, c: numC })
            segs.push({ text: m[2], op: 'boundary', c: fnC })
            continue
          }
        }
        segs.push(seg)
      }
      for (let i = 1; i < segs.length; i++) {
        if (segs[i].op === 'boundary') continue
        const a = segs[i - 1].c
        const b = segs[i].c
        if (!a.numeric || !b.numeric) continue
        if (a.unit && b.unit && a.unit !== b.unit) continue // e.g. 5 km = 5000 m
        const approx = segs[i].op === '~'
        let tol = Math.max(Math.abs(a.value), Math.abs(b.value)) * 1e-6 + 1e-9
        for (const s of [a, b]) if (s.plain) tol = Math.max(tol, 0.5 * 10 ** -s.dp * 1.0001)
        // Rounded decimals in working (80.86 - 3.32 - 18.77 = 58.77, or 6.67 x 10^-4) are not mistakes: allow 0.3%.
        if (a.hasDec || b.hasDec) tol = Math.max(tol, Math.max(Math.abs(a.value), Math.abs(b.value)) * 0.003)
        // A sum of large terms that nearly cancels (-60 - 329.76 + 389.8 = 0.04) carries the
        // rounding of the large terms, so judge it against them, not against the small result.
        if ((a.hasDec || b.hasDec) && !(a.plain && b.plain)) {
          const terms = (`${a.text} ${b.text}`.match(/\d+(?:\.\d+)?/g) || []).map(Number)
          if (Math.abs(a.value) < 1 && Math.abs(b.value) < 1) tol = Math.max(tol, Math.max(...terms) * 0.0005)
        }
        if (approx) tol = Math.max(tol, Math.max(Math.abs(a.value), Math.abs(b.value)) * 0.011)
        if (Math.abs(a.value - b.value) > tol) {
          out.push({ line: `${a.show} = ${b.show}`, stated: b.show, computed: sig(a.value, 6), statedValue: sig(b.value, 6) })
        }
      }
    }
  } catch (e) { return [] }
  return out
}

// One short, friendly line for the student, or '' when everything adds up.
export function arithmeticNote(slips) {
  if (!slips || !slips.length) return ''
  const s = slips[0]
  const plain = !/[()]{2}/.test(s.line) && s.line.length <= 40
  const fix = sig(Number(s.computed), 4)
  const detail = plain
    ? `${s.line.replace(/\s*\*\s*/g, ' \u00D7 ')} works out to ${fix}`
    : `it says ${s.stated}, but its own numbers give ${fix}`
  return `\n\n_Check one line${slips.length > 1 ? ` (${slips.length} steps to check)` : ''}: ${detail}. Use ${fix}, or tap Regenerate for a fresh working._`
}
