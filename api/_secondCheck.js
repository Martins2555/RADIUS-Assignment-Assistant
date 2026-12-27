// How study calculations are solved, and the independent second check.

export const SOLVE_RULES = `HOW TO SOLVE CALCULATION QUESTIONS (follow this order):
1. List what is given and what is asked. If a figure, dimension, layout or value needed for the answer is missing, say so plainly at the START, then either ask for it or state the exact assumption you are making (name every joint position and connection you assume). Never invent a detail silently.
2. Set up the governing equations, then work out every number with code if you can run code. Never mention code to the student; show the working as normal maths.
3. Before answering, test the results: substitute them back, check force and moment balance or conservation, units, signs and size. If any check fails, find the mistake and redo the work. Never explain a failed check away and never call it confirmed.
4. Draw diagrams only from the checked values. For trusses and other layouts with coordinates use the "structure" diagram.`

const URL_FOR = (model, key) => `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`

async function call({ key, model, parts, code, level, ms }) {
  const res = await fetch(URL_FOR(model, key), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ role: 'user', parts }],
      ...(code ? { tools: [{ code_execution: {} }] } : {}),
      generationConfig: { maxOutputTokens: code ? 8192 : 1000, thinkingConfig: { thinkingLevel: level } },
    }),
    signal: AbortSignal.timeout(ms),
  })
  const data = await res.json().catch(() => null)
  if (!res.ok) throw new Error(`check ${model}: ${res.status}`)
  return (data?.candidates?.[0]?.content?.parts || []).filter((p) => typeof p.text === 'string' && !p.thought).map((p) => p.text).join('')
}

export function needsSecondCheck({ academic, tool, mode, text = '', hasFiles = false, action = null, isContinuation = false, env = {} }) {
  if (env.SECOND_CHECK !== 'on' || !academic || action || isContinuation) return false
  if (!['chat', 'pastq', 'verify', 'project'].includes(tool) || mode !== 'calculative') return false
  return hasFiles || (String(text).match(/\d+(?:\.\d+)?/g) || []).length >= 2
}

// Models tried, in order, for the blind second solve. Strong-but-fast first,
// then the quick lite model as the safety net. Override in Vercel with
// SECOND_CHECK_MODELS if quotas change.
export const DEFAULT_SECOND_CHECK_MODELS = ['gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3.5-flash-lite']

export function secondCheckModels(env = {}) {
  const list = String(env.SECOND_CHECK_MODELS || '').split(',').map((m) => m.trim()).filter(Boolean)
  return list.length ? list : DEFAULT_SECOND_CHECK_MODELS
}

// Solves the question again without seeing the first answer. Start it early so it runs
// alongside the main reply. It resolves to '' if it cannot finish.
export function startBlindSolve({ key, models, question, files = [], ms = 40000 }) {
  const parts = [{ text: `Solve this question independently and carefully, using code for the arithmetic. Check your results by substituting them back. Finish with a short list headed FINAL RESULTS. If something needed is missing, first write ASSUMPTIONS: and what you assumed.\n\n${question}` }, ...files]
  const started = Date.now()
  return (async () => {
    for (const model of models) {
      const left = ms - (Date.now() - started)
      if (left < 3000) break
      try {
        const text = await call({ key, model, parts, code: true, level: 'medium', ms: left })
        if (text.trim()) return text
      } catch (e) { console.error(e.message) }
    }
    return ''
  })()
}

export const NOTES = {
  agree: '**Checked:** a second, independent solution reached the same results.',
  disagree: '**Please verify before using this:** a second, independent solution did not agree.',
  assumptions: '**Check the assumptions:** a second solution read the question differently.',
  none: '**Not double-checked:** the second check could not finish for this answer.',
}

export function noteFor(raw) {
  let v = null
  try { v = JSON.parse(String(raw).match(/\{[\s\S]*\}/)[0]) } catch (e) { return NOTES.none }
  const why = String(v.differences || '').replace(/\s+/g, ' ').slice(0, 300)
  if (v.verdict === 'agree') return NOTES.agree
  if (v.verdict === 'disagree') return `${NOTES.disagree} ${why}`.trim()
  if (v.verdict === 'different_assumptions') return `${NOTES.assumptions} ${why}`.trim()
  return NOTES.none
}

// Compares the two answers and returns the line to add under the reply.
export async function secondCheck({ key, model, blind, reply, ms }) {
  let second = ''
  let timer
  try {
    const started = Date.now()
    second = await Promise.race([blind, new Promise((r) => { timer = setTimeout(() => r(''), Math.max(0, ms - 4000)) })])
    const left = ms - (Date.now() - started)
    if (!second || left < 2000) return NOTES.none
    const prompt = `Compare only the final results and conclusions of two solutions to the same question. Small rounding differences agree. A missing requested result, a different sign, unit or value is a disagreement. Reply with JSON only: {"verdict":"agree"|"disagree"|"different_assumptions"|"unclear","differences":"one short plain sentence naming the values"}\n\nSOLUTION SHOWN TO THE STUDENT:\n${reply.slice(0, 12000)}\n\nSECOND SOLUTION:\n${second.slice(-6000)}`
    return noteFor(await call({ key, model, parts: [{ text: prompt }], code: false, level: 'low', ms: Math.min(8000, left) }))
  } catch (e) {
    console.error('Second check failed:', e?.message)
    return NOTES.none
  } finally {
    clearTimeout(timer)
  }
}
