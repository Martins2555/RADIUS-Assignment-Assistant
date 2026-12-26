import { createHmac, randomBytes, timingSafeEqual } from 'crypto'
import { createServerClient } from './_supabase.js'
import { plusCheckoutKobo, PLUS_PRICE_NAIRA } from '../src/planRules.js'

const PLAN_PRICE_NAIRA = PLUS_PRICE_NAIRA
// Standard domestic-card percentage fee is grossed up exactly to kobo; at this
// low amount the flat ₦100 portion is waived. Payment methods are card-only.
const CHECKOUT_KOBO = plusCheckoutKobo()
const CHECKOUT_NAIRA = CHECKOUT_KOBO / 100
const PLAN_DAYS = 30
const PAYSTACK_API = 'https://api.paystack.co'

// Production addresses a checkout may return to. The user's sign-in is stored
// per address, so they must come back to the one they paid from.
const APP_HOSTS = ['radiusassist.vercel.app', 'radius-assignment-assistant.vercel.app']

export function paystackCallbackBaseUrl(env = process.env, requestHost = '') {
  // Preview checkout must return to the preview itself so the deployed preview
  // code can verify the transaction; never send it back to the live production app.
  if (env.VERCEL_ENV && env.VERCEL_ENV !== 'production' && env.VERCEL_URL) {
    return `https://${String(env.VERCEL_URL).replace(/^https?:\/\//, '').replace(/\/+$/, '')}`
  }
  const host = String(requestHost || '').toLowerCase()
  if (APP_HOSTS.includes(host)) return `https://${host}`
  return String(env.PUBLIC_APP_URL || 'https://radiusassist.vercel.app').replace(/\/+$/, '')
}

function send(res, status, body) {
  res.setHeader('Cache-Control', 'no-store')
  return res.status(status).json(body)
}

async function readRawBody(req) {
  if (Buffer.isBuffer(req.rawBody)) return req.rawBody
  if (typeof req.rawBody === 'string') return Buffer.from(req.rawBody)
  // Listen for data/end events: Vercel's helpers have already consumed the
  // stream and replay it only to these, so `for await` would read nothing.
  return new Promise((resolve, reject) => {
    const chunks = []
    req.on('data', (chunk) => chunks.push(Buffer.from(chunk)))
    req.on('end', () => resolve(Buffer.concat(chunks)))
    req.on('error', reject)
  })
}

async function paystack(path, options = {}) {
  const secret = process.env.PAYSTACK_SECRET_KEY
  if (!secret) throw new Error('Paystack secret key is not configured')
  const response = await fetch(`${PAYSTACK_API}${path}`, {
    ...options,
    headers: { Authorization: `Bearer ${secret}`, 'Content-Type': 'application/json', ...(options.headers || {}) },
  })
  const data = await response.json().catch(() => ({}))
  if (!response.ok || !data.status) throw new Error(data.message || 'Paystack request failed')
  return data.data
}

async function getUser(req) {
  const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim()
  if (!token) return null
  const auth = createServerClient(process.env.VITE_SUPABASE_URL, process.env.VITE_SUPABASE_ANON_KEY)
  const { data, error } = await auth.auth.getUser(token)
  return error ? null : data?.user || null
}

// `amount` includes Paystack's fee when the customer is set to bear it, so the
// price is checked against `requested_amount` (what this server asked for), and
// the customer must have paid at least that much.
export function chargeProblem(charge, expectedKobo = CHECKOUT_KOBO) {
  if (!charge || charge.status !== 'success') return 'not_successful'
  if (charge.currency !== 'NGN') return 'wrong_currency'
  const paid = Number(charge.amount)
  const requested = Number(charge.requested_amount ?? charge.amount)
  if (requested !== expectedKobo || !(paid >= expectedKobo)) return 'wrong_amount'
  return null
}

async function recordVerifiedCharge(charge, expectedUserId) {
  const metadataUser = charge?.metadata?.user_id
  const problem = chargeProblem(charge)
    || (!metadataUser || metadataUser !== expectedUserId || !charge.reference ? 'wrong_account' : null)
  if (problem) {
    console.error('Paystack charge rejected:', problem, JSON.stringify({ reference: charge?.reference, status: charge?.status, amount: charge?.amount, requested: charge?.requested_amount, expected: CHECKOUT_KOBO }))
    return { ok: false, reason: problem }
  }
  const admin = createServerClient(process.env.VITE_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY)
  const { data, error } = await admin.rpc('radius_grant_plus_payment', {
    p_reference: String(charge.reference),
    p_user_id: metadataUser,
    p_amount_kobo: CHECKOUT_KOBO,
    p_currency: 'NGN',
    p_paid_at: charge.paid_at || charge.paidAt || new Date().toISOString(),
    p_days: PLAN_DAYS,
  })
  if (error) throw error
  return { ok: !!data?.granted, expires_at: data?.expires_at || null, already_used: !!data?.already_used }
}

