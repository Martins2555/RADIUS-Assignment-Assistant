// One-dimensional transient heat conduction, solved by code (no AI arithmetic, no
// extra AI call). It handles a uniform starting temperature with both ends held at
// the same temperature. Anything else is left to the AI reply.
//   u(x,t) = Ts + sum over odd n of 4(Ti - Ts)/(n pi) sin(n pi x / L) exp(-alpha (n pi / L)^2 t)
// The table, the graph and the final answer all come from the one result object.

const PI = Math.PI
const NUM = '-?\\d+(?:\\.\\d+)?'
const SUP = { '⁰': 0, '¹': 1, '²': 2, '³': 3, '⁴': 4, '⁵': 5, '⁶': 6, '⁷': 7, '⁸': 8, '⁹': 9 }

function normalise(q) {
  return String(q || '')
    .replace(/10\s*⁻([⁰¹²³⁴⁵⁶⁷⁸⁹]+)/g, (m, d) => `10^-${[...d].map((c) => SUP[c]).join('')}`)
    .replace(/\\circ|\^\s*\\?circ|º/g, '°')
    .replace(/\\alpha/g, 'α').replace(/\\times|×|·|\\cdot/g, '*')
    .replace(/\\,|\\text|\\mathrm|[${}\\]/g, ' ')
    .replace(/−/g, '-').replace(/²/g, '^2').replace(/\^\s*\{?\s*\^/g, '^')
    .replace(/(\d(?:\.\d+)?)\s*(?:\*|x)\s*10\s*\^\s*(-?\s*\d+)/g, (m, a, b) => `${a}e${b.replace(/\s/g, '')}`)
    .replace(/\s+/g, ' ')
}

// Exactly one distinct value, otherwise null.
function one(text, patterns) {
  const found = new Set()
  for (const p of patterns) for (const m of text.matchAll(p)) found.add(Number(m[1]) * (m[2] !== undefined ? unitFactor(m[2]) : 1))
  return found.size === 1 ? [...found][0] : null
}
const unitFactor = (u) => ({ m: 1, cm: 0.01, mm: 0.001, s: 1, sec: 1, second: 1, seconds: 1, min: 60, mins: 60, minute: 60, minutes: 60, h: 3600, hr: 3600, hour: 3600, hours: 3600 })[String(u).toLowerCase()] ?? NaN

export function parseHeat(question) {
  const q = normalise(question)
  if (!/temperature|heat|°\s*C/i.test(q) || !/\b(rod|bar|wall|slab|plate|wire)\b/i.test(q)) return null
  // Other boundary conditions or extra quantities are not solved here.
  if (/insulated (?:at )?(?:one|both|each|the)?\s*(?:end|face)|(?:end|face)s? (?:is|are) insulated|convecti|heat generation|heat source|flux|how long|time (?:required|taken|needed)|rate of heat|energy|two-dimensional|2-?d\b|cylind|spher|u\s*\(\s*x\s*,\s*0\s*\)\s*=\s*[^0-9\s-]/i.test(q)) return null
  if (!/both (?:of its )?(?:ends|faces|surfaces|sides)|ends|faces|u\s*\(\s*0\s*,\s*t\s*\)/i.test(q)) return null

  const L = one(q, [new RegExp(`(?:length|thickness|long|L\\s*=)\\D{0,20}?(${NUM})\\s*(mm|cm|m)\\b`, 'gi'), new RegExp(`(${NUM})\\s*-?\\s*(mm|cm|m)\\s*(?:long|thick|rod|bar|wall|slab|plate|wire)`, 'gi')])
  let alpha = null
  const a = [...q.matchAll(/(?:α|alpha|diffusivity)[^0-9]{0,25}?(\d+(?:\.\d+)?(?:e-?\d+)?)\s*(m|cm|mm)\s*\^?\s*2\s*\/\s*s/gi)]
  if (a.length && new Set(a.map((m) => m[1] + m[2])).size === 1) alpha = Number(a[0][1]) * unitFactor(a[0][2]) ** 2

  const temp = `(${NUM})\\s*°\\s*C`
  const Ti = one(q, [new RegExp(`(?:initial(?:ly)?|u\\s*\\(\\s*x\\s*,\\s*0\\s*\\)\\s*=)(?:(?!end|face)[^.;]){0,50}?${temp}`, 'gi')])
  const Ts = one(q, [new RegExp(`u\\s*\\(\\s*0\\s*,\\s*t\\s*\\)\\s*=\\s*(?:u\\s*\\(\\s*L\\s*,\\s*t\\s*\\)\\s*=\\s*)?(${NUM})`, 'gi'), new RegExp(`(?:ends?|faces?|surfaces?|sides)\\b(?:(?!initial)[^.;]){0,60}?${temp}`, 'gi')])
  const t = one(q, [new RegExp(`(?:\\bt\\s*=|\\bafter|\\bat time)\\s*(${NUM})\\s*(seconds?|sec|s|minutes?|mins?|hours?|hr|h)\\b`, 'gi')])
  if (![L, alpha, Ti, Ts, t].every(Number.isFinite) || !(L > 0 && alpha > 0 && t > 0) || Ti === Ts) return null
  if (alpha * t / L ** 2 < 1e-4) return null // too early for the series and checks used here
  const words = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8 }
  const n = q.match(/(?:first\s+)(\d+|one|two|three|four|five|six|seven|eight)\s+(?:non-?zero\s+)?(?:\w+\s+)?terms/i)
  const terms = n ? Math.min(10, Math.max(1, words[n[1].toLowerCase()] || Number(n[1]))) : 4
  return { L, alpha, Ti, Ts, t, terms }
}

