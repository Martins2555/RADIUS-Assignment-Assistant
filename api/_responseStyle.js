// Response presentation polish: confident, direct wording and clean endings,
// enforced in code on every model-written reply (see polishResponse below).
//
// The system prompt (PRESENTATION_RULES) asks the model to answer confidently,
// structure its answers and end at the conclusion. Prompts alone do not hold:
// models still add "I think ..." hedges and "I hope this helps" closings, so
// those are removed deterministically here, at the generation layer, before
// the deterministic solver gates and checks run.
//
// Safety rules:
// - Code fences, $$ display maths, markdown tables, headings and <study_data>
//   JSON are PROTECTED: never rewritten, only passed through.
// - Only trailing closings are removed, and only when a whole sentence (or a
//   whole final paragraph) is pure filler. Content sentences are never cut.
// - Hedge removal is limited to pure framing words ("I think that", "maybe",
//   "probably") whose removal cannot change a fact; genuine limits the model
//   states (missing data, unverifiable claims) are left alone.
// - The deterministic ODE/truss/heat solutions replace the model text AFTER
//   this runs (see generate.js), so verified solver output is never polished.

const FILLER_PATTERNS = [
  /^i\s+hope\s+(this|that|it)\s+helps?\.?$/,
  /^hope\s+(this|that|it)\s+helps?\.?$/,
  /^please\s+let\s+me\s+know\b/,
  /^let\s+me\s+know\b/,
  /^just\s+let\s+me\s+know\b/,
  /^do\s+let\s+me\s+know\b/,
  /^feel\s+free\s+to\s+(ask|reach\s+out)\b/,
  /^don'?t\s+hesitate\s+to\s+ask\b/,
  /^would\s+you\s+like\s+(me\s+to|anything|more|another)\b/,
  /^is\s+there\s+anything\s+else\b/,
  /^anything\s+else(\s+you[^?]*)?\?$/,
  /^(i'?d\s+be\s+|i\s+am\s+|i'?m\s+)?happy\s+to\s+help\b/,
  /^glad\s+(to\s+help|i\s+could\s+help)\b/,
  /^thanks?\s+for\s+asking\b/,
  /^thank\s+you\s+for\s+(your|the)\s+question\b/,
  /^if\s+you\s+(have\s+any\s+questions|need\s+anything\s+else|need\s+any\s+help|want\s+anything\s+else|have\s+further\s+questions)\b/,
]

