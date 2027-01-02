// Web-search grounding used to make the model cite facts inline as [1], [2]...
// Those markers are redundant (the app already shows a Sources row under the
// answer) and ugly in an essay a student copies, so ordinary answers must not
// carry them. The prompt now says so; this is the deterministic safety net for
// when a model adds them anyway, and for answers stored before the fix.
//
// Conservative by design — only call this when search sources were actually
// used for the answer, and it still protects:
//   - maths spans ($...$, $$...$$): intervals like [0, 1] stay untouched
//   - code spans/blocks: a[3] stays untouched
//   - markdown links: [5](url) and [5][ref] stay untouched
//   - attached brackets: word[3] (array-style) stays untouched
//   - markers naming a source number beyond maxSource (not a real citation)
// A citation is a bracketed list of source numbers preceded by whitespace
// (or at the very start), e.g. "Russia) [5]." or "Asia [3, 4]."

const PROTECTED_RE = /(```[\s\S]*?(?:```|$)|`[^`\n]*`|\$\$[\s\S]*?(?:\$\$|$)|\$[^$\n]*\$)/g

function stripSegment(segment, maxSource) {
  return segment.replace(
    /(^|[ \t])\[(\d{1,2}(?:[ \t]*,[ \t]*\d{1,2})*)\](?![([\\w])/gm,
    (whole, lead, nums) => {
      const list = nums.split(',').map((n) => Number(n.trim()))
      if (!list.every((n) => n >= 1 && n <= maxSource)) return whole
      // Drop the marker and its leading space; following punctuation/space
      // stays, so "Asia [3, 4]. This" becomes "Asia. This" and
      // "fact [5] and" becomes "fact and".
      return ''
    },
  )
}

export function stripCitationMarkers(text, maxSource = 9) {
  const raw = String(text || '')
  if (!raw.includes('[') || !(maxSource >= 1)) return raw
  return raw
    .split(PROTECTED_RE)
    .map((part, i) => (i % 2 === 1 ? part : stripSegment(part, maxSource)))
    .join('')
    .replace(/[ \t]{2,}(?=[.,;:!?])/g, '')
    .replace(/[ \t]+([.,;:!?])/g, '$1')
}

// Which of the fetched sources did the answer cite as [1], [2]...?
// Used server-side before stripping, so the Sources row can keep showing
// only the sources actually used when a model still emits markers.
export function citedSourceIndexes(text, sourceCount) {
  const used = new Set()
  const prose = String(text || '')
    .split(PROTECTED_RE)
    .filter((_, i) => i % 2 === 0)
    .join(' ')
  for (const m of prose.matchAll(/(?:^|[ \t])\[(\d{1,2}(?:[ \t]*,[ \t]*\d{1,2})*)\](?![([\\w])/gm)) {
    const list = m[1].split(',').map((n) => Number(n.trim()))
    // A 0 or an out-of-range number means it is not a citation list at all
    // (e.g. the interval [0, 1]), so none of it counts.
    if (!list.every((n) => n >= 1 && n <= sourceCount)) continue
    for (const n of list) used.add(n - 1)
  }
  return Array.from(used).sort((a, b) => a - b)
}
