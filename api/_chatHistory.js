// What the AI gets to see of the current chat: every message, plus the photos and PDFs
// attached earlier in it.
//
// Speed comes first:
//  - HISTORY_CHARS (Vercel) caps the chat text sent in full, about 4 characters per token. A longer
//    chat keeps the first exchange and the newest messages in full, and the middle is boiled down
//    to its key details right here in code (no extra AI call, so no waiting).
//  - Earlier photos and PDFs are only downloaded again when the message seems to be about them.
const HISTORY_CHARS = Math.max(20000, Number(process.env.HISTORY_CHARS) || 30000)
const DIGEST_CHARS = 8000
const MAX_OLD_FILES = 4
const MAX_OLD_BYTES = 6 * 1024 * 1024
const FILE_WAIT_MS = 1500
// Words that clearly point at a photo or file. Everyday words such as page, table, figure or
// diagram are left out on purpose: they are common in normal questions and would make the app
// download old files for nothing.
const POINTS_AT_FILE = /\b(photo|picture|pic|image|screenshot|snap|file|pdf|attach\w*|upload\w*|handwrit\w*|(first|second|third|last|previous|earlier|other) (one|photo|picture|image|file|question|problem))\b/i
// "Do question 2" usually means a question on an earlier photo, but when the message brings a new
// file of its own, that file is what it is about.
const POINTS_AT_NUMBER = /\b(question|qn?|no\.?|number|problem)\s*\d+[a-z]?\b/i

export function needsEarlierFiles(message, hasNewFiles = false) {
  const text = String(message || '')
  return POINTS_AT_FILE.test(text) || (!hasNewFiles && POINTS_AT_NUMBER.test(text))
}
const LINK = /!?\[[^\]]*\]\((https?:\/\/[^)\s]+)\)/g
const TYPES = { pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' }

// Only files from this app's own storage are ever downloaded by the server.
export function isOwnFile(url, base = process.env.VITE_SUPABASE_URL) {
  try {
    const prefix = String(base || '').replace(/\/+$/, '') + '/storage/v1/object/sign/assignment-images/'
    return !!base && new URL(url).href.startsWith(prefix)
  } catch (e) {
    return false
  }
}

export function fitHistory(history, budget = HISTORY_CHARS) {
  if (!Array.isArray(history)) return []
  let turns = history
    .filter((t) => t && typeof t.content === 'string' && t.content.trim() && (t.role === 'user' || t.role === 'assistant'))
    .map((t) => {
      const files = []
      const content = t.content
        .replace(/<!--[\s\S]*?-->/g, '')
        .replace(/```(?:diagram|graph|svg)[\s\S]*?```/g, '[Diagram shown to the student]')
        .replace(LINK, (whole, url) => {
          if (!url.includes('/storage/v1/')) return whole
          const mimeType = TYPES[url.split('?')[0].split('.').pop().toLowerCase()]
          if (mimeType && isOwnFile(url)) files.push({ url, mimeType })
          return '[Attached file]'
        })
        .trim()
      return { role: t.role, content: content || t.content, files }
    })

  const total = turns.reduce((n, t) => n + t.content.length, 0)
  if (total > budget && turns.length > 6) {
    const head = turns.slice(0, 2)
    let room = budget - DIGEST_CHARS - head.reduce((n, t) => n + t.content.length, 0)
    let start = turns.length
    while (start > 2) {
      const len = turns[start - 1].content.length
      if (turns.length - start >= 4 && len > room) break
      room -= len
      start--
    }
    const middle = turns.slice(2, start)
    if (middle.length) {
      const digest = {
        role: 'user',
        content: '[Key details from the middle of this long chat, shortened by the app. Not a new question.]\n' + keyDetails(middle),
        files: middle.flatMap((t) => t.files),
      }
      turns = [...head, digest, ...turns.slice(start)]
    }
  }

  // The AI expects the two sides to take turns.
  const out = []
  for (const t of turns) {
    const last = out[out.length - 1]
    if (last && last.role === t.role) {
      last.content += '\n\n' + t.content
      last.files.push(...t.files)
    } else out.push({ ...t, files: [...t.files] })
  }
  while (out.length && out[0].role !== 'user') out.shift()
  return out
}

// The student's questions, and the results and headings of the answers.
function keyDetails(turns) {
  const clip = (x, n) => {
    const t = x.replace(/\s+/g, ' ').trim()
    return t.length > n ? t.slice(0, n).trimEnd() + '...' : t
  }
  const lines = turns.map((t) => {
    if (t.role === 'user') return '- Student: ' + clip(t.content, 300)
    const results = t.content.split('\n').filter((l) => /\\boxed|final answer|^#{1,3} /i.test(l) && !/^#+\s*(step \d+|final answer)/i.test(l))
    return '- RADIUS: ' + clip(results.length ? results.join(' ') : t.content, 300)
  })
  // Over the limit: thin out evenly, so every part of the chat stays represented.
  let kept = lines
  while (kept.join('\n').length > DIGEST_CHARS && kept.length > 2) kept = kept.filter((_, i) => i % 4 !== 2)
  return kept.join('\n').slice(0, DIGEST_CHARS)
}

// The backup providers accept much less text than Gemini, and their free
// tiers are token-bound (Groq free: ~8K tokens/minute/model), so the whole
// backup payload is capped near 16K chars (~4K tokens) including the lean
// system prompt. The newest turns matter most; the first turns keep context.
export function trimForBackup(messages, budget = 16000) {
  const len = (m) => (typeof m.content === 'string' ? m.content.length : 0)
  if (messages.reduce((n, m) => n + len(m), 0) <= budget || messages.length <= 9) return messages
  return [...messages.slice(0, 3), ...messages.slice(-5)]
}

// Downloads the files attached earlier in the chat and puts each back beside its own message.
// The first ones in the chat and the newest ones win when there are too many.
export async function attachEarlierFiles(turns, contents, slots = MAX_OLD_FILES) {
  const all = turns.flatMap((t, i) => t.files.map((f) => ({ ...f, i })))
  const room = Math.max(0, Math.min(MAX_OLD_FILES, slots))
  if (!all.length || !room) return 0
  const head = all.slice(0, Math.min(3, room))
  const rest = all.slice(head.length)
  const picked = [...head, ...rest.slice(Math.max(0, rest.length - (room - head.length)))]
  const loaded = await Promise.all(
    picked.map(async (f) => {
      try {
        const res = await fetch(f.url, { signal: AbortSignal.timeout(FILE_WAIT_MS) })
        if (!res.ok) return null
        return { ...f, data: Buffer.from(await res.arrayBuffer()) }
      } catch (e) {
        return null
      }
    })
  )
  let bytes = 0
  let added = 0
  for (const f of loaded) {
    if (!f || bytes + f.data.length > MAX_OLD_BYTES) continue
    bytes += f.data.length
    added++
    contents[f.i].parts.push({ inline_data: { mime_type: f.mimeType, data: f.data.toString('base64') } })
  }
  return added
}
