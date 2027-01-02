// Difficulty-tiered provider routing (Phase A, FIX-PLAN §3.2).
//
// The old chain spent the scarcest quota first: Gemini Flash free is only
// ~20 requests/day/model, yet ordinary questions and the second check burned
// it before backups were ever tried. Routing v2 triages by difficulty:
//   tier 1 routine  -> Flash-Lite / Cloudflare small / Groq 20b class pools
//   tier 2 strong   -> Groq gpt-oss-120b / Qwen / Cloudflare / OpenRouter,
//                      Gemini Flash only late in the chain
//   tier 3 reserve  -> Gemini Flash + code execution (hardest, PDFs, verify)
// Set ROUTING_V2=off in Vercel to return to the previous chain instantly.

export function routingV2Enabled(env = {}) {
  return env.ROUTING_V2 !== 'off'
}

// M6: short calculative questions whose arithmetic is slip-prone even though
// they are too short to count as "hard academic" (so they never reached the
// code-execution body, which needed solving && thinking above low). Pure
// text classification, no AI call. Each shape needs an actual expression or
// task, not just a topic word: "what does sin mean", "differentiate between
// speed and velocity" and "what is a square root" stay routine. Only
// calculative mode (or the verify tool) can be tricky, so non-calculative
// chat is untouched however mathematical its wording.
export function isTrickyCalculative({ text = '', mode = '', tool = 'chat' } = {}) {
  if (mode !== 'calculative' && tool !== 'verify') return false
  const t = String(text || '')
  if (!t.trim()) return false
  // Integrals and derivatives.
  if (/∫|\\int\b|∂|\\partial\b|\bd[xyz]?\s*\/\s*d[xyz]\b|\b[fg]\s*'\s*\(/i.test(t)) return true
  if (/\bintegrat(?:e|ing)\b[^.]{0,40}?(?:\d|[xyz]\b|\\|\(|\^)/i.test(t)) return true
  if (/\bintegral of\b[^.]{0,40}?(?:\d|[xyz]\b|\\|\(|\^)/i.test(t)) return true
  if (/\bdifferentiate\s+(?!between\b)[^.]{0,40}?(?:\d|[xyz]\b|\\|\(|\^|=)/i.test(t)) return true
  if (/\bderivative of\b[^.]{0,40}?(?:\d|[xyz]\b|\\|\(|\^)/i.test(t)) return true
  // Trig functions with an argument (sin 37°, cos(x), \tan\theta, sine rule).
  if (/(?:\\|\b)(?:sin|cos|tan|sec|csc|cot|sinh|cosh|tanh)\b\s*(?:\^\s*\{?-?\d+\}?)?\s*(?:\(|[-+]?\d|[-+]?[xyzθ]\b|\\(?:theta|pi|alpha|beta)\b)/i.test(t)) return true
  if (/\b(?:sine|cosine|tangent) rule\b/i.test(t) && /\d/.test(t)) return true
  // Logs and exponentials with an argument (ln 5, log_2 8, e^x, exp(2)).
  if (/(?:\\|\b)(?:ln|log|exp)(?![a-z])\s*(?:_\s*(?:\{[^}]+\}|\d+(?:\.\d+)?))?\s*(?:\(|[-+]?\d|[-+]?[xyz]\b|e\b)/i.test(t)) return true
  if (/\blogarithm of\b[^.]{0,30}?\d/i.test(t)) return true
  if (/\be\s*\^\s*(?:\{[^}]+\}|\(|[-+]?\d|[-+]?[xyz]\b)/.test(t)) return true
  if (/\bexponential (?:growth|decay|function|equation)\b/i.test(t) && /\d/.test(t)) return true
  // Roots (sqrt(50), √2, \sqrt{3}, cube root of 27).
  if (/√|\\sqrt\b|\bsqrt\s*\(/i.test(t)) return true
  if (/\b(?:square|cube|fourth|nth) root of\s*[-+]?(?:\d|[xyz]\b|\()/i.test(t)) return true
  // Fractions: LaTeX fractions, mixed numbers, fraction arithmetic.
  if (/\\[dt]?frac\s*\{/.test(t)) return true
  if (/\b\d+\s+\d+\s*\/\s*\d+\b/.test(t)) return true
  if (/\d+\s*\/\s*\d+\s*(?:[+\-×*÷]|\bof\b)/.test(t)) return true
  if (/\d+(?:\.\d+)?\s*(?:[+\-×*÷])\s*\d+\s*\/\s*\d+/.test(t)) return true
  if (/\b(?:simplify|reduce|evaluate|calculate|work out)\b[^.]{0,25}?\d+\s*\/\s*\d+/i.test(t)) return true
  // Explicit unit conversion (convert 72 km/h to m/s, express 5 km in m).
  // Mere units in a word problem ("120 km in 2 hours") do not count.
  const UNIT = '(?:km\\/h|m\\/s|cm|mm|km|m|kg|mg|g|litres?|liters?|ml|hours?|minutes?|seconds?|degrees?|radians?|kpa|mpa|pa|kw|w|kj|j)'
  if (/\d/.test(t) && new RegExp(`\\b(?:convert|express)\\b[^.]{0,60}?\\b(?:to|into|in)\\s+${UNIT}\\b`, 'i').test(t)) return true
  if (new RegExp(`\\d+(?:\\.\\d+)?\\s*${UNIT}\\b[^.]{0,30}?\\b(?:to|into|in)\\s+${UNIT}\\b`, 'i').test(t)) return true
  // Multi-step work: two task verbs, a chained expression, quadratics,
  // simultaneous equations, compound interest, awkward powers.
  const tasks = (t.match(/\b(?:calculate|determine|find|compute|evaluate|solve|work out)\b/gi) || []).length
  if (tasks >= 2) return true
  const operators = (t.match(/[+×÷*^]|\/(?=\d)|\d\s*-\s*\d/g) || []).length
  const numbers = (t.match(/\d+(?:\.\d+)?/g) || []).length
  if (operators >= 3 && numbers >= 3) return true
  if (/\bsimultaneous equations?\b|\bquadratic (?:equation|formula)\b/i.test(t)) return true
  if (/[xyz]\s*\^\s*2\s*[+\-][^=]{0,30}=/i.test(t)) return true
  if (/\bcompound interest\b/i.test(t)) return true
  if (/\d+(?:\.\d+)?\s*\^\s*\{?\s*-\d/.test(t)) return true
  if (/\d+\.\d+\s*\^\s*\{?\s*\d/.test(t)) return true
  if (/\^\s*\{?\s*\d{2,}\b/.test(t)) return true
  return false
}

export function classifyTier({ academic = false, strongAcademic = false, mode = '', tool = 'chat', hasFiles = false, hasPdf = false, text = '', lightMsg = false, selfMsg = false } = {}) {
  if (lightMsg || selfMsg) return 1
  if (hasPdf) return 3 // only Gemini reads PDFs
  if (tool === 'verify') return 3
  if (academic && strongAcademic) return 3
  if (academic) return 2
  // M6: tricky short calculative work (sin 37°, ln 5, integrate x^2) joins
  // tier 2 even with fewer than two numbers. Never tier 3: the reserve
  // Gemini Flash pool is not spent first on a short question.
  if (isTrickyCalculative({ text, mode, tool })) return 2
  const numbers = (String(text).match(/\d+(?:\.\d+)?/g) || []).length
  if (mode === 'calculative' && (numbers >= 2 || hasFiles)) return 2
  if (hasFiles) return 2
  if (['notes', 'pastq', 'project', 'research', 'writer', 'slides', 'format', 'revise', 'code', 'graph'].includes(tool)) return 2
  return 1
}

// Preference order of attempt "slots" per tier. generate.js builds one
// attempt per slot that is configured; unknown slots are ignored, and any
// built attempt not listed keeps its place at the end, so adding a provider
// can never silently drop it from the chain.
export const TIER_ORDER = {
  1: ['gemini-lite', 'cloudflare-small', 'groq-small', 'groq-qwen', 'mistral', 'cloudflare', 'openrouter', 'groq-strong', 'gemini-flash'],
  2: ['groq-strong', 'groq-qwen', 'cloudflare', 'openrouter', 'mistral', 'gemini-lite', 'cloudflare-small', 'groq-small', 'gemini-flash'],
  3: ['gemini-flash', 'gemini-lite', 'groq-strong', 'groq-qwen', 'cloudflare', 'openrouter', 'mistral', 'groq-small', 'cloudflare-small'],
  // Photo questions: vision-capable slots only (generate.js builds those).
  'vision-1': ['gemini-lite', 'cloudflare-vision', 'groq-vision', 'mistral-vision', 'openrouter-vision', 'gemini-flash'],
  'vision-2': ['gemini-lite', 'groq-vision', 'cloudflare-vision', 'mistral-vision', 'openrouter-vision', 'gemini-flash'],
  'vision-3': ['gemini-flash', 'gemini-lite', 'groq-vision', 'cloudflare-vision', 'mistral-vision', 'openrouter-vision'],
}

export function orderAttemptsByTier(attempts, tierKey) {
  const order = TIER_ORDER[tierKey] || TIER_ORDER[2]
  const rank = (a) => {
    const i = order.indexOf(a.slot)
    return i === -1 ? order.length + 1 : i
  }
  return [...attempts].sort((a, b) => rank(a) - rank(b))
}

// Which slot a configured provider entry belongs to. Model-name based so env
// overrides keep working; unknown models fall back to their family slot.
export function slotForProvider(provider, { vision = false } = {}) {
  const name = provider?.name || ''
  const model = String(provider?.model || '')
  if (vision) return `${name}-vision`
  if (name === 'groq') {
    if (/120b/.test(model)) return 'groq-strong'
    if (/qwen/i.test(model)) return 'groq-qwen'
    return 'groq-small'
  }
  if (name === 'cloudflare') return /120b|70b/i.test(model) ? 'cloudflare' : 'cloudflare-small'
  return name
}

export function slotForGeminiModel(model) {
  return /lite/i.test(String(model || '')) ? 'gemini-lite' : 'gemini-flash'
}

// M5: an answer is "fallback-served" when a later attempt answered after the
// first-choice pool could not. Instant replies are not fallbacks.
export function isFallbackServed(attempts, servedBy) {
  if (!servedBy || servedBy === 'instant') return false
  const first = (attempts || []).find((a) => a.label !== 'instant')
  return !!first && first.label !== servedBy.replace(/:last-resort$/, '')
}
