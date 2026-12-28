import { rescuePlainMath } from './plainMath.js'

// Small text repairs applied to every reply before it is shown.

// Some AI models write maths as \[ ... \] and \( ... \), or as a bare [ ... ]
// line. The markdown reader turns \[ into a plain "[" (that is where stray
// brackets and "random jargon" come from). Convert all of these to $$ ... $$
// and $ ... $, which the maths renderer understands.
// Inside a formula ";:;" is never intended (it comes from lost \; \: spacing).
const tidyMath = (x) => x.trim().replace(/\s*;:;\s*/g, ' \\quad ')

// KaTeX cannot read a command such as \uparrow inside \text{...} and paints
// it as a yellow error. Swap those for the real symbol.
const TEXT_SYMBOLS = { uparrow: '\u2191', downarrow: '\u2193', rightarrow: '\u2192', leftarrow: '\u2190', circ: '\u00B0', degree: '\u00B0', times: '\u00D7', cdot: '\u00B7', Omega: '\u03A9', mu: '\u00B5', pm: '\u00B1', approx: '\u2248' }
function fixTextCommands(s) {
  return s.replace(/\\(text|mathrm|textrm|mbox)\{([^{}]*)\}/g, (m, cmd, inner) => {
    if (!inner.includes('\\')) return m
    const fixed = inner.replace(/\\([A-Za-z]+)\s?/g, (mm, name) => (TEXT_SYMBOLS[name] ? TEXT_SYMBOLS[name] : mm))
    return fixed.includes('\\') ? m : `\\${cmd}{${fixed}}`
  })
}

