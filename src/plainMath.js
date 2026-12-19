// Plain-text formulas -> real maths.
//
// The AI sometimes writes a formula as ordinary text ("ΔU = Q – W", "η = 1 - T_C/T_H",
// "p₁v₁^k = p₂v₂^k", "\Delta U = Q - W"). Shown as it is, that reads like code: no stacked
// fractions, no proper symbols. This file finds those formulas and rewrites them as LaTeX
// between $ ... $, which the maths renderer (KaTeX) already draws everywhere in the app.
//
// It is deliberately careful:
//   - it never touches code, text already inside $ ... $, links, web addresses or HTML;
//   - it only wraps a run of symbols that is clearly a formula (an = or < > sign, a subscript
//     or power, a Greek letter or a LaTeX command), never ordinary words;
//   - a formula is only wrapped if KaTeX can actually draw it, otherwise the text is left alone.

import katex from 'katex'

// ---- character tables ---------------------------------------------------------------

const GREEK = {
  'Γ': '\\Gamma ', 'Δ': '\\Delta ', 'Θ': '\\Theta ', 'Λ': '\\Lambda ', 'Ξ': '\\Xi ', 'Π': '\\Pi ',
  'Σ': '\\sum ', 'Φ': '\\Phi ', 'Ψ': '\\Psi ', 'Ω': '\\Omega ',
  'Α': 'A', 'Β': 'B', 'Ε': 'E', 'Ζ': 'Z', 'Η': 'H', 'Ι': 'I', 'Κ': 'K', 'Μ': 'M', 'Ν': 'N', 'Ο': 'O', 'Ρ': 'P', 'Τ': 'T', 'Χ': 'X', 'Υ': 'Y',
  'α': '\\alpha ', 'β': '\\beta ', 'γ': '\\gamma ', 'δ': '\\delta ', 'ε': '\\varepsilon ', 'ζ': '\\zeta ', 'η': '\\eta ',
  'θ': '\\theta ', 'ι': '\\iota ', 'κ': '\\kappa ', 'λ': '\\lambda ', 'μ': '\\mu ', 'µ': '\\mu ', 'ν': '\\nu ', 'ξ': '\\xi ',
  'ο': 'o', 'π': '\\pi ', 'ρ': '\\rho ', 'σ': '\\sigma ', 'ς': '\\sigma ', 'τ': '\\tau ', 'υ': '\\upsilon ', 'φ': '\\varphi ',
  'χ': '\\chi ', 'ψ': '\\psi ', 'ω': '\\omega ',
}
const GREEK_RE = /[\u0391-\u03A9\u03B1-\u03C9\u00B5]/

const SPECIAL = {
  '∫': '\\int ', '∮': '\\oint ', '∑': '\\sum ', '∏': '\\prod ', '∂': '\\partial ', '∇': '\\nabla ', '∞': '\\infty ',
  '√': '\u221A', // handled separately (needs its argument)
  '≈': ' \\approx ', '≠': ' \\neq ', '≤': ' \\le ', '≥': ' \\ge ', '∝': ' \\propto ', '≪': ' \\ll ', '≫': ' \\gg ',
  '±': ' \\pm ', '∓': ' \\mp ', '×': ' \\times ', '·': ' \\cdot ', '÷': ' \\div ',
  '→': ' \\to ', '←': ' \\leftarrow ', '⇒': ' \\Rightarrow ', '⇔': ' \\Leftrightarrow ',
}
const STRONG_SPECIAL = '∫∮∑∏∂∇∞√'
const REL_CHARS = '=<>≤≥≈≠∝≪≫'
const OP_CHARS = '+-–−—×·÷/±∓→⇒⇔←'

// subscript / superscript characters -> plain characters
const SUB_MAP = { '₀': '0', '₁': '1', '₂': '2', '₃': '3', '₄': '4', '₅': '5', '₆': '6', '₇': '7', '₈': '8', '₉': '9', '₊': '+', '₋': '-', 'ₙ': 'n', 'ᵢ': 'i', 'ₓ': 'x' }
const SUP_MAP = { '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4', '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9', '⁺': '+', '⁻': '-', 'ⁿ': 'n', 'ⁱ': 'i' }
const SUB_CHARS = Object.keys(SUB_MAP).join('')
const SUP_CHARS = Object.keys(SUP_MAP).join('')
const SCRIPT_CHAR_RE = new RegExp('[' + SUB_CHARS + SUP_CHARS + ']')

