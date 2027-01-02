// Pure cross-chat search helpers — 100% offline, no Supabase/network imports.
// Used by Sidebar search (message content search via user-scoped `messages` query)
// and unit-tested directly.

// Escapes PostgREST `ilike` wildcards (`%`, `_`) and escape character (`\`) so a
// student searching "100%" or "a_b" matches those literal characters.
export function escapeIlike(term) {
  return String(term ?? '').replace(/[%_\\]/g, (ch) => '\\' + ch)
}

export function ilikePattern(query) {
  return '%' + escapeIlike(String(query ?? '').trim()) + '%'
}

// Strips hidden RADIUS metadata (`<!--STUDY:...-->`, `<!--SRC:...-->`, `<!--KIND:...-->`,
// `<!--STOPPED-->`), attachment image URLs, and markdown link URLs so a search
// snippet shows the readable words a student expects rather than URLs or JSON.
export function cleanMessageText(content) {
  let text = String(content || '')
  text = text.replace(/<!--[\s\S]*?-->/g, ' ')
  text = text.replace(/<study_data>[\s\S]*$/, ' ')
  text = text.replace(/^\s*\[TYPE:\s*[A-Za-z_]+\s*\]\s*/i, '')
  // Attachment images -> drop URL, keep alt text if any.
  text = text.replace(/!\[([^\]]*)\]\([^)]*\)/g, (m, alt) => (alt ? ' ' + alt + ' ' : ' '))
  // Links like [📄 notes.pdf](radius-file:...) or a legacy signed URL -> "notes.pdf"
  text = text.replace(/\[([^\]]+)\]\([^)]*\)/g, (m, label) => ' ' + label.replace(/^[📄📊]\s*/u, '') + ' ')
  text = text.replace(/[*_`~]+/g, ' ')
  text = text.replace(/\s+/g, ' ')
  return text.trim()
}

// Returns a short readable excerpt centred on the first case-insensitive match
// of `query` (or its first word >= 2 chars). If the query only matched hidden
// metadata inside the raw content, falls back to the opening text of the message.
export function makeSnippet(content, query, radius = 42) {
  const clean = cleanMessageText(content)
  if (!clean) return ''
  const q = String(query || '').trim()
  if (!q) return clean.slice(0, radius * 2) + (clean.length > radius * 2 ? '…' : '')

  const lower = clean.toLowerCase()
  let needle = q.toLowerCase()
  let idx = lower.indexOf(needle)
  if (idx === -1) {
    const firstWord = q.split(/\s+/).find((w) => w.length >= 2) || ''
    if (firstWord) {
      needle = firstWord.toLowerCase()
      idx = lower.indexOf(needle)
    }
  }

  if (idx === -1) {
    const fallbackLen = radius * 2 + 30
    return clean.slice(0, fallbackLen) + (clean.length > fallbackLen ? '…' : '')
  }

  const start = Math.max(0, idx - radius)
  const end = Math.min(clean.length, idx + needle.length + radius)
  const prefix = start > 0 ? '…' : ''
  const suffix = end < clean.length ? '…' : ''
  return prefix + clean.slice(start, end) + suffix
}

// Maps conversation_id -> best (first supplied, so most recent when rows come
// from `.order('created_at', { ascending: false })`) snippet per conversation.
// Expects `rows` already filtered by the search query (as Sidebar's DB query does).
export function snippetsByConversation(rows, query) {
  const out = {}
  if (!Array.isArray(rows)) return out
  for (const row of rows) {
    if (!row || !row.conversation_id) continue
    const cid = row.conversation_id
    if (Object.prototype.hasOwnProperty.call(out, cid)) continue
    const snip = makeSnippet(row.content, query)
    if (snip) out[cid] = snip
  }
  return out
}
