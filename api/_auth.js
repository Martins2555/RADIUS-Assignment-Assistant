// Works out who is calling /api/generate from their Supabase login token.
//
// 1. Normal path: ask Supabase Auth (auth.getUser). Result: via 'server'.
// 2. If the Auth server is busy (429, 5xx or no answer), a student with a
//    perfectly good login would be turned away. In that case we accept the
//    token only if the database itself already accepted it (the rate-limit
//    call, which runs with the student's own token, answered successfully)
//    AND the token's claims say role/aud "authenticated" with a future exp
//    (M4: exp and aud are required, not optional). Result: via 'token'.
//
import { createHmac, timingSafeEqual } from 'crypto'

// Returns { user, error, via }. user is null when the login cannot be trusted.

// Signatures for finishing a long reply in a follow-up ("continuation") request.
// Always signed with the dedicated CONT_SECRET only — never with the Supabase
// service-role key or the Gemini key. When secret is empty, signing is disabled.
export function signContinuation(secret, userId, part, ts, partial) {
  if (!secret) return ''
  return createHmac('sha256', secret).update(`${userId}|${part}|${ts}|${partial}`).digest('hex')
}

export function verifyContinuation(secret, { userId, part, ts, partial, sig } = {}, now = Date.now()) {
  if (!secret) return false
  const tsMs = Number(ts)
  if (!Number.isInteger(part) || part < 1 || part > 4 || !Number.isFinite(tsMs)) return false
  if (!(now - tsMs < 15 * 60 * 1000 && now - tsMs > -60000)) return false
  try {
    const want = Buffer.from(signContinuation(secret, userId, part, ts, partial))
    const got = Buffer.from(String(sig || ''))
    return want.length === got.length && timingSafeEqual(want, got)
  } catch (e) {
    return false
  }
}

function decodePayload(token) {
  try {
    const part = String(token || '').split('.')[1]
    if (!part) return null
    const b64 = part.replace(/-/g, '+').replace(/_/g, '/')
    const json = Buffer.from(b64, 'base64').toString('utf8')
    return JSON.parse(json)
  } catch (e) {
    return null
  }
}

// M4: claims a token must carry before the fallback path trusts it. The
// signature itself is proven by the database accepting the token (PostgREST
// verifies it); these checks stop an anon/expired/audience-less token from
// riding that acceptance. Supabase access tokens carry aud "authenticated"
// (as a string, or occasionally a list containing it).
export function fallbackTokenClaimsOk(p, nowSeconds = Math.floor(Date.now() / 1000)) {
  if (!p || !p.sub) return false
  if (p.role !== 'authenticated') return false
  const audOk = p.aud === 'authenticated' || (Array.isArray(p.aud) && p.aud.includes('authenticated'))
  if (!audOk) return false
  if (typeof p.exp !== 'number' || !Number.isFinite(p.exp) || p.exp <= nowSeconds) return false
  return true
}

export async function getUserFromToken(supabaseAuth, token, dbCheckPromise) {
  let authError = null
  try {
    const { data, error } = await supabaseAuth.auth.getUser(token)
    if (!error && data && data.user) return { user: data.user, error: null, via: 'server' }
    authError = error || new Error('No user for this token')
  } catch (e) {
    authError = e || new Error('Auth check failed')
  }

  const status = authError && authError.status
  const serverTrouble = !status || status === 429 || status >= 500
  if (!serverTrouble) return { user: null, error: authError, via: null }

  try {
    const rl = dbCheckPromise ? await dbCheckPromise : null
    const dbAccepted = !!rl && rl.status >= 200 && rl.status < 300 && !rl.error
    const p = decodePayload(token)
    if (dbAccepted && fallbackTokenClaimsOk(p)) {
      return {
        user: { id: p.sub, email: p.email || null, role: p.role, app_metadata: p.app_metadata || {}, user_metadata: p.user_metadata || {} },
        error: authError,
        via: 'token',
      }
    }
  } catch (e) { /* fall through */ }

  return { user: null, error: authError, via: null }
}

export default getUserFromToken
