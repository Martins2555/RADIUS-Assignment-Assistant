import { test } from 'vitest'
import assert from 'node:assert/strict'
import { safeSecretEqual, isCronAuthorized } from '../api/cron-reminders.js'
import { signContinuation, verifyContinuation } from '../api/_auth.js'
import vercelConfig from '../vercel.json'

test('CRON_SECRET comparison accepts only the exact Bearer token', () => {
  assert.equal(isCronAuthorized('Bearer super-secret', 'super-secret'), true)
  assert.equal(isCronAuthorized('Bearer wrong-secret', 'super-secret'), false)
  assert.equal(isCronAuthorized('Bearer super-secre', 'super-secret'), false)
  assert.equal(isCronAuthorized('super-secret', 'super-secret'), false)
  assert.equal(isCronAuthorized('', 'super-secret'), false)
  assert.equal(isCronAuthorized('Bearer anything', ''), false)
  assert.equal(safeSecretEqual('', ''), false)
})

test('continuation signatures use only CONT_SECRET and expire after 15 minutes', () => {
  const secret = 'dedicated-cont-secret-for-tests'
  const now = Date.now()
  const sig = signContinuation(secret, 'user-1', 1, now, 'partial answer')
  assert.ok(sig.length === 64)
  assert.equal(signContinuation('', 'user-1', 1, now, 'partial answer'), '')

  const okInput = { userId: 'user-1', part: 1, ts: now, partial: 'partial answer', sig }
  assert.equal(verifyContinuation(secret, okInput, now + 1000), true)
  // Wrong secret (such as a service-role or Gemini key) is rejected.
  assert.equal(verifyContinuation('another-key', okInput, now + 1000), false)
  // Tampered user, part or text is rejected.
  assert.equal(verifyContinuation(secret, { ...okInput, userId: 'user-2' }, now + 1000), false)
  assert.equal(verifyContinuation(secret, { ...okInput, partial: 'changed' }, now + 1000), false)
  assert.equal(verifyContinuation(secret, { ...okInput, part: 5 }, now + 1000), false)
  // Expired (> 15 minutes old) and empty secret are rejected.
  assert.equal(verifyContinuation(secret, okInput, now + 16 * 60 * 1000), false)
  assert.equal(verifyContinuation('', okInput, now + 1000), false)
})

test('vercel.json sets security headers while keeping frame denial and camera/mic permissions', () => {
  const group = vercelConfig.headers.find((h) => h.source === '/(.*)')
  assert.ok(group, 'global security header rule exists')
  const map = Object.fromEntries(group.headers.map((h) => [h.key, h.value]))
  assert.equal(map['X-Content-Type-Options'], 'nosniff')
  assert.equal(map['Referrer-Policy'], 'strict-origin-when-cross-origin')
  assert.equal(map['X-Frame-Options'], 'DENY')
  assert.ok(map['Permissions-Policy'].includes('camera=(self)') && map['Permissions-Policy'].includes('microphone=(self)'))
  const csp = map['Content-Security-Policy']
  for (const piece of ["frame-ancestors 'none'", "object-src 'none'", 'fonts.googleapis.com', 'fonts.gstatic.com', 'supabase.co', 'connect-src', 'challenges.cloudflare.com', "'unsafe-inline'"]) {
    assert.ok(csp.includes(piece), `CSP includes ${piece}`)
  }
  // L3: server-only provider origins must not be in the browser CSP — the
  // Gemini/Tavily keys live in api/ functions, the browser never calls them.
  // No realtime channels are used, so wss:// Supabase is not needed either.
  const connectSrc = csp.split(';').map((part) => part.trim()).find((part) => part.startsWith('connect-src')) || ''
  for (const banned of ['generativelanguage.googleapis.com', 'api.tavily.com', 'wss://']) {
    assert.ok(!connectSrc.includes(banned), `connect-src excludes ${banned}`)
  }
  for (const needed of ["'self'", 'https://*.supabase.co', 'https://challenges.cloudflare.com', 'vercel-insights.com', 'ingest.sentry.io']) {
    assert.ok(connectSrc.includes(needed), `connect-src keeps browser-used ${needed}`)
  }
})