// Two-letter English words that must never be read as variables.
const SHORT_WORDS = new Set(['am', 'an', 'as', 'at', 'be', 'by', 'do', 'eg', 'ex', 'go', 'he', 'hi', 'ie', 'if', 'in', 'is', 'it', 'me', 'my', 'no', 'of', 'oh', 'ok', 'on', 'or', 'so', 'to', 'up', 'us', 'vs', 'we'])
const FUNCS = new Set(['ln', 'log', 'exp', 'sin', 'cos', 'tan', 'sinh', 'cosh', 'tanh', 'max', 'min', 'lim', 'sqrt'])

// ---- small helpers --------------------------------------------------------------------

const CLOSERS = { '(': ')', '[': ']', '{': '}' }
const OPENERS = { ')': '(', ']': '[', '}': '{' }

function matchClose(s, i) {
  const open = s[i]
  const close = CLOSERS[open]
  let d = 0
  for (let j = i; j < s.length; j++) {
    if (s[j] === open) d++
    else if (s[j] === close) { d--; if (d === 0) return j }
  }
  return -1
}

function matchOpen(s, i) {
  const close = s[i]
  const open = OPENERS[close]
  let d = 0
  for (let j = i; j >= 0; j--) {
    if (s[j] === close) d++
    else if (s[j] === open) { d--; if (d === 0) return j }
  }
  return -1
}

// Reads subscripts / superscripts that follow a symbol. Returns the index after them.
function readScripts(s, i) {
  let j = i
  for (;;) {
    const ch = s[j]
    if (ch === '\u0307' || (ch && SCRIPT_CHAR_RE.test(ch))) { j++; continue }
    if (ch === '_' || ch === '^') {
      const nx = s[j + 1]
      if (nx === '{' || (ch === '^' && nx === '(')) {
        const k = matchClose(s, j + 1)
        if (k < 0) return j
        j = k + 1
        continue
      }
      const m = ch === '_'
        ? /^[A-Za-z0-9]+/.exec(s.slice(j + 1))
        : /^[-+\u2212]?[A-Za-z0-9]+(?:\.\d+)?/.exec(s.slice(j + 1))
      if (!m) return j
      j += 1 + m[0].length
      continue
    }
    return j
  }
}

// ---- turning one formula into LaTeX ---------------------------------------------------

const STOP_L = /[\s=+\-\u2013\u2212\u2014\u00D7\u00B7\u00F7*/<>\u2264\u2265\u2248\u2260\u00B1\u2213\u221D\u2192\u21D2\u21D4\u2190,;:|([{]/
const STOP_R = /[\s=+\-\u2013\u2212\u2014\u00D7\u00B7\u00F7*/<>\u2264\u2265\u2248\u2260\u00B1\u2213\u221D\u2192\u21D2\u21D4\u2190,;:|)\]}]/

function leftOperand(s, slash) {
  let j = slash - 1
  while (j >= 0 && s[j] === ' ') j--
  if (j < 0) return null
  const end = j + 1
  let start = end
  let onlyGroup = false
  while (j >= 0) {
    const ch = s[j]
    if (ch === ')' || ch === ']' || ch === '}') {
      const k = matchOpen(s, j)
      if (k < 0) break
      if (start === end && ch === ')') onlyGroup = true
      else onlyGroup = false
      start = k
      j = k - 1
      continue
    }
    if (STOP_L.test(ch)) break
    onlyGroup = false
    start = j
    j--
  }
  if (start === end) return null
  return { start, end, group: onlyGroup }
}

function rightOperand(s, slash) {
  let j = slash + 1
  while (s[j] === ' ') j++
  if (j >= s.length) return null
  const start = j
  let end = j
  let group = false
  if (s[j] === '(') {
    const k = matchClose(s, j)
    if (k < 0) return null
    end = k + 1
    group = true
  }
  while (end < s.length) {
    const ch = s[end]
    if (ch === '^' || ch === '_') {
      // a power or subscript belongs to the operand: (a+b)^2, x_1
      group = false
      end++
      if (s[end] === '{' || s[end] === '(') {
        const k = matchClose(s, end)
        if (k < 0) break
        end = k + 1
      }
      continue
    }
    if (ch === '(' || ch === '[' || ch === '{') {
      const k = matchClose(s, end)
      if (k < 0) break
      end = k + 1
      group = false
      continue
    }
    if (STOP_R.test(ch)) break
    group = false
    end++
  }
  if (end === start) return null
  return { start, end, group }
}