export function isFillerSentence(sentence) {
  const s = String(sentence || '')
    .replace(/[*_`]/g, '')
    .replace(/^[-*]\s+/, '')
    .trim()
    .toLowerCase()
    .replace(/[!.\s]+$/, '') // terminal . or ! carries no meaning here; ? is kept (see patterns)
  if (!s) return false
  return FILLER_PATTERNS.some((re) => re.test(s))
}

// Split a paragraph into sentences without breaking decimals ("13.75 kN.")
// or common abbreviations ("e.g. the"). Returns [{ text, gap }] where gap is
// the whitespace that followed the sentence in the original.
function splitSentences(paragraph) {
  const out = []
  let start = 0
  for (let i = 0; i < paragraph.length; i++) {
    const ch = paragraph[i]
    if (ch !== '.' && ch !== '!' && ch !== '?') continue
    // decimal point between digits is not a sentence end
    if (ch === '.' && /\d/.test(paragraph[i - 1] || '') && /\d/.test(paragraph[i + 1] || '')) continue
    // abbreviation: single letter or known short forms followed by lowercase
    let j = i + 1
    while (paragraph[j] === ' ') j++
    const next = paragraph[j] || ''
    if (next && !/[A-Z0-9"'(“‘[\[]/.test(next)) continue
    if (ch === '.' && i > 0 && /[a-zA-Z]/.test(paragraph[i - 1]) && (i < 2 || paragraph[i - 2] === ' ')) continue
    out.push({ text: paragraph.slice(start, i + 1), gap: paragraph.slice(i + 1, j) })
    start = j
    i = j - 1
  }
  if (start < paragraph.length) out.push({ text: paragraph.slice(start), gap: '' })
  return out.filter((s) => s.text.trim())
}

const HEDGE_FRAMES = [
  'I think', 'I believe', 'It seems', 'It appears', 'In my opinion',
]
// Sentence-initial frames: drop the frame, keep the sentence, capitalise its
// first letter in the same pass (so unrelated lowercase after full stops,
// e.g. "e.g. the", is never touched).
function stripSentenceInitialHedges(line) {
  let out = line
  for (const frame of HEDGE_FRAMES) {
    const re = new RegExp(`(^|[-*]\\s+|[.!?:]\\s+)${frame.replace(/ /g, '\\s+')}(?:,)?(?:\\s+that)?\\s+(\\S)`, 'gi')
    out = out.replace(re, (m, pre, ch) => pre + ch.toUpperCase())
  }
  // Sentence-initial adverbs: "Maybe the...", "Probably, the..."
  out = out.replace(/(^|[-*]\s+|[.!?:]\s+)(maybe|probably),?\s+(\S)/gi, (m, pre, _adv, ch) => pre + ch.toUpperCase())
  return out
}

function stripHedges(line) {
  let out = stripSentenceInitialHedges(line)
  // Parenthetical frames: "The result, I think, is 42" -> "The result is 42"
  out = out.replace(/(\w),\s*(?:i think|i believe|it seems|it appears|probably|maybe)\s*,\s*/gi, '$1 ')
  // Trailing adverb: "... is correct, probably." -> "... is correct."
  out = out.replace(/,\s*(?:probably|maybe)(?=[.!?])/gi, '')
  // Mid-sentence adverbs: "It probably works" -> "It works"
  out = out.replace(/\b(?:probably|maybe)\s+/gi, '')
  out = out.replace(/ {2,}/g, ' ')
  return out
}

const LEAD_INS = /^(sure|certainly|of course|absolutely|great question|good question|happy to help|i'?d be happy to help)[.!]*[:,]?\s+/i

// Classify lines so protected regions (code fences, display maths, tables,
// headings, study-data JSON) pass through byte-for-byte.
function classifyLines(lines) {
  const kinds = new Array(lines.length).fill('prose')
  let inFence = false
  let inDisplay = false
  let inStudy = false
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i]
    const s = raw.trim()
    if (inStudy) {
      kinds[i] = 'protected'
      if (s.includes('</study_data>')) inStudy = false
      continue
    }
    if (s.includes('<study_data>')) {
      kinds[i] = 'protected'
      if (!s.includes('</study_data>')) inStudy = true
      continue
    }
    if (/^```/.test(s)) {
      kinds[i] = 'protected'
      inFence = !inFence
      continue
    }
    if (inFence) { kinds[i] = 'protected'; continue }
    if (/^\$\$/.test(s)) {
      kinds[i] = 'protected'
      // $$ ... $$ on one line is self-contained; a lone $$ line toggles.
      const selfContained = s.length > 4 && s.endsWith('$$')
      if (inDisplay) inDisplay = false
      else if (!selfContained) inDisplay = true
      continue
    }
    if (inDisplay) {
      kinds[i] = 'protected'
      if (s.includes('$$')) inDisplay = false // closing $$ at the end of a content line
      continue
    }
    if (/^\|/.test(s)) { kinds[i] = 'protected'; continue }
    if (/^#{1,6}\s/.test(s)) { kinds[i] = 'protected'; continue }
  }
  return kinds
}

function stripTrailingClosings(lines, kinds) {
  const out = lines.slice()
  const ks = kinds.slice()
  for (let guard = 0; guard < 4; guard++) {
    // trim trailing blank lines first
    while (out.length && out[out.length - 1].trim() === '') { out.pop(); ks.pop() }
    if (!out.length) break
    // last line must be prose (a reply ending in code/graph/display keeps it)
    let end = out.length - 1
    if (ks[end] !== 'prose') break
    // collect the final paragraph: consecutive prose lines until blank/protected
    let start = end
    while (start > 0 && ks[start - 1] === 'prose' && out[start - 1].trim() !== '') start--
    const paragraph = out.slice(start, end + 1).join(' ')
    if (/^\s*#/.test(out[start])) break
    const sentences = splitSentences(paragraph)
    if (!sentences.length) break
    let keep = sentences.length
    while (keep > 0 && isFillerSentence(sentences[keep - 1].text)) keep--
    if (keep === sentences.length) break
    if (keep === 0) {
      out.splice(start, end - start + 1)
      ks.splice(start, end - start + 1)
      continue
    }
    const rebuilt = sentences.slice(0, keep).map((s) => s.text).join(' ')
    out.splice(start, end - start + 1, rebuilt)
    ks.splice(start, end - start + 1, 'prose')
    break // one partial-trim pass is enough; whole-paragraph drops loop above
  }
  return { lines: out, kinds: ks }
}

export function polishResponse(text, options = {}) {
  if (typeof text !== 'string' || !text.trim()) return text
  const stripClosings = options.stripClosings !== false
  const stripHedgesOpt = options.stripHedges !== false

  let lines = text.split('\n')
  let kinds = classifyLines(lines)

  if (stripHedgesOpt) {
    lines = lines.map((ln, idx) => (kinds[idx] === 'prose' ? stripHedges(ln) : ln))
    // leading conversational filler on the first prose line: "Sure! The..." 
    for (let i = 0; i < lines.length; i++) {
      if (kinds[i] !== 'prose') continue
      if (lines[i].trim() === '') continue
      const m = lines[i].match(LEAD_INS)
      if (m) {
        const rest = lines[i].slice(m[0].length)
        lines[i] = rest ? rest.charAt(0).toUpperCase() + rest.slice(1) : ''
      }
      break
    }
    // a lone lead-in line ("Here is the explanation:" / "Great question!")
    for (let i = 0; i < lines.length && i < 4; i++) {
      if (kinds[i] !== 'prose') continue
      const s = lines[i].trim()
      if (/^(here'?s|here is|below is|the following)\b.{0,90}[:.]$/i.test(s) && !/[.!?]\s+\S/.test(s.slice(0, -1))) {
        lines[i] = ''
      }
    }
  }

  if (stripClosings) {
    const r = stripTrailingClosings(lines, kinds)
    lines = r.lines
    kinds = r.kinds
  }

  // Normalise prose whitespace: trailing spaces, and runs of blank prose
  // lines collapsed to one blank line. Protected lines are untouched.
  const cleaned = []
  let blankRun = 0
  for (let i = 0; i < lines.length; i++) {
    const ln = kinds[i] === 'prose' ? lines[i].replace(/[ \t]+$/, '') : lines[i]
    if (kinds[i] === 'prose' && ln.trim() === '') {
      blankRun++
      if (blankRun > 1) continue
    } else {
      blankRun = 0
    }
    cleaned.push(ln)
  }
  while (cleaned.length && cleaned[cleaned.length - 1].trim() === '') cleaned.pop()
  while (cleaned.length && cleaned[0].trim() === '') cleaned.shift()
  return cleaned.join('\n')
}

// Generation-level presentation rules, injected into the system prompt for
// every mode and tool (see generate.js). The deterministic polish above
// enforces the ending and hedging rules in code; these rules shape structure.
export const PRESENTATION_RULES = `CONFIDENT, DIRECT ANSWERS:
- Answer directly and confidently whenever the answer is known or follows from reliable working. State established results as facts (for example "The reaction at A is 13.75 kN"), never as guesses.
- Do not use hedging words for established answers: no "I think", "I believe", "it seems", "maybe", "probably" or "possibly". Write like a knowledgeable person who understands the subject.
- Confidence must come from correctness. If something genuinely cannot be verified (a missing value, a source you cannot check), say that plainly in one line, give the parts that are established, and never invent the rest. One honest limit, stated once, is correct; a guess dressed as a fact is not.
- Understand the question before answering, and answer exactly what was asked: every part, every quantity, completely.

PRESENTATION:
- Structure any non-trivial answer with short markdown headings (## for main parts, ### for steps). For worked problems keep the layout above: Given, numbered steps titled "### Step n: ...", then a "### Final Answer" section.
- Show formulas in $$ ... $$ display blocks (the maths rules above apply in every mode), always with units, and present numerical results and comparisons in markdown tables when more than a couple of values are compared.
- Explain step by step where the reasoning matters: one short sentence on what is being done and why, then the working. Use a short worked example only when it genuinely clarifies a concept.
- Make the actual answer easy to find: final results boxed and repeated once, each with units, in the Final Answer list. Do not repeat the same result in several places.
- Keep explanations concrete and complete: no vague filler, no unsupported claims, no padding, and no repetition of a point already made.

ENDINGS:
- End the reply with the actual conclusion or final answer. The last line the student reads must be the result itself.
- Never append closing filler after the answer: no "I hope this helps", no "Let me know if you need anything else", no "Would you like me to explain further?", no offers of further help, and no repeated summary of what was just answered.`

export const LEAN_PRESENTATION_RULES = `Answer confidently and directly: state established answers as facts, with no hedging ("I think", "maybe", "it seems"). Structure longer answers with short headings, show maths with $...$ and $$...$$, and end at the conclusion: never add closings like "I hope this helps" or "Let me know if you need anything else".`