// Splits "A = B = C" into aligned lines so each new expression starts on a new
// line. Only touches plain equation chains; anything already laid out is kept.
function splitEquals(x) {
  const body = x.trim()
  if (/\\begin|\\\\|&|\\(?:Rightarrow|implies|therefore|because|quad|qquad|text\{\s*(?:and|or)\b)/.test(body)) return body
  const idx = []
  let depth = 0
  for (let i = 0; i < body.length; i++) {
    const ch = body[i]
    if (ch === '\\') { i++; continue }
    if ('{(['.includes(ch)) depth++
    else if ('})]'.includes(ch)) depth--
    else if (depth === 0 && ch === ',') return body
    else if (depth === 0 && ch === '=' && body[i - 1] !== '<' && body[i - 1] !== '>' && body[i + 1] !== '=') idx.push(i)
  }
  if (idx.length < 2) return body
  const pieces = []
  let last = 0
  idx.forEach((i) => { pieces.push(body.slice(last, i).trim()); last = i + 1 })
  pieces.push(body.slice(last).trim())
  if (pieces.some((q, k) => !q && k > 0)) return body
  const lines = pieces.map((q, k) => (k === 0 ? `${q} &= ${pieces[1]}` : k === 1 ? null : `&= ${q}`)).filter(Boolean)
  return `\\begin{aligned}\n${lines.join(' \\\\\n')}\n\\end{aligned}`
}

// KaTeX paints a whole block as raw amber code when a \tag holds "_" (\tag{C_y}),
// when one block has two tags, or when a tag sits inside aligned. Make each label
// safe, give each tagged line its own block and keep the tag outside aligned.
const TAG_RE = /\\tag\*?\{((?:[^{}]|\{[^{}]*\})*)\}/g
const tagLabel = (t) => t.replace(/\\(?:text|mathrm)|[${}\\]/g, '').replace(/[_^]+/g, '-').trim()

function displayBlocks(body) {
  const x = tidyMath(body)
  const tags = [...x.matchAll(TAG_RE)]
  if (!tags.length) return [splitEquals(x)]
  if (x.includes('\\begin')) {
    if (tags.length === 1) return [`${x.replace(TAG_RE, '').trim()} \\tag{${tagLabel(tags[0][1])}}`]
    return [x.replace(TAG_RE, (m, t) => `\\quad (\\text{${tagLabel(t)}})`)]
  }
  const trim = (s) => s.replace(/^\s*(?:\\\\)?|(?:\\\\)?\s*$/g, '').trim()
  const out = []
  let last = 0
  for (const m of tags) {
    out.push(`${splitEquals(trim(x.slice(last, m.index)))} \\tag{${tagLabel(m[1])}}`)
    last = m.index + m[0].length
  }
  const rest = trim(x.slice(last))
  if (rest) out.push(splitEquals(rest))
  return out
}
const asDisplay = (x) => `\n\n${displayBlocks(x).map((b) => `$$\n${b}\n$$`).join('\n\n')}\n\n`

// A line that is only maths ($...$ or $$...$$) becomes its own display
// equation. Markdown joins neighbouring lines into one paragraph, which is
// what ran whole solutions together on one line.
function layoutMath(chunk) {
  let s = chunk
  // $$ ... $$ blocks (one line or many): own paragraph, equals chains split.
  s = s.replace(/\$\$([\s\S]+?)\$\$/g, (m, x) => asDisplay(x))
  // A whole line that is a single inline $...$ (optionally ending . or ,)
  s = s.replace(/^[ \t]*\$([^$\n]+)\$[ \t]*[.,;]?[ \t]*$/gm, (m, x) => asDisplay(x))
  return s.replace(/\n{3,}/g, '\n\n')
}

// True when the text so far ends inside $...$ or $$...$$.
function insideMath(before) {
  let disp = false
  let inl = false
  for (const m of before.matchAll(/\\\$|\$\$|\$/g)) {
    if (m[0] === '\\$') continue
    if (m[0] === '$$') { if (!inl) disp = !disp } else if (!disp) inl = !inl
  }
  return disp || inl
}

// The AI sometimes opens \begin{aligned} and closes it with \end{equation} (or the reverse).
// KaTeX rejects that and paints the whole formula as raw amber code. Make each \end match the
// \begin it closes, and drop an \end that has no \begin at all.
function fixEnvNames(s) {
  if (!s.includes('\\end{')) return s
  const stack = []
  return s.replace(/\\(begin|end)\{([A-Za-z]+\*?)\}/g, (m, kind, name) => {
    if (kind === 'begin') { stack.push(name); return m }
    if (!stack.length) return ''
    const top = stack[stack.length - 1]
    if (top === name) { stack.pop(); return m }
    if (stack.includes(name)) {
      // closes an outer environment: the inner ones were left open, close them first
      let out = ''
      while (stack[stack.length - 1] !== name) out += `\\end{${stack.pop()}}`
      stack.pop()
      return out + m
    }
    stack.pop()
    return `\\end{${top}}`
  })
}

// A bare \begin{aligned}...\end{aligned} (or cases, matrices...) with no $$ around it
// (the AI forgot them) becomes its own display equation, so it draws instead of printing code.
const ENV_RE = /\\begin\{(aligned|alignedat|gathered|split|cases|array|matrix|pmatrix|bmatrix|Bmatrix|vmatrix|Vmatrix|align\*?|eqnarray\*?)\}[\s\S]*?\\end\{\1\}/g
function wrapBareEnvs(chunk) {
  return chunk.replace(ENV_RE, (m, env, offset, whole) => (insideMath(whole.slice(0, offset)) ? m : '\n\n$$\n' + m + '\n$$\n\n'))
}

// A bare \boxed{...} (the AI forgot the $$ around it) becomes its own display equation,
// one per line, instead of showing as raw code.
function wrapBareBoxed(chunk) {
  let offset = 0
  return chunk.split('\n').map((line) => {
    const start = offset
    offset += line.length + 1
    // already wrapped (on this line, or inside a multi-line $$ block): leave it alone
    if (!line.includes('\\boxed{') || line.includes('$') || insideMath(chunk.slice(0, start))) return line
    const out = []
    let rest = line
    let i
    while ((i = rest.indexOf('\\boxed{')) >= 0) {
      let depth = 0
      let j = i + 6
      for (; j < rest.length; j++) {
        if (rest[j] === '{') depth++
        else if (rest[j] === '}') { depth--; if (depth === 0) break }
      }
      if (depth !== 0) { out.push(rest); rest = ''; break }
      const before = rest.slice(0, i).trim()
      if (before) out.push(before)
      out.push('\n\n$$\n' + rest.slice(i, j + 1) + '\n$$\n\n')
      rest = rest.slice(j + 1)
    }
    if (rest.trim()) out.push(rest.trim())
    return out.join('\n')
  }).join('\n')
}

export function fixMath(text) {
  const src = String(text || '')
  // Never touch code: split it out and put it back unchanged.
  const parts = src.split(/(```[\s\S]*?(?:```|$)|`[^`\n]*`)/g)
  return parts
    .map((p, i) => {
      if (i % 2 === 1) return p
      const fixed = fixEnvNames(p)
        .replace(/(^|[^\\])\\\[([\s\S]*?)\\\]/g, (m, pre, x) => `${pre}\n\n$$\n${tidyMath(x)}\n$$\n\n`)
        .replace(/(^|[^\\])\\\(([\s\S]*?)\\\)/g, (m, pre, x) => `${pre}$${tidyMath(x)}$`)
        // a whole line, or a few lines, wrapped in bare [ ] that contain LaTeX commands
        .replace(/^[ \t]*\[[ \t]*\n([\s\S]*?\\[a-zA-Z]+[\s\S]*?)\n[ \t]*\][ \t]*$/gm, (m, x) => `\n$$\n${tidyMath(x)}\n$$\n`)
        .replace(/^[ \t]*\[[ \t]*([^\n\]]*\\[a-zA-Z]+[^\n]*?)[ \t]*\][ \t]*$/gm, (m, x) => `\n$$\n${tidyMath(x)}\n$$\n`)
      // Last step, for every mode: a formula the AI wrote as plain text (ΔU = Q – W, T_C/T_H)
      // is turned into real maths, so fractions and symbols are always drawn properly.
      return rescuePlainMath(layoutMath(fixTextCommands(wrapBareBoxed(wrapBareEnvs(fixed)))))
    })
    .join('')
}

// The hidden [TYPE:...] tag belongs at the very start only. Remove any copy
// that ended up in the middle of a reply.
export function stripStrayTags(text) {
  return String(text || '').replace(/\[TYPE:\s*[A-Za-z_]+\s*\]\s*/gi, '')
}

export function fixText(text) {
  return fixMath(stripStrayTags(text))
}
