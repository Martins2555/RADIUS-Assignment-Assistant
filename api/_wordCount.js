// Exact word counts.
//
// AI models are bad at counting their own words ("in 50 words" often comes back as 43 or 61). So
// the server does the counting itself, in code, and when a reply is off it asks the model to fix
// the length once or twice, telling it exactly how many words it is over or under. This only
// runs when the student asked for a number of words; every other answer is left alone.

const MIN_TARGET = 3
const MAX_TARGET = 600
// How much the student's own message may hold before we stop looking for a word count in it
// (a long pasted text can mention "50 words" without it being the length asked for).
const MAX_QUESTION_CHARS = 1500

// Words that can follow the number when it describes the answer ("a 100 word summary").
const OUTPUT_NOUN = '(?:summary|summar(?:y|ies)|essay|paragraph|answer|explanation|description|story|response|reply|abstract|introduction|intro|conclusion|speech|poem|article|letter|email|note|review|bio|biography|text|version|definition|overview|report|passage|caption|post|sentence|rewrite|account|analysis|comparison|commentary)'

export function detectWordRule(question) {
  let q = String(question || '').replace(/^\[The student is replying to [\s\S]*?"\]\s*/i, '').trim()
  if (!q || q.length > MAX_QUESTION_CHARS) return null
  q = q.replace(/\s+/g, ' ')
  const n = (s) => parseInt(s, 10)
  const ok = (x) => Number.isFinite(x) && x >= MIN_TARGET && x <= MAX_TARGET
  let m

  // between 100 and 150 words / 100-150 words / 100 to 150 words
  m = q.match(/\b(?:between\s+)?(\d{1,4})\s*(?:-|\u2013|to|and)\s*(\d{1,4})\s*-?\s*words?\b/i)
  if (m && ok(n(m[1])) && ok(n(m[2])) && n(m[1]) < n(m[2])) return { min: n(m[1]), max: n(m[2]), label: `between ${n(m[1])} and ${n(m[2])} words` }

  // no more than 100 words / under 100 words / within 100 words / maximum of 100 words
  m = q.match(/\b(?:no more than|not more than|at most|maximum(?: of)?|max|up to|under|less than|fewer than|within|not exceeding|not to exceed|below)\s+(\d{1,4})\s*-?\s*words?\b/i)
  if (m && ok(n(m[1]))) return { min: 1, max: n(m[1]), label: `at most ${n(m[1])} words` }

  // at least 100 words / minimum of 100 words / over 100 words
  m = q.match(/\b(?:at least|minimum(?: of)?|min|not less than|no fewer than|more than|over)\s+(\d{1,4})\s*-?\s*words?\b/i)
  if (m && ok(n(m[1]))) return { min: n(m[1]), max: null, label: `at least ${n(m[1])} words` }

  // about 100 words / around 100 words
  m = q.match(/\b(?:about|around|approximately|roughly|approx\.?|circa|~)\s*(\d{1,4})\s*-?\s*words?\b/i)
  if (m && ok(n(m[1]))) {
    const t = n(m[1])
    return { min: Math.max(1, Math.round(t * 0.92)), max: Math.round(t * 1.08), label: `about ${t} words (between ${Math.max(1, Math.round(t * 0.92))} and ${Math.round(t * 1.08)})` }
  }

  // exactly 50 words / in 50 words / a 50-word summary / 50 words summary / limit it to 50 words
  const lead = '(?:exactly|precisely|in|using|with|of|only|just|limit(?:ed)? (?:it |this |the answer |your answer )?to|keep it (?:to|at|under)|make it|write|a|an|the|to)'
  const exact = new RegExp(`\\b(?:${lead}\\s+)(\\d{1,4})\\s*-?\\s*words?\\b`, 'i')
  const exactNoun = new RegExp(`\\b(\\d{1,4})\\s*-?\\s*words?\\s+${OUTPUT_NOUN}\\b`, 'i')
  m = q.match(exact) || q.match(exactNoun)
  if (m && ok(n(m[1]))) return { min: n(m[1]), max: n(m[1]), label: `exactly ${n(m[1])} words` }
  return null
}

// Counts words the way a word processor does: anything between spaces that holds a letter or a
// digit. Markdown marks, list numbers, [1] source markers, code blocks and hidden app markers are
// not words.
export function countWords(text) {
  let t = String(text || '')
  t = t
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/\[(?:TYPE:[A-Z]+|\d{1,2})\]/g, ' ')
    .replace(/\$\$[\s\S]*?\$\$|\$[^$\n]+\$/g, ' x ')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^\s*(?:[-*\u2022]|\d+[.)])\s+/gm, '')
    .replace(/[*_`~>|]/g, ' ')
  return t.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length
}

export function wordsOk(count, rule) {
  if (!rule) return true
  if (rule.min != null && count < rule.min) return false
  if (rule.max != null && count > rule.max) return false
  return true
}

// How far a count is from what was asked (0 = right).
function distance(count, rule) {
  if (rule.min != null && count < rule.min) return rule.min - count
  if (rule.max != null && count > rule.max) return count - rule.max
  return 0
}

// A line for the system prompt so the first draft is already close.
export function wordRuleLine(rule) {
  if (!rule) return ''
  return `WORD COUNT: the student asked for ${rule.label}. Write the answer to that length, counting every word (numbers and hyphenated words count as one word each). Give only the answer itself, with no lead-in sentence, no heading and no closing line, so that every word counts towards the total (source markers like [1] are not counted as words).`
}

// Part of the reply that is not the answer text and must survive a rewrite untouched.
function splitHidden(text) {
  const marks = []
  const body = String(text || '').replace(/\n*<!--[\s\S]*?-->/g, (m) => { marks.push(m); return '' })
  return { body: body.trim(), marks: marks.join('') }
}

// Rewrites the reply until its length is right (3 tries at most). `ask(prompt)` must return the
// model's text or '' on failure. Returns { text, count, ok, tries }.
export async function fixWordCount({ text, rule, question, ask, timeLeft = () => 30000 }) {
  const { body, marks } = splitHidden(text)
  // Do not rewrite answers that hold drawings, graphs, code or maths blocks: the length rule is about prose.
  if (/```|\$\$/.test(body)) return { text, count: countWords(body), ok: wordsOk(countWords(body), rule), tries: 0, skipped: true }
  let best = body
  let bestCount = countWords(body)
  if (wordsOk(bestCount, rule)) return { text, count: bestCount, ok: true, tries: 0 }
  let tries = 0
  let draft = body
  let count = bestCount
  const q = String(question || '').replace(/\s+/g, ' ').trim().slice(0, 400)
  while (tries < 3 && timeLeft() > 2500) {
    tries += 1
    const diff = rule.min != null && count < rule.min ? `UNDER by ${rule.min - count} words` : `OVER by ${count - rule.max} words`
    const target = rule.min === rule.max ? `EXACTLY ${rule.min} words` : rule.label.toUpperCase()
    const prompt =
      `You are fixing the length of a reply to a student.\n\nThe student asked: "${q}"\n\n` +
      `REQUIRED LENGTH: ${target}.\n` +
      `The draft below has ${count} words, so it is ${diff}.\n\n` +
      `DRAFT:\n"""\n${draft}\n"""\n\n` +
      'Rewrite the draft so it has the required length. Keep every correct fact and the same meaning, add no new facts, keep the same language and tone, and keep the same shape (one paragraph stays one paragraph, a list stays a list). ' +
      'A word is anything between spaces; a number, a date and a hyphenated word each count as ONE word. Count your rewrite word by word before you answer. ' +
      'Keep any source markers like [1] where they are (they are not counted as words). Output ONLY the rewritten text: no title, no quotation marks around it and no note about the word count.'
    let out = ''
    try { out = await ask(prompt) } catch (e) { out = '' }
    out = String(out || '').trim().replace(/^"""\s*|\s*"""$/g, '').replace(/^["\u201c]([\s\S]*)["\u201d]$/, '$1').trim()
    if (!out) break
    count = countWords(out)
    draft = out
    if (distance(count, rule) < distance(bestCount, rule)) { best = out; bestCount = count }
    if (wordsOk(count, rule)) break
  }
  const ok = wordsOk(bestCount, rule)
  return { text: best + (marks ? marks : ''), count: bestCount, ok, tries }
}
