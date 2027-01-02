import { createHmac } from 'crypto'
import { createServerClient } from './_supabase.js'

const EMAIL_MAX = 320
const PASSWORD_MAX = 1024
// Shared campus and mobile networks put many students behind one address.
const IP_MAX_ATTEMPTS = 60

function json(res, status, body) {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  res.end(JSON.stringify(body))
}

export function clientIp(req) {
  // Vercel appends the connecting client address to this list. Use the final
  // valid entry rather than the leftmost value, which clients can spoof.
  const forwarded = String(req.headers['x-forwarded-for'] || '').split(',').map((x) => x.trim()).filter(Boolean)
  const candidate = forwarded.at(-1) || String(req.headers['x-real-ip'] || '').trim()
  if (!candidate || candidate.length > 64 || !/^[0-9a-fA-F:.]+$/.test(candidate)) return 'unknown'
  return candidate.toLowerCase()
}

export function digest(secret, label, value) {
  return createHmac('sha256', secret).update(`${label}:${value}`).digest('hex')
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST')
    return json(res, 405, { error: 'Method not allowed.' })
  }
  const { email, password, captchaToken } = req.body || {}
  const captcha = typeof captchaToken === 'string' && captchaToken.length <= 2048 ? captchaToken : undefined
  const normalizedEmail = typeof email === 'string' ? email.trim().toLowerCase() : ''
  if (!normalizedEmail || normalizedEmail.length > EMAIL_MAX || typeof password !== 'string' || password.length < 1 || password.length > PASSWORD_MAX) {
    return json(res, 400, { error: 'Enter a valid email and password.' })
  }

  const url = process.env.VITE_SUPABASE_URL
  const anonKey = process.env.VITE_SUPABASE_ANON_KEY
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  // Fail closed (audit L4): the login-guard hashes must use their own
  // dedicated secret, never the service-role key. If AUTH_LOGIN_HASH_SECRET
  // is missing in Vercel, login is unavailable rather than silently keyed
  // with the most sensitive secret in the system.
  const secret = process.env.AUTH_LOGIN_HASH_SECRET
  if (!url || !anonKey || !serviceKey || !secret) {
    console.error('Login misconfigured: missing', [!url && 'VITE_SUPABASE_URL', !anonKey && 'VITE_SUPABASE_ANON_KEY', !serviceKey && 'SUPABASE_SERVICE_ROLE_KEY', !secret && 'AUTH_LOGIN_HASH_SECRET'].filter(Boolean).join(', '))
    return json(res, 500, { error: 'Login is temporarily unavailable.' })
  }
  const admin = createServerClient(url, serviceKey)
  const emailHash = digest(secret, 'email', normalizedEmail)
  const ip = clientIp(req)
  // If the platform does not provide a trustworthy client address, keep the
  // per-account lockout active but avoid putting every user in one shared IP bucket.
  const ipHash = ip === 'unknown' ? null : digest(secret, 'ip', ip)

  try {
    const { data: gate, error: gateError } = await admin.rpc('radius_auth_login_gate', {
      p_ip_hash: ipHash,
      p_email_hash: emailHash,
      p_ip_limit: IP_MAX_ATTEMPTS,
    })
    if (gateError) {
      console.error('Login guard check failed:', gateError.message)
      return json(res, 503, { error: 'Login is temporarily unavailable. Please try again shortly.' })
    }
    if (!gate?.allowed) return json(res, 429, { error: 'Too many login attempts. Please wait before trying again.' })

    const auth = createServerClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } })
    const { data, error } = await auth.auth.signInWithPassword({ email: normalizedEmail, password, options: { captchaToken: captcha } })
    // A failed security check never reached the password, so it is not counted.
    if (error?.code === 'captcha_failed') {
      return json(res, 400, { error: 'The security check failed. Please try again.' })
    }
    if (error?.code === 'email_not_confirmed') {
      return json(res, 401, { error: 'Please confirm your email first, then sign in.' })
    }
    // An outage or a busy auth server is not a wrong password, so it is not counted.
    if (error && (!error.status || error.status === 429 || error.status >= 500)) {
      console.error('Auth server unavailable:', error.message)
      return json(res, 503, { error: 'Login is temporarily unavailable. Please try again shortly.' })
    }
    if (error || !data?.session) {
      const { error: recordError } = await admin.rpc('radius_auth_login_failure', { p_email_hash: emailHash })
      if (recordError) console.error('Login failure counter failed:', recordError.message)
      return json(res, 401, { error: 'Email or password is incorrect, or sign-in is temporarily restricted.' })
    }

    const { error: clearError } = await admin.rpc('radius_auth_login_success', { p_email_hash: emailHash })
    if (clearError) console.error('Login success counter reset failed:', clearError.message)
    return json(res, 200, { session: data.session })
  } catch (error) {
    console.error('Login endpoint failed:', error?.message)
    return json(res, 503, { error: 'Login is temporarily unavailable. Please try again shortly.' })
  }
}
