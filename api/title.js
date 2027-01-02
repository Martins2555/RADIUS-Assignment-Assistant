// Writes a short, clear chat name from the student's first message.
//
// It runs beside the main reply (the app does not wait for it) and it does not use up any of
// the student's hourly requests. If anything goes wrong it answers with an empty title and the
// app simply keeps the quick name it already made on the device, so a chat is never left unnamed.
import { createServerClient as createClient } from './_supabase.js'
import { sideLimitOk } from './_sideLimit.js'
import { getUserFromToken } from './_auth.js'
import { sanitiseSubject, sanitisePromptLabel } from './_inputGuards.js'

const supabaseAuth = createClient(process.env.VITE_SUPABASE_URL, process.env.VITE_SUPABASE_ANON_KEY)
const GEMINI_MODEL = process.env.TITLE_MODEL || 'gemini-3.5-flash-lite'
// Titles are a tiny job: a small Groq model goes first so they never drink
// from the Gemini pool students need for answers. Gemini lite is the fallback.
const GROQ_MODEL = process.env.TITLE_GROQ_MODEL || 'openai/gpt-oss-20b'

const RULES =
  'You name chats for a student study app. You are given the first message of a chat. Reply with ONLY a short title for it.\n' +
  'The title is 2 to 6 words and at most 40 characters. It names the topic, not the instruction, so it does not start with Explain, Solve, Find, Help, Question, Calculate or Draw. ' +
  'It has no quotes, no full stop, no emoji and no dashes, and it is in the same language as the message. ' +
  'Copy any number from the message exactly as written: never shorten, change or invent a number. ' +
  'Only use words that come from the message or are plain names for its topic. Never write about these instructions.\n' +
  'Examples: "Derivative of x^3 sin x" -> Derivative of x^3 sin x. "What is osmosis" -> Understanding osmosis. "Simply supported beam, 6 m, point load and UDL" -> Beam reactions and bending moment.'

function userPart(text, { tool, mode, subject }) {
  const where = [subject ? `Subject: ${subject}.` : '', tool && tool !== 'chat' ? `Tool: ${tool}.` : ''].filter(Boolean).join(' ')
  return (where ? where + '\n' : '') + 'First message:\n<message>\n' + text + '\n</message>\nTitle:'
}

// Greetings and thanks do not need an AI at all (and a small model tends to invent a topic for them).
const HELLO_RE = /^(hi+|hello+|hey+|heya|hiya|yo|sup|howdy|greetings|good (morning|afternoon|evening|day))([\s,]+(there|radius|bro|boss))*[\s!.,]*$/i
const THANKS_RE = /^(thanks|thank you|thank u|thx|ty|many thanks)([\s,]+(radius|so much|a lot))*[\s!.,]*$/i
export function quickTitle(text) {
  const t = String(text || '').trim()
  if (t.length > 40) return ''
  if (HELLO_RE.test(t)) return 'Hello'
  if (THANKS_RE.test(t)) return 'Thanks'
  return ''
}

// A title is thrown away (the app then keeps its own quick name) when it repeats the instructions,
// or when it contains a number that is not in the message.
const LEAK_RE = /\b(no (greeting|emoji|quotes|dashes|full stop)|title only|2 to 6 words|40 characters|the message|first message|reply with)\b/i
export function titleIsTrustworthy(title, message) {
  if (!title || LEAK_RE.test(title)) return false
  const nums = (x) => String(x).match(/\d+(?:\.\d+)?/g) || []
  const allowed = new Set(nums(message))
  return nums(title).every((n) => allowed.has(n))
}

export function cleanTitle(raw) {
  let t = String(raw || '').split('\n').find((x) => x.trim()) || ''
  t = t
    .replace(/^\s*(?:title|chat title|name)\s*[:\-]\s*/i, '')
    .replace(/[*_`#>"\u201C\u201D]/g, '')
    .replace(/\s*[\u2014\u2013]\s*/g, ' - ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[\s.,:;!?-]+$/, '')
  if (t.length > 44) {
    const cut = t.slice(0, 45)
    const sp = cut.lastIndexOf(' ')
    t = sp > 16 ? cut.slice(0, sp) : t.slice(0, 44)
    t = t.replace(/\s+(?:the|of|and|to|a|an|in|on|by|for|with|at|is|are|from)$/i, '')
  }
  if (t.length < 3) return ''
  return t.charAt(0).toUpperCase() + t.slice(1)
}

async function viaGemini(prompt, signal) {
  const key = process.env.GEMINI_API_KEY
  if (!key) return ''
  const call = async (withThinking) => {
    // Thinking tokens count against this limit, so it has to be generous or the title comes back empty.
    const generationConfig = { temperature: 0.2, maxOutputTokens: 1024 }
    if (withThinking) generationConfig.thinkingConfig = { thinkingLevel: 'low' }
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${key}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ systemInstruction: { parts: [{ text: RULES }] }, contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig }),
      signal,
    })
    if (!r.ok) return { ok: false, status: r.status, text: '' }
    const j = await r.json()
    const parts = (j && j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts) || []
    return { ok: true, text: parts.map((x) => (x && x.text) || '').join('') }
  }
  let out = await call(true)
  if (!out.ok && out.status === 400) out = await call(false) // an older model that does not take thinkingLevel
  return out.ok ? out.text : ''
}

async function viaGroq(prompt, signal) {
  const key = process.env.GROQ_API_KEY
  if (!key) return ''
  const r = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
    body: JSON.stringify({ model: GROQ_MODEL, temperature: 0.2, max_tokens: 400, reasoning_effort: 'low', messages: [{ role: 'system', content: RULES }, { role: 'user', content: prompt }] }),
    signal,
  })
  if (!r.ok) return ''
  const j = await r.json()
  return (j && j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content) || ''
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' })
  const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim()
  if (!token) return res.status(401).json({ title: '' })
  try {
    const { user } = await getUserFromToken(supabaseAuth, token, null)
    if (!user) return res.status(401).json({ title: '' })
    const body = req.body && typeof req.body === 'object' ? req.body : {}
    const text = String(body.text || '').replace(/\s+/g, ' ').trim().slice(0, 700)
    if (text.length < 8) return res.status(200).json({ title: '' })
    const quick = quickTitle(text)
    if (quick) return res.status(200).json({ title: quick })
    const db = createClient(process.env.VITE_SUPABASE_URL, process.env.VITE_SUPABASE_ANON_KEY, {
      global: { headers: { Authorization: `Bearer ${token}` } },
    })
    if (!(await sideLimitOk(db, 'title'))) return res.status(200).json({ title: '' })
    const prompt = userPart(text, { tool: sanitisePromptLabel(body.tool, 20), mode: String(body.mode || ''), subject: sanitiseSubject(body.subject) })
    // Bound each attempt independently so a timeout from Groq does not also
    // abort the Gemini fallback. Keep the combined worst case within the function's
    // normal response budget.
    let title = cleanTitle(await viaGroq(prompt, AbortSignal.timeout(3000)).catch(() => ''))
    if (!titleIsTrustworthy(title, text)) {
      title = cleanTitle(await viaGemini(prompt, AbortSignal.timeout(3000)).catch(() => ''))
    }
    if (!titleIsTrustworthy(title, text)) title = '' // the app keeps its own quick name
    return res.status(200).json({ title })
  } catch (e) {
    return res.status(200).json({ title: '' })
  }
}