export const config = { api: { bodyParser: false } }

export default async function handler(req, res) {
  const secret = process.env.PAYSTACK_SECRET_KEY
  if (!secret) return send(res, 503, { error: 'Payments are not enabled yet.' })

  // Paystack calls the same URL with a signed raw JSON webhook.
  const isWebhook = req.method === 'POST' && !req.headers.authorization && req.headers['x-paystack-signature']
  if (isWebhook) {
    try {
      const raw = await readRawBody(req)
      const provided = Buffer.from(String(req.headers['x-paystack-signature']))
      const expected = Buffer.from(createHmac('sha512', secret).update(raw).digest('hex'))
      if (provided.length !== expected.length || !timingSafeEqual(provided, expected)) return res.status(401).end('Invalid signature')
      const event = JSON.parse(raw.toString('utf8'))
      if (event.event === 'charge.success' && event.data?.reference) {
        const verified = await paystack(`/transaction/verify/${encodeURIComponent(event.data.reference)}`)
        const expectedUser = verified.metadata?.user_id
        if (expectedUser) await recordVerifiedCharge(verified, expectedUser)
      }
      return res.status(200).end('ok')
    } catch (e) {
      console.error('Paystack webhook error:', e?.message)
      return res.status(400).end('Webhook could not be processed')
    }
  }
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST')
    return send(res, 405, { error: 'Method not allowed.' })
  }

  // Client requests use JSON; body parsing is disabled only so webhook signatures can be checked.
  let body = req.body
  if (!body || typeof body !== 'object') {
    try { body = JSON.parse((await readRawBody(req)).toString('utf8')) } catch { body = {} }
  }
  const user = await getUser(req)
  if (!user) return send(res, 401, { error: 'Sign in to manage RADIUS Plus.' })
  const admin = createServerClient(process.env.VITE_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY)

  if (body.action === 'initialize') {
    try {
      const reference = `radius_${randomBytes(18).toString('hex')}`
      const baseUrl = paystackCallbackBaseUrl(process.env, req.headers.host)
      const checkout = await paystack('/transaction/initialize', {
        method: 'POST',
        body: JSON.stringify({
          email: user.email,
          amount: CHECKOUT_KOBO,
          currency: 'NGN',
          reference,
          callback_url: `${baseUrl}/?payment=return`,
          channels: ['card'],
          metadata: { user_id: user.id, plan: 'plus', base_price_naira: PLAN_PRICE_NAIRA, duration_days: PLAN_DAYS },
        }),
      })
      return send(res, 200, { authorization_url: checkout.authorization_url, reference, amount_naira: CHECKOUT_NAIRA, base_price_naira: PLAN_PRICE_NAIRA })
    } catch (e) {
      console.error('Paystack initialization failed:', e?.message)
      return send(res, 502, { error: 'Could not start payment. Please try again.' })
    }
  }

  if (body.action === 'verify' && typeof body.reference === 'string' && /^radius_[a-f0-9]{36}$/.test(body.reference)) {
    try {
      const charge = await paystack(`/transaction/verify/${encodeURIComponent(body.reference)}`)
      // Verify account ownership by checking the signed-in user, charge metadata,
      // and email. Never trust a browser-supplied amount or user id.
      if (String(charge.customer?.email || '').toLowerCase() !== String(user.email || '').toLowerCase()) {
        return send(res, 403, { error: 'This payment belongs to a different account.' })
      }
      const result = await recordVerifiedCharge(charge, user.id)
      if (!result.ok && !result.already_used) return send(res, 402, { error: 'Payment has not been completed or could not be verified.' })
      const { data: plan, error } = await admin.from('plus_subscriptions').select('expires_at').eq('user_id', user.id).maybeSingle()
      if (error) throw error
      return send(res, 200, { plan: 'plus', expires_at: plan?.expires_at || result.expires_at, already_used: result.already_used })
    } catch (e) {
      console.error('Paystack verification failed:', e?.message)
      return send(res, 502, { error: 'Could not verify the payment yet. Your payment reference is safe; try again shortly.' })
    }
  }

  return send(res, 400, { error: 'Invalid payment action.' })
}
