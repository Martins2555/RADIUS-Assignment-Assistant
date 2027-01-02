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

export function classifyTier({ academic = false, strongAcademic = false, mode = '', tool = 'chat', hasFiles = false, hasPdf = false, text = '', lightMsg = false, selfMsg = false } = {}) {
  if (lightMsg || selfMsg) return 1
  if (hasPdf) return 3 // only Gemini reads PDFs
  if (tool === 'verify') return 3
  if (academic && strongAcademic) return 3
  if (academic) return 2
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

export const FALLBACK_FOOTER = '_Answered by a backup model while the main one is busy. Please verify the key results before using them._'
