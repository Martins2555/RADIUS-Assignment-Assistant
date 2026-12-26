import { test } from 'vitest'
import assert from 'node:assert/strict'
import { savePref, flushPrefs, readPending } from '../src/prefSync.js'

const memory = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) } }
const db = (result) => ({ from: () => ({ upsert: async () => result() }) })

test('a failed save is kept and sent later', async () => {
  const s = memory()
  assert.equal(await savePref(db(() => ({ error: { message: 'offline' } })), 'u', 'theme_preference', 'light', s), false)
  assert.deepEqual(readPending('u', s), { theme_preference: 'light' })
  assert.equal(await flushPrefs(db(() => ({ error: null })), 'u', s), true)
  assert.deepEqual(readPending('u', s), {})
})

test('a change made while saving is not lost', async () => {
  const s = memory()
  await savePref(db(() => { s.setItem('radius-user-u-pending-prefs', '{"theme_preference":"dark"}'); return { error: null } }), 'u', 'theme_preference', 'light', s)
  assert.deepEqual(readPending('u', s), { theme_preference: 'dark' })
})
