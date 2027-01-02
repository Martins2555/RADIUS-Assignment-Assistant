// How study calculations are solved, and the independent second check.
//
// Phase A (audit H1): the blind second solve and the comparator no longer run
// on Gemini. They used to burn the scarcest free pool (~20 Flash
// requests/day) about 2.2x per hard question, and same-family checking
// shares the main solver's blind spots. Now the blind solve runs on an
// independent provider family (Groq / Cloudflare / OpenRouter / Mistral,
// whichever is configured), the comparator on the cheapest tier, and Gemini
// Flash-Lite is only a late safety net. On disagreement the answer is
// regenerated once with both results fed back, instead of merely annotating.

export const SOLVE_RULES = `HOW TO SOLVE CALCULATION QUESTIONS (follow this order):
1. List what is given and what is asked. If a figure, dimension, layout or value needed for the answer is missing, say so plainly at the START, then either ask for it or state the exact assumption you are making (name every joint position and connection you assume). Never invent a detail silently.
2. Set up the governing equations, then work out every number with code if you can run code. Never mention code to the student; show the working as normal maths.
3. Before answering, test the results: substitute them back, check force and moment balance or conservation, units, signs and size. If any check fails, find the mistake and redo the work. Never explain a failed check away and never call it confirmed.
4. Draw diagrams only from the checked values. For trusses and other layouts with coordinates use the "structure" diagram.`

export function needsSecondCheck({ academic, tool, mode, text = '', hasFiles = false, action = null, isContinuation = false, deterministicVerified = false, env = {} }) {
  if (env.SECOND_CHECK !== 'on' || !academic || action || isContinuation) return false
  // A deterministic solver (truss/heat/ODE) already verified the numbers in
  // code; a second AI solve adds cost, not safety.
  if (deterministicVerified) return false
  if (!['chat', 'pastq', 'verify', 'project'].includes(tool) || mode !== 'calculative') return false
  return hasFiles || (String(text).match(/\d+(?:\.\d+)?/g) || []).length >= 2
}

const cloudflareUrl = (env) =>
  env.CLOUDFLARE_ACCOUNT_ID ? `https://api.cloudflare.com/client/v4/accounts/${env.CLOUDFLARE_ACCOUNT_ID}/ai/v1/chat/completions` : ''

// Blind-solve providers, strongest independent family first. Each entry is
// only used when its key is configured. SECOND_CHECK_PROVIDERS can reorder
// by family name (comma separated); SECOND_CHECK_MODELS is the old Gemini
// override and is honoured only as the Gemini safety-net model list.
export function secondCheckProviders(env = {}, { vision = false } = {}) {
  const all = vision
    ? [
        { name: 'groq', url: 'https://api.groq.com/openai/v1/chat/completions', key: env.GROQ_API_KEY, model: env.GROQ_VISION_MODEL || 'qwen/qwen3.8-27b', vision: true },
        { name: 'cloudflare', url: cloudflareUrl(env), key: env.CLOUDFLARE_API_TOKEN, model: env.CLOUDFLARE_VISION_MODEL || '@cf/meta/llama-3.2-11b-vision-instruct', vision: true },
        { name: 'mistral', url: 'https://api.mistral.ai/v1/chat/completions', key: env.MISTRAL_API_KEY, model: env.MISTRAL_VISION_MODEL || 'mistral-small-latest', vision: true },
        { name: 'openrouter', url: 'https://openrouter.ai/api/v1/chat/completions', key: env.OPENROUTER_API_KEY, model: env.OPENROUTER_VISION_MODEL || 'google/gemma-4-31b-it:free', vision: true },
      ]
    : [
        { name: 'groq', url: 'https://api.groq.com/openai/v1/chat/completions', key: env.GROQ_API_KEY, model: env.GROQ_MODEL || 'openai/gpt-oss-120b' },
        { name: 'cloudflare', url: cloudflareUrl(env), key: env.CLOUDFLARE_API_TOKEN, model: env.CLOUDFLARE_MODEL || '@cf/openai/gpt-oss-120b' },
        { name: 'openrouter', url: 'https://openrouter.ai/api/v1/chat/completions', key: env.OPENROUTER_API_KEY, model: env.OPENROUTER_MODEL || 'z-ai/glm-5.3:free' },
        { name: 'mistral', url: 'https://api.mistral.ai/v1/chat/completions', key: env.MISTRAL_API_KEY, model: env.MISTRAL_MODEL || 'mistral-small-latest' },
        { name: 'groq', url: 'https://api.groq.com/openai/v1/chat/completions', key: env.GROQ_API_KEY, model: env.GROQ_MODEL_2 || 'qwen/qwen3.8-27b' },
      ]
  const configured = all.filter((p) => p.key && p.url)
  const order = String(env.SECOND_CHECK_PROVIDERS || '').split(',').map((s) => s.trim()).filter(Boolean)
  if (!order.length) return configured
  return [...configured].sort((a, b) => {
    const ia = order.indexOf(a.name)
    const ib = order.indexOf(b.name)
    return (ia === -1 ? order.length + 1 : ia) - (ib === -1 ? order.length + 1 : ib)
  })
}

