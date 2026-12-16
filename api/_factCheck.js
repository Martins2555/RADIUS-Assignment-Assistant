// Decides when a non-calculative question is about facts (people, places, dates, events, numbers)
// and so should be looked up on the web instead of answered from memory. A model that answers
// "who is ..." or "history of ..." from memory alone can invent names and dates; with search
// results in front of it, it can correct itself. Pure concept questions ("explain photosynthesis")
// and writing tasks are not searched, which keeps replies fast and saves the monthly search quota.

const FACT_PATTERNS = [
  /\b(who|whom|whose)\s+(is|was|were|are|invented|discovered|wrote|founded|created|led|won|started|built|painted|composed)\b/i,
  /\b(when|where)\s+(did|was|were|is|does|do|are)\b/i,
  /\bwhat\s+(year|date|century|decade|happened|caused|were the causes|are the causes|is the capital|is the population|is the currency|is the meaning of the name)\b/i,
  /\bwhich\s+(year|country|city|king|president|leader|ruler|empire|war|treaty|party)\b/i,
  /\b(history|historical|biography|born|died|founded|invented|discovered|independence|colonial|colonisation|colonization|empire|dynasty|kingdom|revolution|battle of|treaty|civil war|world war|amendment|capital of|population of|president of|governor of|currency of|located in|founder of|leader of|minister of|monarchy|republic)\b/i,
  /\btell me (about|more about)\b/i,
  /\b(is it true|is this (correct|true|accurate|right)|is that (correct|true|right)|fact[- ]?check|verify|confirm|double[- ]?check|accurate)\b/i,
  /\b(1[0-9]{3}|20[0-3][0-9])\b/, // a year
]

// Tasks that only change wording: nothing to look up.
const WORDING_ONLY = /^\s*(translate|proofread|rephrase|paraphrase|spell[- ]?check|fix my grammar|correct my grammar|rewrite this|make this sound)\b/i

export function looksFactual(question) {
  const q = String(question || '').trim()
  if (q.length < 15) return false
  if (WORDING_ONLY.test(q) && !/\b(correct|accurate|true|fact)/i.test(q)) return false
  return FACT_PATTERNS.some((re) => re.test(q))
}

// The words to search for: the topic of the question without the instructions around it
// ("tell me about ... in 50 words" becomes just the topic), so the search finds better pages.
export function cleanSearchQuery(question) {
  const original = String(question || '').trim()
  let q = original
  q = q.replace(/\b(?:in|within|using|exactly|about|around|approximately|roughly|under|less than|no more than|at most|at least|between)?\s*\d{1,4}(?:\s*(?:-|to|and)\s*\d{1,4})?\s*-?\s*words?\b[.,]?/gi, ' ')
  q = q.replace(/^\s*(?:please\s+)?(?:can you\s+|could you\s+)?(?:tell me (?:more )?about|explain|describe|write (?:me )?(?:a |an |the )?(?:short |brief )?(?:summary|essay|paragraph|note) (?:about|on|of)|give me (?:a |an )?(?:short |brief )?(?:summary|overview) of|summari[sz]e)\s+/i, '')
  q = q.replace(/\b(?:briefly|in short|please|thanks|thank you)\b/gi, ' ')
  q = q.replace(/\s+/g, ' ').replace(/[\s.,;:!?]+$/, '').trim()
  return q.length >= 6 ? q : original
}