// Every odd-n term until the exponential has made it negligible.
function allTerms(p) {
  const dT = p.Ti - p.Ts
  const list = []
  for (let m = 0; m < 5000; m++) {
    const n = 2 * m + 1
    const exponent = -p.alpha * (n * PI / p.L) ** 2 * p.t
    const decay = Math.exp(exponent)
    const coef = 4 * dT / (n * PI)
    const sign = m % 2 ? -1 : 1
    list.push({ n, coef, sign, exponent, decay, mid: sign * coef * decay, avg: 8 * dT / (n * n * PI * PI) * decay })
    if (m >= p.terms && Math.abs(coef * decay) < 1e-12) break
  }
  return list
}

export const temperatureAt = (p, terms, x) => p.Ts + terms.reduce((s, k) => s + k.coef * Math.sin(k.n * PI * x / p.L) * k.decay, 0)

// Independent check that uses no series: Crank-Nicolson finite differences, started
// with small implicit steps to damp the jump between the initial and end temperatures.
export function finiteDifference(p, cells = 200, steps = 800) {
  const dx = p.L / cells
  let u = new Array(cells + 1).fill(p.Ti)
  u[0] = u[cells] = p.Ts
  const march = (dt, theta) => {
    const r = p.alpha * dt / (dx * dx)
    const c = new Array(cells).fill(0)
    const d = new Array(cells).fill(0)
    for (let i = 1; i < cells; i++) {
      let rhs = u[i] + (1 - theta) * r * (u[i - 1] - 2 * u[i] + u[i + 1])
      if (i === 1) rhs += theta * r * p.Ts
      if (i === cells - 1) rhs += theta * r * p.Ts
      const low = i === 1 ? 0 : -theta * r
      const den = 1 + 2 * theta * r - low * c[i - 1]
      c[i] = -theta * r / den
      d[i] = (rhs - low * d[i - 1]) / den
    }
    const next = u.slice()
    next[cells - 1] = d[cells - 1]
    for (let i = cells - 2; i >= 1; i--) next[i] = d[i] - c[i] * next[i + 1]
    u = next
  }
  const dt = p.t / steps
  for (let i = 0; i < 4; i++) march(dt / 4, 1)
  for (let i = 1; i < steps; i++) march(dt, 0.5)
  let sum = 0
  for (let i = 0; i < cells; i += 2) sum += u[i] + 4 * u[i + 1] + u[i + 2]
  return { mid: u[cells / 2], avg: sum * dx / 3 / p.L }
}