// "a/b" -> \frac{a}{b}. A bracketed side loses its outer brackets: (k-1)/k -> \frac{k-1}{k}.
function fracify(input) {
  let s = input
  for (let guard = 0; guard < 40; guard++) {
    const i = s.indexOf('/')
    if (i < 0) break
    const L = leftOperand(s, i)
    const R = rightOperand(s, i)
    if (!L || !R) { s = s.slice(0, i) + '\u0001' + s.slice(i + 1); continue }
    const num = L.group ? s.slice(L.start + 1, L.end - 1) : s.slice(L.start, L.end)
    const den = R.group ? s.slice(R.start + 1, R.end - 1) : s.slice(R.start, R.end)
    if (!num.trim() || !den.trim()) { s = s.slice(0, i) + '\u0001' + s.slice(i + 1); continue }
    s = s.slice(0, L.start) + '\\frac{' + num.trim() + '}{' + den.trim() + '}' + s.slice(R.end)
  }
  return s.replace(/\u0001/g, '/')
}

// Brackets that hold a fraction, integral or sum grow with their contents.
function sizeBrackets(s) {
  const arr = s.split('')
  const stack = []
  const pairs = []
  for (let i = 0; i < arr.length; i++) {
    const ch = arr[i]
    if (ch === '(' || ch === '[') stack.push(i)
    else if (ch === ')' || ch === ']') {
      const a = stack.pop()
      if (a !== undefined && OPENERS[ch] === arr[a]) pairs.push([a, i])
    }
  }
  for (const [a, b] of pairs) {
    const inner = s.slice(a + 1, b)
    if (/\\(?:frac|int|oint|sum|prod)/.test(inner)) {
      arr[a] = '\\left' + arr[a]
      arr[b] = '\\right' + arr[b]
    }
  }
  return arr.join('')
}

