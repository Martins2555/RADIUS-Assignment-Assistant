// Attachment references stored in messages.content (audit H3).
//
// New messages store only the storage PATH, as a markdown target like
//   ![assignment image](radius-file:<user-id>/1234-abcd.png)
//   [📄 notes.pdf](radius-file:<user-id>/1234-abcd.pdf)
// No signed URL is baked into the database any more. A short-lived signed URL
// (at most one hour) is minted at display/export time, and only for paths in
// the signed-in student's own folder. Messages saved before this change carry
// a 10-year signed URL instead: those are recognised, the path is parsed out,
// and a fresh short-lived URL is minted the same way — the old URL itself is
// never rendered, copied or exported again. A reference to somebody else's
// folder (or another Supabase project) is shown as its label only.

export const STORAGE_BUCKET = 'assignment-images'
export const SIGNED_URL_TTL_SECONDS = 3600 // one hour, never more
const REF_PREFIX = 'radius-file:'
const LEGACY_PATH_PREFIX = `/storage/v1/object/sign/${STORAGE_BUCKET}/`
// Markdown image/link with a single-token target (our refs and signed URLs
// never contain spaces or parentheses).
const MARKDOWN_TARGET_RE = /(!?)\[([^\]]*)\]\(([^)\s]+)\)/g