export function solveHeat(p) {
  const terms = allTerms(p)
  const partial = (key, count) => p.Ts + terms.slice(0, count).reduce((s, k) => s + k[key], 0)
  const mid = partial('mid', terms.length)
  const avg = partial('avg', terms.length)
  const profile = Array.from({ length: 101 }, (_, i) => [p.L * i / 100, temperatureAt(p, terms, p.L * i / 100)])
  // Average again by integrating the temperature curve itself (Simpson's rule).
  const cells = 400
  let area = 0
  for (let i = 0; i < cells; i += 2) area += [0, 1, 2].reduce((s, j) => s + (j === 1 ? 4 : 1) * temperatureAt(p, terms, p.L * (i + j) / cells), 0)
  return { p, terms, partial, mid, avg, profile, averageByIntegration: area / (3 * cells), numeric: finiteDifference(p) }
}

// Anything that disagrees is named; an empty list means the report is consistent.
export function inconsistencies(r, report = { mid: r.mid, avg: r.avg, table: r.partial('mid', r.terms.length), plotted: r.profile[50][1] }) {
  const near = (a, b, tol) => Math.abs(a - b) <= tol
  const tol = 1e-3 * Math.max(1, Math.abs(r.p.Ti - r.p.Ts) / 100)
  const out = []
  if (!near(report.table, report.mid, 1e-8)) out.push('the numerical table and the final midpoint answer')
  if (!near(report.plotted, report.mid, 1e-8)) out.push('the graph and the final midpoint answer')
  if (!near(r.numeric.mid, report.mid, tol * 5)) out.push('the series and the finite-difference midpoint')
  if (!near(r.numeric.avg, report.avg, tol * 5)) out.push('the series and the finite-difference average')
  if (!near(r.averageByIntegration, report.avg, tol)) out.push('the term-by-term and integrated averages')
  return out
}

const f = (v, d = 5) => (Math.abs(v) < 5 * 10 ** -(d + 1) ? (0).toFixed(d) : v.toFixed(d))
const g = (v) => Number(v.toPrecision(6)).toString()
const tiny = (v) => (v !== 0 && Math.abs(v) < 1e-4 ? v.toExponential(3).replace(/e(-?\d+)/, ' \\times 10^{$1}') : f(v, 6))
const cell = (v) => (v !== 0 && Math.abs(v) < 1e-4 ? v.toExponential(3) : f(v, 6))

