// @vitest-environment jsdom
// Renders the signed-in app once. Nothing else did, so a crash here could pass
// every test and reach students as "Something went wrong".
import { test, expect, vi } from 'vitest'
import React from 'react'
import { renderToString } from 'react-dom/server'

vi.mock('../src/supabaseClient', () => ({ supabase: {} }))

const { Dashboard } = await import('../src/App.jsx')

const session = { access_token: 'test', user: { id: 'user-1', email: 'student@example.com', user_metadata: {} } }

test('the signed-in app renders without crashing', () => {
  expect(() => renderToString(<Dashboard session={session} />)).not.toThrow()
})