// Cheapest-tier comparator providers.
export function comparatorProviders(env = {}) {
  return [
    { name: 'groq', url: 'https://api.groq.com/openai/v1/chat/completions', key: env.GROQ_API_KEY, model: env.GROQ_MODEL_3 || 'openai/gpt-oss-20b' },
    { name: 'cloudflare', url: cloudflareUrl(env), key: env.CLOUDFLARE_API_TOKEN, model: env.CLOUDFLARE_SMALL_MODEL || '@cf/zai-org/glm-4.7-flash' },
    { name: 'openrouter', url: 'https://openrouter.ai/api/v1/chat/completions', key: env.OPENROUTER_API_KEY, model: env.OPENROUTER_MODEL || 'z-ai/glm-5.3:free' },
  ].filter((p) => p.key && p.url)
}

// Gemini safety-net models for the check (lite first: it is the only Gemini
// pool with a large free quota). Kept for env compatibility.
export const DEFAULT_SECOND_CHECK_MODELS = ['gemini-3.5-flash-lite']

export function secondCheckModels(env = {}) {
  const list = String(env.SECOND_CHECK_MODELS || '').split(',').map((m) => m.trim()).filter(Boolean)
  return list.length ? list : DEFAULT_SECOND_CHECK_MODELS
}

async function callCompat(provider, messages, { ms, maxTokens = 4096 }) {
  const extra = provider.name === 'groq'
    ? (/qwen/i.test(provider.model) ? { reasoning_effort: 'low', reasoning_format: 'hidden' } : { reasoning_effort: 'low' })
    : {}
  const res = await fetch(provider.url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${provider.key}` },
    body: JSON.stringify({ model: provider.model, messages, max_tokens: maxTokens, ...extra }),
    signal: AbortSignal.timeout(ms),
  })
  const data = await res.json().catch(() => null)
  if (!res.ok) throw new Error(`check ${provider.name}:${provider.model}: ${res.status}`)
  return String(data?.choices?.[0]?.message?.content || '')
}

async function callGeminiLite({ key, model, parts, ms, maxTokens = 4096 }) {
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ role: 'user', parts }],
      generationConfig: { maxOutputTokens: maxTokens, thinkingConfig: { thinkingLevel: 'low' } },
    }),
    signal: AbortSignal.timeout(ms),
  })
  const data = await res.json().catch(() => null)
  if (!res.ok) throw new Error(`check ${model}: ${res.status}`)
  return (data?.candidates?.[0]?.content?.parts || []).filter((p) => typeof p.text === 'string' && !p.thought).map((p) => p.text).join('')
}

const BLIND_PROMPT = (question) =>
  `Solve this question independently and carefully. Work every number step by step and check your results by substituting them back. Finish with a short list headed FINAL RESULTS. If something needed is missing, first write ASSUMPTIONS: and what you assumed.\n\n${question}`

// Solves the question again without seeing the first answer. Start it early
// so it runs alongside the main reply. Resolves to { text, provider } with
// text '' if it cannot finish. `mainFamily` lets the caller keep the check
// on a different provider family from the likely main solver.
export function startBlindSolve({ env = {}, question, files = [], ms = 40000, mainFamily = '' }) {
  const images = (files || []).filter((f) => f?.inline_data && /^image\//i.test(f.inline_data.mime_type || ''))
  const vision = images.length > 0 && images.length === (files || []).length
  let providers = secondCheckProviders(env, { vision })
  if (mainFamily) {
    const other = providers.filter((p) => p.name !== mainFamily)
    if (other.length) providers = [...other, ...providers.filter((p) => p.name === mainFamily)]
  }
  const started = Date.now()
  return (async () => {
    for (const provider of providers) {
      const left = ms - (Date.now() - started)
      if (left < 3000) break
      try {
        const content = vision
          ? [{ type: 'text', text: BLIND_PROMPT(question) }, ...images.slice(0, 3).map((f) => ({ type: 'image_url', image_url: { url: `data:${f.inline_data.mime_type};base64,${f.inline_data.data}` } }))]
          : BLIND_PROMPT(question)
        const text = await callCompat(provider, [{ role: 'user', content }], { ms: left, maxTokens: 6144 })
        if (text.trim()) return { text, provider: `${provider.name}:${provider.model}` }
      } catch (e) { console.error(e.message) }
    }
    // Safety net only: Gemini Flash-Lite (never the scarce Flash pool).
    if (env.GEMINI_API_KEY) {
      for (const model of secondCheckModels(env)) {
        const left = ms - (Date.now() - started)
        if (left < 3000) break
        try {
          const text = await callGeminiLite({ key: env.GEMINI_API_KEY, model, parts: [{ text: BLIND_PROMPT(question) }, ...(files || [])], ms: left, maxTokens: 6144 })
          if (text.trim()) return { text, provider: `gemini:${model}` }
        } catch (e) { console.error(e.message) }
      }
    }
    return { text: '', provider: null }
  })()
}

export const NOTES = {
  agree: '**Checked:** a second, independent solution reached the same results.',
  disagree: '**Please verify before using this:** a second, independent solution did not agree.',
  assumptions: '**Check the assumptions:** a second solution read the question differently.',
  none: '**Not double-checked:** the second check could not finish for this answer.',
}

export function verdictFor(raw) {
  let v = null
  try { v = JSON.parse(String(raw).match(/\{[\s\S]*\}/)[0]) } catch (e) { return { verdict: 'unclear', differences: '' } }
  return { verdict: v.verdict || 'unclear', differences: String(v.differences || '').replace(/\s+/g, ' ').slice(0, 300) }
}

export function noteFor(raw) {
  const { verdict, differences } = verdictFor(raw)
  if (verdict === 'agree') return NOTES.agree
  if (verdict === 'disagree') return `${NOTES.disagree} ${differences}`.trim()
  if (verdict === 'different_assumptions') return `${NOTES.assumptions} ${differences}`.trim()
  return NOTES.none
}

// Compares the two answers. Returns { note, verdict, blindText, provider }.
export async function secondCheckDetailed({ env = {}, blind, reply, ms }) {
  let timer
  try {
    const started = Date.now()
    const blindResult = await Promise.race([
      Promise.resolve(blind).then((b) => (typeof b === 'string' ? { text: b, provider: null } : b || { text: '', provider: null })),
      new Promise((r) => { timer = setTimeout(() => r({ text: '', provider: null }), Math.max(0, ms - 4000)) }),
    ])
    const second = blindResult.text || ''
    const left = ms - (Date.now() - started)
    if (!second || left < 2000) return { note: NOTES.none, verdict: 'none', blindText: second, provider: blindResult.provider }
    const prompt = `Compare only the final results and conclusions of two solutions to the same question. Small rounding differences agree. A missing requested result, a different sign, unit or value is a disagreement. Reply with JSON only: {"verdict":"agree"|"disagree"|"different_assumptions"|"unclear","differences":"one short plain sentence naming the values"}\n\nSOLUTION SHOWN TO THE STUDENT:\n${reply.slice(0, 12000)}\n\nSECOND SOLUTION:\n${second.slice(-6000)}`
    let raw = ''
    for (const provider of comparatorProviders(env)) {
      const budget = ms - (Date.now() - started)
      if (budget < 1500) break
      try {
        raw = await callCompat(provider, [{ role: 'user', content: prompt }], { ms: Math.min(8000, budget), maxTokens: 600 })
        if (raw.trim()) break
      } catch (e) { console.error(e.message) }
    }
    if (!raw && env.GEMINI_API_KEY) {
      const budget = ms - (Date.now() - started)
      if (budget >= 1500) {
        raw = await callGeminiLite({ key: env.GEMINI_API_KEY, model: secondCheckModels(env)[0], parts: [{ text: prompt }], ms: Math.min(8000, budget), maxTokens: 600 }).catch(() => '')
      }
    }
    if (!raw) return { note: NOTES.none, verdict: 'none', blindText: second, provider: blindResult.provider }
    const { verdict } = verdictFor(raw)
    return { note: noteFor(raw), verdict, blindText: second, provider: blindResult.provider }
  } catch (e) {
    console.error('Second check failed:', e?.message)
    return { note: NOTES.none, verdict: 'none', blindText: '', provider: null }
  } finally {
    clearTimeout(timer)
  }
}

// Back-compatible wrapper returning just the note line.
export async function secondCheck({ env = {}, blind, reply, ms }) {
  const { note } = await secondCheckDetailed({ env, blind, reply, ms })
  return note
}

// One regeneration after a disagreement: both results are fed back and the
// model must resolve which is right, showing the corrected working. Returns
// '' when it cannot finish in time, so the caller keeps the original answer
// plus its warning.
export async function regenerateOnDisagreement({ env = {}, question, reply, blindText, differences = '', systemInstruction = '', ms = 20000 }) {
  const prompt = `Two independent solutions to the student's question disagreed${differences ? ` (${differences})` : ''}. Re-solve the question from scratch, work every number carefully, substitute your results back to check them, and give the corrected final answer. Do not mention that there were two solutions or any checking process.\n\nQUESTION:\n${String(question || '').slice(0, 6000)}\n\nFIRST SOLUTION (may be wrong):\n${String(reply || '').slice(0, 8000)}\n\nSECOND SOLUTION (may be wrong):\n${String(blindText || '').slice(-6000)}`
  const messages = [
    ...(systemInstruction ? [{ role: 'system', content: systemInstruction }] : []),
    { role: 'user', content: prompt },
  ]
  const started = Date.now()
  for (const provider of secondCheckProviders(env)) {
    const left = ms - (Date.now() - started)
    if (left < 4000) break
    try {
      const text = await callCompat(provider, messages, { ms: left, maxTokens: 6144 })
      if (text.trim().length > 80) return text
    } catch (e) { console.error(e.message) }
  }
  return ''
}
