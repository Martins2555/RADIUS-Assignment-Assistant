import { createServerClient as createClient } from './_supabase.js'
import { sideLimitOk } from './_sideLimit.js'
import { resolvePlan } from './_plan.js'
import { polishResponse } from './_responseStyle.js'

// Project mode without uploads: the student gives a topic and RADIUS writes
// study notes for it, stored as a normal "ready" file of the project. Every
// summary, quiz and question in Project mode then works from those notes.

const supabaseAuth = createClient(process.env.VITE_SUPABASE_URL, process.env.VITE_SUPABASE_ANON_KEY)

const GEMINI_MODELS = (process.env.GEMINI_MODELS_ORDER || 'gemini-3.5-flash-lite,gemini-3.7-flash')
  .split(',')
  .map((m) => m.trim())
  .filter(Boolean)
const MAX_GENERATED_PER_PROJECT = 6

function notesPrompt(projectName, topic, focus) {
  return `You are writing study notes for a university student who has no notes yet. Project name: "${projectName}". Topic: "${topic}".${focus ? ` The student also wants this covered: "${focus}".` : ''}

Write complete, accurate, exam-ready study notes in markdown, in this order:
## Overview (what the topic is and why it matters, 4 to 6 sentences)
## Key Concepts (each with a clear definition and a short explanation)
## Formulas and Laws (only if the topic has them; each in LaTeX with $$ ... $$, with the meaning and units of every symbol)
## Worked Examples (2 or 3 examples with numbers, each solved step by step)
## Common Mistakes (4 to 6 short points)
## Quick Revision Summary (8 to 12 short bullets)

Rules: use only standard, well-established knowledge and never invent sources, statistics, names or dates. Write equations in $$ ... $$ blocks on their own lines and symbols inside sentences with single $. Never use the long dash character. Use plain, simple English. Write confidently and directly: state established facts as facts, with no hedging words ("I think", "maybe", "probably"). Aim for about 1800 to 2500 words. Output only the notes, with no introduction and no closing remarks.`
}

async function callGemini(model, prompt) {
  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${process.env.GEMINI_API_KEY}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: model.startsWith('gemini-3')
          ? { thinkingConfig: { thinkingLevel: 'low' }, maxOutputTokens: 9000 }
          : { maxOutputTokens: 9000 },
      }),
      signal: AbortSignal.timeout(52000),
    }
  )
  const data = await response.json().catch(() => null)
  if (!response.ok) return { ok: false, status: response.status, detail: data?.error?.message }
  const cand = data?.candidates?.[0]
  const text = (cand?.content?.parts || [])
    .filter((p) => typeof p.text === 'string' && !p.thought)
    .map((p) => p.text)
    .join('')
  if (!text.trim()) return { ok: false, status: 502, detail: 'empty reply' }
  return { ok: true, text, truncated: cand?.finishReason === 'MAX_TOKENS' }
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })

  const authHeader = req.headers.authorization || ''
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null
  if (!token) return res.status(401).json({ error: 'Missing authorization token' })
  if (!process.env.VITE_SUPABASE_URL || !process.env.VITE_SUPABASE_ANON_KEY || !process.env.GEMINI_API_KEY) {
    return res.status(500).json({ error: 'Server misconfiguration' })
  }

  const { data: userData, error: authError } = await supabaseAuth.auth.getUser(token)
  if (authError || !userData?.user) return res.status(401).json({ error: 'Invalid or expired session' })
  try {
    const plan = await resolvePlan(userData.user, token)
    if (plan.plan !== 'plus') return res.status(403).json({ error: 'Project mode is part of RADIUS Plus.', code: 'PLUS_REQUIRED' })
  } catch (e) { return res.status(503).json({ error: 'Could not check your plan. Please retry.' }) }

  const body = req.body || {}
  const projectId = body.projectId
  const topic = typeof body.topic === 'string' ? body.topic.replace(/\s+/g, ' ').trim().slice(0, 120) : ''
  const focus = typeof body.focus === 'string' ? body.focus.replace(/\s+/g, ' ').trim().slice(0, 300) : ''
  if (typeof projectId !== 'string' || !/^[0-9a-f-]{36}$/i.test(projectId)) {
    return res.status(400).json({ error: 'A valid projectId is required' })
  }
  if (topic.length < 2) return res.status(400).json({ error: 'Please type a topic.' })

  // Scoped to the caller's own JWT, so row-level security guarantees the project is theirs.
  const db = createClient(process.env.VITE_SUPABASE_URL, process.env.VITE_SUPABASE_ANON_KEY, {
    global: { headers: { Authorization: `Bearer ${token}` } },
  })

  const { data: project } = await db.from('projects').select('id, name').eq('id', projectId).maybeSingle()
  if (!project) return res.status(404).json({ error: 'Project not found' })

  const { count } = await db
    .from('project_files')
    .select('id', { count: 'exact', head: true })
    .eq('project_id', projectId)
    .like('name', 'Notes:%')
  if ((count || 0) >= MAX_GENERATED_PER_PROJECT) {
    return res.status(429).json({ error: 'This project already has several generated notes. Remove one first, or add your own files.' })
  }
  if (!(await sideLimitOk(db, 'generate'))) {
    return res.status(429).json({ error: 'You have generated a lot of notes this hour. Please wait a bit and try again.' })
  }


  const prompt = notesPrompt(project.name, topic, focus)
  let result = null
  let sawBusy = false
  for (const model of GEMINI_MODELS) {
    for (let attempt = 0; attempt < 2 && !result; attempt++) {
      let r
      try {
        r = await callGemini(model, prompt)
      } catch (e) {
        console.error(`project-generate ${model} threw:`, e?.message)
        break
      }
      if (r.ok) { result = r; break }
      console.error(`project-generate ${model} failed:`, r.status, r.detail)
      if (r.status === 429 || r.status === 503) {
        sawBusy = true
        if (attempt === 0) { await new Promise((resolve) => setTimeout(resolve, 1500)); continue }
      }
      break
    }
    if (result) break
  }
  if (!result) {
    return res.status(502).json({ error: sawBusy ? 'RADIUS is busy right now. Try again in a minute.' : 'Could not write the notes. Please try again.' })
  }

  let text = result.text.trim().replace(/\u2014/g, ',').slice(0, 60000)
  try { text = polishResponse(text) } catch (e) { console.error('Style polish failed:', e?.message) }
  if (text.length < 200) return res.status(502).json({ error: 'The notes came out too short. Please try again.' })
  if (result.truncated) text += '\n\n[Note: these notes were cut short. Generate again with a narrower topic for the rest.]'

  const fileName = `Notes: ${topic}`.slice(0, 80)
  const { error: insertError } = await db.from('project_files').insert({
    project_id: projectId,
    user_id: userData.user.id,
    name: fileName,
    mime_type: 'text/markdown',
    storage_path: null,
    status: 'ready',
    extracted_text: text,
    char_count: text.length,
  })
  if (insertError) {
    console.error('project-generate save failed:', insertError.message)
    return res.status(500).json({ error: 'Could not save the notes.' })
  }
  return res.status(200).json({ ok: true, chars: text.length })
}
