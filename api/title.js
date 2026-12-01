// Writes a short, clear chat name from the student's first message.
//
// It runs beside the main reply (the app does not wait for it) and it does not use up any of
// the student's hourly requests. If anything goes wrong it answers with an empty title and the
// app simply keeps the quick name it already made on the device, so a chat is never left unnamed.
import { createClient } from '@supabase/supabase-js'
import { getUserFromToken } from './_auth.js'

const supabaseAuth = createClient(process.env.VITE_SUPABASE_URL, process.env.VITE_SUPABASE_ANON_KEY)
const GEMINI_MODEL = process.env.TITLE_MODEL || 'gemini-3.5-flash-lite'
const GROQ_MODEL = process.env.TITLE_GROQ_MODEL || 'llama-3.1-8b-instant'

function buildPrompt(text, { tool, mode, subject }) {
  const where = [subject ? `Subject: ${subject}.` : '', tool && tool !== 'chat' ? `The student is using the "${tool}" tool.` : '', mode === 'calculative' ? 'It is a calculation question.' : ''].filter(Boolean).join(' ')
  return (
    'Write a short title for a student chat that starts with the message below.\n' +
    'Rules: 2 to 6 words, at most 40 characters. Name the topic, not the instruction: do not start with Explain, Solve, Find, Help, Question, Calculate or Draw. ' +
    'No quotes, no full stop, no emoji, no greeting, no dashes. Use the same language as the message. Keep important numbers or equations only if they are the topic. ' +
    'Reply with the title only.\n' +
    (where ? where + '\n' : '') +
    'Message:\n' + text
  )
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
    const generationConfig = { temperature: 0.2, maxOutputTokens: 200 }
    if (withThinking) generationConfig.thinkingConfig = { thinkingLevel: 'low' }
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${key}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig }),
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
    body: JSON.stringify({ model: GROQ_MODEL, temperature: 0.2, max_tokens: 40, messages: [{ role: 'user', content: prompt }] }),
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
    const prompt = buildPrompt(text, { tool: String(body.tool || ''), mode: String(body.mode || ''), subject: String(body.subject || '').slice(0, 60) })
    const ac = new AbortController()
    const timer = setTimeout(() => ac.abort(), 7000)
    let title = ''
    try {
      title = cleanTitle(await viaGemini(prompt, ac.signal).catch(() => ''))
      if (!title) title = cleanTitle(await viaGroq(prompt, ac.signal).catch(() => ''))
    } finally {
      clearTimeout(timer)
    }
    return res.status(200).json({ title })
  } catch (e) {
    return res.status(200).json({ title: '' })
  }
}
