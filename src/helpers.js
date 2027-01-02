import { fixText } from './textFix.js'
import { normalizeDrawings, stripDiagrams } from './DiagramBlock.jsx'
import { tidyStreaming } from './streamClean.js'
import { stripReplyTag } from './replyTag.js'
import { stripCitationMarkers } from './citationMarkers.js'
import { readPptxTextMarkers, renderPptxContext, stripPptxTextMarkers } from './pptxText.js'
import { looksLikeStorageTarget, parseStorageTarget } from './storageRefs.js'

// While a reply is streaming in, hide the hidden type tag at the start and the
// Study Pack JSON block at the end so the student never sees them flash by.
export function cleanStreamText(raw, live = false) {
  let t = stripReplyTag(raw)
  if (/^\s*\[[A-Za-z:]*$/.test(t)) return ''
  const idx = t.indexOf('<study_data>')
  if (idx !== -1) t = t.slice(0, idx)
  else t = t.replace(/<[a-z_]{0,11}$/, '')
  // Live preview only: hide drawing code and unfinished formulas until the checked reply replaces it.
  if (live) t = tidyStreaming(t)
  // Drop an announcing line right before a drawing ("Here is the diagram:"): the drawing speaks for itself.
  t = t.replace(/^[ \t]*Here (?:is|are)\b[^\n]{0,90}:[ \t]*\n+(?=```(?:diagram|graph))/gim, '')
  return t.trim() ? t : ''
}

// Study Pack replies carry their flashcards/quiz as a hidden marker at the end
// of the message text. It is stripped before display, copy, share and before
// the history is sent back to the model.
const STUDY_RE = /\n*<!--STUDY:([\s\S]*?)-->/

const SRC_RE = /\n*<!--SRC:([\s\S]*?)-->/

// Explain and Show solution replies are saved with a small leading marker so
// they show as labelled cards, also after the chat is reopened.
const KIND_RE = /^\s*<!--KIND:(\w+)-->\n?/

// Saved (hidden) when the student presses Stop before any text arrived, so the
// server knows not to finish and announce that answer in the background.
export const STOP_MARKER = '<!--STOPPED-->'

export const visibleRows = (rows) => (rows || []).filter((m) => m.content !== STOP_MARKER)

// Turns a thrown error into words a student can act on. Browsers throw a bare
// "TypeError: Failed to fetch" for any connection problem; showing that raw
// helps nobody, so network-style failures become a plain reconnect message.
// Messages from our own server already say what to do, so they pass through.
export function userFacingError(err, fallback = 'Connection problem. Check your internet connection and tap Retry.') {
  const msg = (err && typeof err.message === 'string' ? err.message : String(err || '')).trim()
  if (!msg) return fallback
  if ((typeof TypeError !== 'undefined' && err instanceof TypeError) || /^typeerror:/i.test(msg) || /failed to fetch|load failed|network/i.test(msg)) return fallback
  return msg
}

// Answers saved before 2027-01-02 may carry a footer/banner announcing that
// a backup model answered. Which pool served an answer is internal, so strip
// those lines on display, copy and history (stored text is left untouched).
export function stripFallbackNotes(text) {
  return String(text || '')
    .replace(/^\*\*Please verify:\*\* the stronger models were busy, so a backup model answered this\. Check the working before you use it\.\s*\n+---\s*\n+/m, '')
    .replace(/\n*_?Answered by a backup model while the main one is busy\. Please verify the key results before using them\._?\s*$/m, '')
}

export function splitStudy(content) {
  let raw = content || ''
  let sources = []
  let kind = null
  const km = raw.match(KIND_RE)
  if (km) {
    kind = km[1]
    raw = raw.replace(KIND_RE, '')
  }
  const sm = raw.match(SRC_RE)
  if (sm) {
    try { sources = JSON.parse(decodeURIComponent(sm[1])) } catch (e) { sources = [] }
    raw = raw.replace(SRC_RE, '')
  }
  // Replies saved before the tag was cleaned properly.
  raw = stripFallbackNotes(stripReplyTag(raw))
  // Answers stored before citation markers were banned still carry [5],
  // [3, 4] etc. in the prose. A Sources marker proves search was used, so
  // strip them for display, copy and history. Research answers keep theirs:
  // their markers reference the numbered source list in the answer itself.
  if (sources.length && !/##\s*(Key Findings|Credible Sources)/i.test(raw)) {
    raw = stripCitationMarkers(raw)
  }
  const m = raw.match(STUDY_RE)
  if (!m) return { text: fixText(normalizeDrawings(raw.trim())), deck: null, sources, kind }
  let deck = null
  try { deck = JSON.parse(decodeURIComponent(m[1])) } catch (e) { deck = null }
  return { text: fixText(normalizeDrawings(raw.replace(STUDY_RE, '').trim())), deck, sources, kind }
}

// Turns the on-screen messages into the history sent to the model. Hidden
// markers are removed, and two messages in a row from the same side (for
// example an Explain card after a reply) are joined so turns always alternate.
export function buildHistory(msgs) {
  const out = []
  for (const m of msgs || []) {
    const content = splitStudy(m.content).text
    const pptxContext = renderPptxContext(readPptxTextMarkers(m.content))
    const text = `${stripDiagrams(stripPptxTextMarkers(content), '[Diagram shown to the student]')}${pptxContext}`.trim()
    if (!text) continue
    const last = out[out.length - 1]
    if (last && last.role === m.role) last.content += '\n\n' + text
    else out.push({ role: m.role, content: text })
  }
  return out
}

// Pulls the attached images/PDFs back out of a saved user message so a
// regenerated answer can read them again. Returns storage paths (audit H3):
// both the stored radius-file: reference and a legacy signed URL parse to
// the same path, and the server checks the path is in the caller's folder.
export function extractFilesFromContent(content) {
  const files = []
  const re = /(!?)\[[^\]]*\]\(([^)\s]+)\)/g
  let m
  while ((m = re.exec(content || '')) !== null) {
    const target = m[2]
    if (!looksLikeStorageTarget(target)) continue
    const path = parseStorageTarget(target)
    if (!path) continue
    const lower = path.toLowerCase()
    let mimeType = null
    if (lower.endsWith('.pdf')) mimeType = 'application/pdf'
    else if (/\.jpe?g$/.test(lower)) mimeType = 'image/jpeg'
    else if (lower.endsWith('.png')) mimeType = 'image/png'
    else if (lower.endsWith('.webp')) mimeType = 'image/webp'
    else if (m[1] === '!') mimeType = 'image/jpeg'
    if (mimeType) files.push({ path, mimeType })
  }
  return files.slice(0, 15)
}

// The student's own words from a saved user message: no quoted reply block
// and no attachment links.
export function stripAttachmentMarkdown(content) {
  return (content || '')
    .replace(/^(?:>.*\n)+\n*/, '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[[\u{1F4C4}\u{1F4CA}] [^\]]*\]\([^)]*\)/gu, '')
    .replace(/<!--RADIUS_PPTX:[\s\S]*?-->/g, '')
    .trim()
}

export function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result.split(',')[1])
    reader.onerror = reject
    reader.readAsDataURL(file)
  })
}

export function compressImage(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = (e) => {
      const img = new Image()
      img.onload = () => {
        const maxDim = 1600
        let { width, height } = img
        if (width > maxDim || height > maxDim) {
          if (width > height) {
            height = Math.round((height * maxDim) / width)
            width = maxDim
          } else {
            width = Math.round((width * maxDim) / height)
            height = maxDim
          }
        }
        const canvas = document.createElement('canvas')
        canvas.width = width
        canvas.height = height
        const ctx = canvas.getContext('2d')
        ctx.drawImage(img, 0, 0, width, height)
        const dataUrl = canvas.toDataURL('image/jpeg', 0.82)
        const base64 = dataUrl.split(',')[1]
        resolve({ base64, mimeType: 'image/jpeg', preview: dataUrl })
      }
      img.onerror = reject
      img.src = e.target.result
    }
    reader.onerror = reject
    reader.readAsDataURL(file)
  })
}

// ---- Project mode ---------------------------------------------------------------
export function fileIsStale(f) {
  return (f.status === 'pending' || f.status === 'processing') && Date.now() - new Date(f.created_at).getTime() > 4 * 60 * 1000
}

// ---- Notifications (Settings card) ------------------------------------------------
export function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4)
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/')
  const raw = atob(base64)
  const out = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i)
  return out
}

// Short, readable chat names made from the question itself (no extra request, so no delay):
// greetings, "please solve", "Question 1:" and similar are dropped, the first clause is kept,
// and Graph / Study pack / Past Qs chats get a short label in front.
const TITLE_LEADS = [
  /^(?:hi|hello|hey|good (?:morning|afternoon|evening))\b[\s,!.:;-]*(?:claude|radius|there|assistant)?[\s,!.:;-]*/i,
  /^(?:please|pls|kindly|can you|could you|would you|will you|i (?:want|need|would like|'d like) (?:you )?to|help me(?: to)?|i need help (?:with|on)|i want to know)\b[\s,:;-]*/i,
  /^(?:question|q|problem|exercise|task)\s*\d+[a-z]?\s*[:.)-]*\s*/i,
  /^\(?\d+[a-z]?[.):]\s+/,
  /^(?:solve|answer|attempt|find|calculate|compute|determine|work out|evaluate|explain|describe|define|tell me about|give me|show me|write|what (?:is|are|was|were)|what's)\b[\s,:;-]*/i,
  /^(?:with|using|by)\s+(?:the\s+)?(?:aid|help)\s+of\s+(?:an?|the)?\s*(?:[\w-]+\s+){0,4}?(?:diagram|figure|sketch|graph|drawing)s?\b[\s,:;-]*/i,
  /^(?:the following|following|(?:this|these|my)\s+(?:question|questions|problem|problems|assignment))\b[\s,:;-]*/i,
]
const TITLE_STOP = /\s+(?:the|of|and|to|a|an|in|on|by|for|with|at|is|are|from|that|which)$/i
const TITLE_TOOLS = { graph: 'Graph', notes: 'Study pack', pastq: 'Past Qs', cite: 'Citation', plan: 'Plan' }

export function smartTitle(text, opts = {}) {
  let t = String(text || '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/\\frac\s*\{([^}]*)\}\s*\{([^}]*)\}/g, '$1/$2')
    .replace(/\\[a-zA-Z]+/g, ' ')
    .replace(/[$*_`#>]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (!t) return ''
  for (let pass = 0; pass < 5; pass++) {
    const before = t
    for (const re of TITLE_LEADS) t = t.replace(re, '')
    if (t === before) break
  }
  const prefix = TITLE_TOOLS[opts.tool] || ''
  const limit = prefix ? 38 : 46
  let seg = (t.split(/[.?!;:]\s/).find((x) => x.trim().length > 3) || t).trim()
  if (seg.length > limit) {
    // Prefer to stop at a natural break (a comma, or a word such as "from" / "and"), otherwise at a word boundary.
    const brk = /,\s|\s(?:from|and|then|where|given|if|using)\s/g
    let cut = -1
    for (let m = brk.exec(seg); m; m = brk.exec(seg)) {
      if (m.index >= 16 && m.index <= limit) { cut = m.index; break }
    }
    if (cut > 0) seg = seg.slice(0, cut)
    else {
      seg = seg.slice(0, limit + 1)
      const sp = seg.lastIndexOf(' ')
      seg = sp > 14 ? seg.slice(0, sp) : seg.slice(0, limit)
    }
  }
  seg = seg.replace(/[\s,:;.?!=+*/^<>-]+$/, '')
  for (let i = 0; i < 3 && TITLE_STOP.test(seg); i++) seg = seg.replace(TITLE_STOP, '')
  if (seg.length < 3) seg = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 40)
  if (!seg) return ''
  seg = seg.charAt(0).toUpperCase() + seg.slice(1)
  if (prefix && !seg.toLowerCase().startsWith(prefix.toLowerCase())) return `${prefix}: ${seg}`
  return seg
}