// A storage path is safe to use when every segment is a plain name: no empty
// segments, no "." / "..", no slashes or backslashes hiding inside a segment
// (including percent-encoded ones, which are decoded before checking).
export function cleanStoragePath(raw) {
  const value = String(raw || '').trim()
  if (!value || value.startsWith('/') || value.includes('\\') || /[?#\s]/.test(value)) return null
  const segments = []
  for (const part of value.split('/')) {
    let segment
    try { segment = decodeURIComponent(part) } catch (e) { return null }
    if (!segment || segment === '.' || segment === '..' || /[/\\\u0000-\u001f]/.test(segment)) return null
    segments.push(segment)
  }
  return segments.length >= 2 ? segments.join('/') : null
}

export function isOwnStoragePath(path, userId) {
  const clean = cleanStoragePath(path)
  return !!clean && !!userId && clean.split('/')[0] === String(userId)
}

// The markdown target stored for a newly uploaded file.
export function makeStorageRef(path) {
  const clean = cleanStoragePath(path)
  if (!clean) return null
  return REF_PREFIX + clean.split('/').map(encodeURIComponent).join('/')
}

// Parses a markdown target into a storage path, or null when the target is
// not one of our attachment references. Accepts the new radius-file: form and
// a legacy signed URL. When supabaseUrl is given, a legacy URL must belong to
// that exact project; without it, any *.supabase.co project is recognised as
// a legacy reference (callers still check folder ownership before signing).
export function parseStorageTarget(target, { supabaseUrl = '' } = {}) {
  const value = String(target || '').trim()
  if (value.startsWith(REF_PREFIX)) return cleanStoragePath(value.slice(REF_PREFIX.length))
  let url
  try { url = new URL(value) } catch (e) { return null }
  if (url.protocol !== 'https:' || url.username || url.password) return null
  if (!url.pathname.startsWith(LEGACY_PATH_PREFIX)) return null
  if (supabaseUrl) {
    let base
    try { base = new URL(supabaseUrl) } catch (e) { return null }
    if (url.origin !== base.origin) return null
  } else if (!(url.hostname === 'supabase.co' || url.hostname.endsWith('.supabase.co'))) {
    return null
  }
  return cleanStoragePath(url.pathname.slice(LEGACY_PATH_PREFIX.length))
}

// True when a target looks like an assignment-images reference at all (even a
// foreign or malformed one), so it can be kept out of renders/exports/history
// instead of being treated as an ordinary web link.
export function looksLikeStorageTarget(target) {
  const value = String(target || '')
  return value.startsWith(REF_PREFIX) || value.includes(LEGACY_PATH_PREFIX)
}

// Every attachment reference in a message: [{ target, path, own }].
// path is null for a foreign/malformed reference; own is true only when the
// path sits in userId's folder.
export function findStorageRefs(content, { userId = '', supabaseUrl = '' } = {}) {
  const refs = []
  const seen = new Set()
  for (const m of String(content || '').matchAll(MARKDOWN_TARGET_RE)) {
    const target = m[3]
    if (!looksLikeStorageTarget(target) || seen.has(target)) continue
    seen.add(target)
    const path = parseStorageTarget(target, { supabaseUrl })
    refs.push({ target, path, own: !!path && isOwnStoragePath(path, userId) })
  }
  return refs
}

function labelFor(isImage, label) {
  const text = String(label || '').trim()
  if (text) return text
  return isImage ? 'assignment image' : 'attached file'
}

// Rewrites attachment references using signedByPath (path -> signed URL).
// References with no signed URL (somebody else's file, a foreign project, or
// signing failed) become their plain label, so a stored reference or an old
// long-lived URL can never reach the screen, clipboard or an export.
// Ordinary links and images are left untouched.
export function replaceStorageRefs(content, signedByPath = new Map(), { supabaseUrl = '' } = {}) {
  return String(content || '').replace(MARKDOWN_TARGET_RE, (whole, bang, label, target) => {
    if (!looksLikeStorageTarget(target)) return whole
    const path = parseStorageTarget(target, { supabaseUrl })
    const signed = path ? signedByPath.get(path) : null
    if (signed) return `${bang}[${label}](${signed})`
    return labelFor(bang === '!', label)
  })
}

// For copy/share/markdown export: labels only, never a path or a signed URL.
export function stripStorageRefs(content, { supabaseUrl = '' } = {}) {
  return replaceStorageRefs(content, new Map(), { supabaseUrl })
}

// Converts legacy signed URLs for the student's own files into stored path
// references (used when an old message is edited and resent, so the 10-year
// URL is not saved again). Foreign/other-folder references become labels.
export function normalizeStorageRefs(content, { userId = '', supabaseUrl = '' } = {}) {
  return String(content || '').replace(MARKDOWN_TARGET_RE, (whole, bang, label, target) => {
    if (!looksLikeStorageTarget(target)) return whole
    const path = parseStorageTarget(target, { supabaseUrl })
    if (path && isOwnStoragePath(path, userId)) return `${bang}[${label}](${makeStorageRef(path)})`
    return labelFor(bang === '!', label)
  })
}

// Signed URLs are cached briefly so re-rendering a chat does not re-sign
// every attachment; entries are dropped well before the URL itself expires.
const signedCache = new Map() // path -> { url, expiresAt }
const CACHE_MS = (SIGNED_URL_TTL_SECONDS - 300) * 1000

export function clearSignedUrlCache() {
  signedCache.clear()
}

// Resolves a message's attachment references to fresh signed URLs (<= 1h),
// signing only paths in the student's own folder. Storage RLS enforces the
// same rule server-side; the folder check here keeps a foreign reference from
// even being sent to the signing endpoint. Never throws: on any failure the
// references fall back to their labels.
export async function resolveStorageRefs(content, { supabase, userId = '', supabaseUrl = '', ttlSeconds = SIGNED_URL_TTL_SECONDS } = {}) {
  const text = String(content || '')
  const refs = findStorageRefs(text, { userId, supabaseUrl })
  if (!refs.length) return text
  const ttl = Math.max(60, Math.min(SIGNED_URL_TTL_SECONDS, Number(ttlSeconds) || SIGNED_URL_TTL_SECONDS))
  const signedByPath = new Map()
  const now = Date.now()
  const wanted = []
  for (const ref of refs) {
    if (!ref.own || signedByPath.has(ref.path)) continue
    const cached = signedCache.get(ref.path)
    if (cached && cached.expiresAt > now) signedByPath.set(ref.path, cached.url)
    else if (!wanted.includes(ref.path)) wanted.push(ref.path)
  }
  if (wanted.length && supabase?.storage?.from) {
    try {
      const { data, error } = await supabase.storage.from(STORAGE_BUCKET).createSignedUrls(wanted, ttl)
      if (!error && Array.isArray(data)) {
        data.forEach((row, i) => {
          const url = row?.signedUrl || row?.signedURL || ''
          // Only ever hand back an https URL for our own storage host.
          if (url && parseStorageTarget(url, { supabaseUrl }) === wanted[i]) {
            signedByPath.set(wanted[i], url)
            signedCache.set(wanted[i], { url, expiresAt: now + Math.min(CACHE_MS, (ttl - 300) * 1000) })
          }
        })
      }
    } catch (e) { /* labels are shown instead */ }
  }
  return replaceStorageRefs(text, signedByPath, { supabaseUrl })
}