export function toLatex(src) {
  const atoms = []
  // LaTeX commands the AI already wrote are kept exactly as they are.
  let s = String(src).replace(/\\[A-Za-z]+(?:\{(?:[^{}]|\{[^{}]*\})*\})*/g, (m) => { atoms.push(m); return '\uE000' + (atoms.length - 1) + '\uE001' })
  if (/[\u0307\u1E00-\u1EFF]/.test(s)) s = s.normalize('NFD')
  s = s.replace(/([A-Za-z])\u0307/g, '\\dot{$1}')
  s = s.replace(/[\u2212\u2013\u2014]/g, '-')
  s = s.replace(/<=/g, ' \\le ').replace(/>=/g, ' \\ge ').replace(/!=/g, ' \\ne ').replace(/=>/g, ' \\Rightarrow ').replace(/->/g, ' \\to ')
  s = fracify(s)
  s = s.replace(/(?:√|\bsqrt)\s*\(([^()]*)\)/g, '\\sqrt{$1}').replace(/√\s*([A-Za-z0-9_.^{}\uE000\uE001]+)/g, '\\sqrt{$1}')
  s = s.replace(/[\u0391-\u03A9\u03B1-\u03C9\u00B5]/g, (c) => GREEK[c] || c)
  s = s.replace(/[∫∮∑∏∂∇∞≈≠≤≥∝≪≫±∓×·÷→←⇒⇔]/g, (c) => SPECIAL[c] || c)
  // subscript / superscript characters
  s = s.replace(new RegExp('[' + SUB_CHARS + ']+', 'g'), (m) => '_{' + [...m].map((c) => SUB_MAP[c]).join('') + '}')
  s = s.replace(new RegExp('[' + SUP_CHARS + ']+', 'g'), (m) => '^{' + [...m].map((c) => SUP_MAP[c]).join('') + '}')
  // word subscripts are upright: S_gen -> S_{\mathrm{gen}}
  s = s.replace(/_\{([A-Za-z]{2,})\}/g, '_{\\mathrm{$1}}')
  s = s.replace(/_([A-Za-z]{2,})(?![A-Za-z])/g, '_{\\mathrm{$1}}')
  s = s.replace(/_([A-Za-z0-9])([A-Za-z0-9]+)/g, '_{$1$2}')
  s = s.replace(/\^([-+]\d+(?:\.\d+)?)/g, '^{$1}').replace(/\^\(([^()]*)\)/g, '^{($1)}')
  s = s.replace(/\b(ln|log|exp|sinh|cosh|tanh|sin|cos|tan|max|min|lim)(?=\s*\()/g, '\\$1')
  s = sizeBrackets(s)
  s = s.replace(/\uE000(\d+)\uE001/g, (m, i) => atoms[Number(i)])
  return s.replace(/\s+/g, ' ').replace(/(\\[A-Za-z]+) ([_^])/g, '$1$2').trim()
}

const validCache = new Map()
function drawable(latex) {
  if (validCache.has(latex)) return validCache.get(latex)
  let ok = false
  try {
    katex.renderToString(latex, { throwOnError: true, strict: 'ignore' })
    ok = true
  } catch (e) { ok = false }
  if (validCache.size > 800) validCache.clear()
  validCache.set(latex, ok)
  return ok
}

function wrapInline(latex) {
  const big = /\\(?:frac|int|oint|sum|prod)/.test(latex)
  return '$' + (big ? '\\displaystyle ' : '') + latex + '$'
}

// ---- finding formulas inside ordinary text --------------------------------------------

// Splits a piece of text into tokens: {t: type, s: text, i: start, strong?: true}
function tokenize(s) {
  const toks = []
  let i = 0
  // kind: 'hard' = clearly maths (subscript, Greek letter, LaTeX command); 'soft' = only a power (m^2, x²)
  const push = (t, j, kind) => { toks.push({ t, s: s.slice(i, j), i, hard: kind === 'hard', soft: kind === 'soft', strong: !!kind }); i = j }
  const kindOf = (from, to) => {
    const sc = s.slice(from, to)
    if (!sc) return ''
    return /[_\u0307\u2080-\u209C\u1D62]/.test(sc) ? 'hard' : 'soft'
  }
  while (i < s.length) {
    const ch = s[i]
    if (/\s/.test(ch)) { let j = i + 1; while (j < s.length && /\s/.test(s[j])) j++; push('SP', j); continue }
    if (ch === '\\' && /[A-Za-z]/.test(s[i + 1] || '')) {
      let j = i + 1
      while (j < s.length && /[A-Za-z]/.test(s[j])) j++
      while (s[j] === '{') { const k = matchClose(s, j); if (k < 0) break; j = k + 1 }
      push('LATEX', readScripts(s, j), 'hard')
      continue
    }
    if (/\d/.test(ch)) {
      let j = i + 1
      while (j < s.length && /\d/.test(s[j])) j++
      if (s[j] === '.' && /\d/.test(s[j + 1] || '')) { j++; while (j < s.length && /\d/.test(s[j])) j++ }
      const e = readScripts(s, j)
      push('NUM', e, kindOf(j, e))
      continue
    }
    if (/[A-Za-z]/.test(ch)) {
      let j = i + 1
      while (j < s.length && /[A-Za-z]/.test(s[j])) j++
      const name = s.slice(i, j)
      const e = readScripts(s, j)
      if (FUNCS.has(name.toLowerCase()) && s[j] === '(') { push('FUNC', j, ''); continue }
      if (name.length === 1 || (name.length === 2 && !SHORT_WORDS.has(name.toLowerCase()))) { push('VAR', e, kindOf(j, e)); continue }
      push('WORD', j)
      continue
    }
    // a letter with a dot above (rate symbols such as ṁ, Ẇ)
    if (ch > '\u007f' && ch.normalize('NFD').charAt(1) === '\u0307') { const e = readScripts(s, i + 1); push('VAR', e, 'hard'); continue }
    if (GREEK_RE.test(ch)) { const e = readScripts(s, i + 1); push('VAR', e, 'hard'); continue }
    if (STRONG_SPECIAL.includes(ch)) { push('SPEC', i + 1, 'hard'); continue }
    if (s.startsWith('<=', i) || s.startsWith('>=', i) || s.startsWith('!=', i)) { push('REL', i + 2); continue }
    if (s.startsWith('->', i) || s.startsWith('=>', i)) { push('OP', i + 2); continue }
    if (REL_CHARS.includes(ch)) { push('REL', i + 1); continue }
    if (OP_CHARS.includes(ch)) { push('OP', i + 1); continue }
    if (ch === '(' || ch === '[') { push('OPEN', i + 1); continue }
    if (ch === ')' || ch === ']') { push('CLOSE', i + 1); continue }
    if (ch === '^' || ch === '_') {
      // a power or subscript after a bracket: (a+b)^2, ^{(k-1)/k}
      const e = readScripts(s, i)
      if (e > i && toks.length && toks[toks.length - 1].t === 'CLOSE') { push('SCR', e, kindOf(i, e)); continue }
      push('OTHER', i + 1)
      continue
    }
    if (ch === ',') { push('COMMA', i + 1); continue }
    if (/[.;:!?'"]/.test(ch)) { push('PUNCT', i + 1); continue }
    push('OTHER', i + 1)
  }
  return toks
}

const IN_RUN = new Set(['NUM', 'VAR', 'FUNC', 'OP', 'REL', 'OPEN', 'CLOSE', 'LATEX', 'SCR', 'SPEC', 'SP'])

// Cuts a run at brackets that are not paired inside it.
function splitUnpaired(toks) {
  const stack = []
  const cut = new Set()
  toks.forEach((tk, k) => {
    if (tk.t === 'OPEN') stack.push(k)
    else if (tk.t === 'CLOSE') { if (stack.length) stack.pop(); else cut.add(k) }
  })
  stack.forEach((k) => cut.add(k))
  const out = []
  let cur = []
  toks.forEach((tk, k) => {
    if (cut.has(k)) { if (cur.length) out.push(cur); cur = [] } else cur.push(tk)
  })
  if (cur.length) out.push(cur)
  return out
}

function trimRun(toks) {
  let a = 0
  let b = toks.length - 1
  while (a <= b && (toks[a].t === 'SP' || toks[a].t === 'OP' || toks[a].t === 'REL' || toks[a].t === 'COMMA')) a++
  while (b >= a && (toks[b].t === 'SP' || toks[b].t === 'OP' || toks[b].t === 'REL' || toks[b].t === 'COMMA')) b--
  return toks.slice(a, b + 1)
}

function qualifies(toks) {
  if (!toks.length) return false
  const atoms = toks.filter((x) => x.t !== 'SP' && x.t !== 'OP' && x.t !== 'REL' && x.t !== 'OPEN' && x.t !== 'CLOSE' && x.t !== 'COMMA')
  if (!atoms.length) return false
  if (toks.some((x) => x.hard)) return true
  if (toks.some((x) => x.t === 'REL') && atoms.length >= 2 && atoms.some((x) => x.t === 'VAR' || x.t === 'FUNC')) return true
  if (toks.some((x) => x.soft)) {
    // a number followed by a unit with a power (7850 kg/m³, 9.81 m/s²) is a quantity, not a formula
    const body = toks.filter((x) => x.t !== 'SP')
    const quantity = body.some((x, k) => x.t === 'NUM' && body[k + 1] && body[k + 1].t === 'VAR')
    return !quantity
  }
  return false
}

// Finds every formula in a piece of text: [{start, end, open, close, inner}]
function findRuns(s) {
  const toks = tokenize(s)
  const runs = []
  let cur = []
  let depth = 0
  const flush = () => {
    if (cur.length) {
      for (const part of splitUnpaired(cur)) {
        const t = trimRun(part)
        if (!qualifies(t)) continue
        let a = 0
        let b = t.length - 1
        let open = ''
        let close = ''
        if (t[a].t === 'OPEN' && t[b].t === 'CLOSE' && t.length > 2 && matchClose(s, t[a].i) === t[b].i) {
          open = s[t[a].i]
          close = s[t[b].i]
          a++
          b--
        }
        const inner = t.slice(a, b + 1)
        if (!inner.length) continue
        runs.push({ start: inner[0].i, end: inner[inner.length - 1].i + inner[inner.length - 1].s.length, open, close })
      }
    }
    cur = []
    depth = 0
  }
  for (const tk of toks) {
    if (IN_RUN.has(tk.t) || (tk.t === 'COMMA' && depth > 0)) {
      if (!cur.length && tk.t === 'SP') continue
      if (tk.t === 'OPEN') depth++
      else if (tk.t === 'CLOSE') depth = Math.max(0, depth - 1)
      cur.push(tk)
    } else flush()
  }
  flush()
  return runs
}

// Wraps every formula found in `seg` in $ ... $. Formulas KaTeX cannot draw are left as they were.
function wrapRuns(seg) {
  const runs = findRuns(seg)
  if (!runs.length) return seg
  let out = ''
  let last = 0
  for (const r of runs) {
    const latex = toLatex(seg.slice(r.start, r.end))
    if (!latex || !drawable(latex)) continue
    out += seg.slice(last, r.start) + wrapInline(latex)
    last = r.end
  }
  return out + seg.slice(last)
}

// Text that must never be rewritten: maths already in $ ... $, code, links, web addresses, HTML.
const PROTECT_RE = /(\$\$[\s\S]*?\$\$|\$[^$\n]+\$|`[^`\n]*`|!?\[[^\]\n]*\]\([^)\n]*\)|<!--[\s\S]*?-->|https?:\/\/\S+|<\/?[A-Za-z][^>\n]*>)/g

// Used for short pieces of text such as quiz options and flashcards.
export function rescueInline(text) {
  const src = String(text == null ? '' : text)
  if (!src) return src
  const singles = src.replace(/\$\$/g, '').replace(/\\\$/g, '')
  if ((singles.match(/\$/g) || []).length % 2 === 1) return src
  try {
    return src.split(PROTECT_RE).map((p, k) => (k % 2 === 1 ? p : wrapRuns(p))).join('')
  } catch (e) { return src }
}

const PREFIX_RE = /^(\s*(?:>+\s*)*(?:[-*+]\s+|\d{1,3}[.)]\s+|#{1,6}\s+)?)/
const LABEL_RE = /^\s*(?:\*\*[^*\n]{1,80}\*\*(?:\s*[:\uFF1A\u2013\u2014-])?|\*\*[^*\n]{1,80}[:\uFF1A]\*\*|[A-Za-z][^:=$*_^\n]{0,60}[:\uFF1A])?\s*$/
const TRAIL_RE = /^\s*[.,;]?\s*$/

function rescueLine(line) {
  if (!line.trim()) return line
  if (/^\s*\|?[\s:|-]*-{3,}[\s:|-]*\|?\s*$/.test(line)) return line // table divider
  if (/^\s*(```|~~~|<!--)/.test(line)) return line
  const singles = line.replace(/\$\$/g, '').replace(/\\\$/g, '')
  if ((singles.match(/\$/g) || []).length % 2 === 1) return line
  const prefix = (PREFIX_RE.exec(line) || [''])[0]
  const rest = line.slice(prefix.length)
  const parts = rest.split(PROTECT_RE)
  if (parts.length > 1) return prefix + parts.map((p, k) => (k % 2 === 1 ? p : wrapRuns(p))).join('')

  // A line (or "Name: formula") that is nothing but one formula becomes its own centred equation.
  const runs = findRuns(rest)
  if (runs.length === 1 && !runs[0].open) {
    const r = runs[0]
    const before = rest.slice(0, r.start)
    const after = rest.slice(r.end)
    const isHeading = /#/.test(prefix)
    const isQuote = />/.test(prefix)
    const isTable = /^\s*\|/.test(line) || rest.includes('|')
    const isList = /[-*+]|\d/.test(prefix.replace(/[#>\s]/g, '')) && !isHeading
    const indentOnly = prefix.length > 0 && !prefix.trim() // continuation line of a list item
    if (LABEL_RE.test(before) && TRAIL_RE.test(after) && !isHeading && !isQuote && !isTable && !indentOnly) {
      const latex = toLatex(rest.slice(r.start, r.end))
      if (latex && drawable(latex)) {
        const label = before.trim()
        if (!isList) return `\n\n${label ? label + '\n\n' : ''}$$\n${latex}\n$$\n\n`
        if (label) {
          const pad = ' '.repeat(prefix.length)
          return `${prefix}${label}\n\n${pad}$$\n${pad}${latex}\n${pad}$$\n`
        }
      }
    }
  }
  return prefix + wrapRuns(rest)
}

// Used on whole replies (already split away from code blocks by the caller).
export function rescuePlainMath(text) {
  const src = String(text == null ? '' : text)
  if (!src) return src
  try {
    const lines = src.split('\n')
    const out = []
    let inDisplay = false
    for (const line of lines) {
      const dd = (line.match(/\$\$/g) || []).length
      if (inDisplay) { out.push(line); if (dd % 2 === 1) inDisplay = false; continue }
      if (dd % 2 === 1) { inDisplay = true; out.push(line); continue }
      out.push(rescueLine(line))
    }
    return out.join('\n').replace(/\n{3,}/g, '\n\n')
  } catch (e) {
    return src
  }
}
