import { test } from 'vitest'
import assert from 'node:assert/strict'
import { createServerClient } from '../api/_supabase.js'

test('createServerClient constructs cleanly even when global WebSocket is missing (Node 20)', () => {
  const desc = Object.getOwnPropertyDescriptor(globalThis, 'WebSocket')
  try {
    delete globalThis.WebSocket
    assert.equal(typeof globalThis.WebSocket, 'undefined')

    // Plain options and per-user JWT header options must both work without WebSocket.
    const plain = createServerClient('https://example.supabase.co', 'anon-test-key')
    assert.ok(plain && typeof plain.from === 'function' && typeof plain.rpc === 'function')

    const asUser = createServerClient('https://example.supabase.co', 'anon-test-key', {
      global: { headers: { Authorization: 'Bearer user-token' } },
      auth: { persistSession: false, autoRefreshToken: false },
    })
    assert.ok(asUser && typeof asUser.from === 'function')
  } finally {
    if (desc) Object.defineProperty(globalThis, 'WebSocket', desc)
  }
})