export function writeHeat(r) {
  const { p, terms } = r
  const dT = p.Ti - p.Ts
  const lead = p.Ts ? `${g(p.Ts)} + ` : ''
  const shown = terms.slice(0, p.terms)
  const bad = inconsistencies(r)
  const table = (key) => [`| n | Coefficient and sign | Exponent | Exponential factor | Term (°C) | Partial sum (°C) |`, '|---|---|---|---|---|---|',
    ...shown.map((k, i) => `| ${k.n} | ${key === 'mid' ? f(k.sign * k.coef) : f(8 * dT / (k.n * k.n * PI * PI))} | ${f(k.exponent, 6)} | ${cell(k.decay)} | ${cell(k[key])} | ${f(r.partial(key, i + 1))} |`)].join('\n')
  const counts = [...new Set([1, 2, 3, 4, 5, 10, terms.length])].filter((c) => c <= terms.length)
  const convergence = ['| Terms used | Midpoint (°C) | Average (°C) |', '|---|---|---|', ...counts.map((c) => `| ${c} | ${f(r.partial('mid', c))} | ${f(r.partial('avg', c))} |`)].join('\n')
  const graph = {
    type: 'graph', title: `Temperature along the body at t = ${g(p.t)} s`, xlabel: 'x (m)', ylabel: 'u (°C)',
    series: [{ name: 'u(x, t)', points: r.profile.map(([x, u]) => [Number(x.toFixed(6)), Number(u.toFixed(5))]) }],
    points: [{ x: p.L / 2, y: Number(r.profile[50][1].toFixed(5)), label: `Midpoint ${f(r.profile[50][1])} °C` }],
  }
  const parts = [
    `## Step 1: Problem and conditions\n\nLength L = ${g(p.L)} m, diffusivity α = ${g(p.alpha)} m²/s, time t = ${g(p.t)} s.\n\n$$\\frac{\\partial u}{\\partial t} = \\alpha \\frac{\\partial^2 u}{\\partial x^2}, \\quad u(0,t) = u(L,t) = ${g(p.Ts)}, \\quad u(x,0) = ${g(p.Ti)}$$`,
    `## Step 2: Separate the variables\n\nLet $v = u - ${g(p.Ts)}$, so both ends of v are zero, and put $v = X(x)T(t)$.\n\n$$\\frac{T'}{\\alpha T} = \\frac{X''}{X} = -\\lambda^2$$\n\n$$X(0) = X(L) = 0 \\;\\Rightarrow\\; \\lambda_n = \\frac{n\\pi}{L}, \\quad X_n = \\sin\\frac{n\\pi x}{L}, \\quad T_n = e^{-\\alpha \\lambda_n^2 t}$$`,
    `## Step 3: Fourier coefficients\n\n$$b_n = \\frac{2}{L}\\int_0^L ${g(dT)} \\sin\\frac{n\\pi x}{L}\\,dx = \\frac{2(${g(dT)})}{n\\pi}\\left(1 - \\cos n\\pi\\right)$$\n\nEven terms vanish, and for odd n:\n\n$$b_n = \\frac{4(${g(dT)})}{n\\pi}$$\n\n$$u(x,t) = ${lead}\\sum_{n=1,3,5,\\ldots} \\frac{4(${g(dT)})}{n\\pi}\\sin\\frac{n\\pi x}{L}\\, e^{-\\alpha (n\\pi/L)^2 t}$$`,
    `## Step 4: Midpoint temperature, term by term\n\nAt $x = L/2$ the sine is $+1, -1, +1, \\ldots$ for $n = 1, 3, 5, \\ldots$ The exponent is $-\\alpha (n\\pi/L)^2 t$, which has no units:\n\n$$\\frac{\\alpha t}{L^2} = \\frac{(${tiny(p.alpha)})(${g(p.t)})}{(${g(p.L)})^2} = ${tiny(p.alpha * p.t / p.L ** 2)}$$\n\n${table('mid')}`,
    `## Step 5: Average temperature\n\nIntegrate the series term by term over the length:\n\n$$\\bar{u} = \\frac{1}{L}\\int_0^L u\\,dx = ${lead}\\sum_{n=1,3,5,\\ldots} \\frac{8(${g(dT)})}{n^2\\pi^2}\\, e^{-\\alpha (n\\pi/L)^2 t}$$\n\n${table('avg')}`,
    `## Step 6: Convergence and independent checks\n\n${convergence}\n\n| Check | Midpoint (°C) | Average (°C) |\n|---|---|---|\n| Fourier series | ${f(r.mid)} | ${f(r.avg)} |\n| Finite differences (no series) | ${f(r.numeric.mid, 4)} | ${f(r.numeric.avg, 4)} |\n| Integrating the curve (Simpson) | not used | ${f(r.averageByIntegration)} |`,
  ]
  if (bad.length) {
    parts.push(`**Do not rely on this result: ${bad.join('; ')} disagree.**`)
  } else {
    parts.push(`## Step 7: Temperature profile\n\n\`\`\`graph\n${JSON.stringify(graph)}\n\`\`\``)
    parts.push(`## Step 8: Final answer\n\nAs time goes on every exponential dies away, so the steady-state temperature is ${g(p.Ts)} °C.\n\n$$\\boxed{u(L/2,\\,${g(p.t)}) = ${f(r.mid)}\\ ^\\circ\\text{C}}$$\n\n$$\\boxed{\\bar{u}(${g(p.t)}) = ${f(r.avg)}\\ ^\\circ\\text{C}}$$`)
  }
  return parts.join('\n\n')
}

export function checkHeat(question) {
  const p = parseHeat(question)
  if (!p) return null
  const r = solveHeat(p)
  return { text: writeHeat(r), flagged: inconsistencies(r).length > 0 }
}
