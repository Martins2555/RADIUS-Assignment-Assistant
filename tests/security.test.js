import { test } from 'vitest'
import assert from 'node:assert/strict'
import { safeSecretEqual, isCronAuthorized } from '../api/cron-reminders.js'
import { signContinuation, verifyContinuation } from '../api/_auth.js'
import { buildUnlockConfig, requestCodeUrlFor, requestCodeWhatsappUrlFor } from '../src/unlockConfig.js'
import { X_USER_ID, requestCodeUrl, requestCodeWhatsappUrl } from '../src/constants.js'
import * as unlockConfigModule from '../src/unlockConfig.js'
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

test('unlock links keep their exported signatures and accept env overrides', () => {
  assert.equal(typeof X_USER_ID, 'string')
  assert.ok(X_USER_ID.length > 0)
  assert.equal(requestCodeUrl, unlockConfigModule.requestCodeUrl)
  assert.equal(requestCodeWhatsappUrl, unlockConfigModule.requestCodeWhatsappUrl)
  assert.ok(requestCodeUrl('a@b.com').startsWith('https://x.com/messages/compose?recipient_id='))
  assert.ok(requestCodeWhatsappUrl('a@b.com').startsWith('https://wa.me/2347013892555?text='))

  const custom = buildUnlockConfig({ VITE_UNLOCK_X_USER_ID: '', VITE_UNLOCK_WHATSAPP_NUMBER: '+234 800 111 2222' })
  assert.equal(custom.whatsappNumber, '2348001112222')
  assert.ok(requestCodeWhatsappUrlFor(custom, 'x@y.ng').startsWith('https://wa.me/2348001112222?'))
  // With an empty X user ID override it falls back cleanly to the profile URL.
  const noId = { ...custom, xUserId: '' }
  assert.equal(requestCodeUrlFor(noId, 'x@y.ng'), `https://x.com/${noId.xHandle}`)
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
  for (const piece of ["frame-ancestors 'none'", "object-src 'none'", 'fonts.googleapis.com', 'fonts.gstatic.com', 'supabase.co', 'generativelanguage.googleapis.com', 'api.tavily.com', "'unsafe-inline'"]) {
    assert.ok(csp.includes(piece), `CSP includes ${piece}`)
  }
})
