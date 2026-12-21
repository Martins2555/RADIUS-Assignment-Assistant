import { test } from 'vitest'
import assert from 'node:assert/strict'
import { isSentryEnabled, initSentry, reportError } from '../src/sentry.js'

test('Sentry stays completely off when VITE_SENTRY_DSN is absent or blank', async () => {
  assert.equal(isSentryEnabled({}), false)
  assert.equal(isSentryEnabled({ VITE_SENTRY_DSN: '' }), false)
  assert.equal(isSentryEnabled({ VITE_SENTRY_DSN: '   ' }), false)
  assert.equal(isSentryEnabled(), false)
  assert.equal(await initSentry({}), null)
  assert.equal(await reportError(new Error('ignored offline error')), null)
})
