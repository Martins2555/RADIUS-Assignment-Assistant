import { describe, expect, it } from 'vitest'
import handler, { clientIp, digest } from '../api/auth-login.js'

describe('login abuse protection helpers', () => {
  it('uses the final forwarded client address rather than a spoofable leading value', () => {
    expect(clientIp({ headers: { 'x-forwarded-for': '198.51.100.9, 203.0.113.42' } })).toBe('203.0.113.42')
    expect(clientIp({ headers: { 'x-forwarded-for': 'spoof, 2001:db8::1' } })).toBe('2001:db8::1')
    expect(clientIp({ headers: {} })).toBe('unknown')
  })

  it('HMACs account and address identifiers with separate domains', () => {
    const emailHash = digest('secret', 'email', 'student@example.com')
    expect(emailHash).toMatch(/^[a-f0-9]{64}$/)
    expect(digest('secret', 'email', 'student@example.com')).toBe(emailHash)
    expect(digest('secret', 'ip', 'student@example.com')).not.toBe(emailHash)
    expect(digest('another-secret', 'email', 'student@example.com')).not.toBe(emailHash)
  })
})

describe('login fails closed without AUTH_LOGIN_HASH_SECRET (L4)', () => {
  it('returns a clear 500 instead of falling back to the service-role key', async () => {
    const saved = { ...process.env }
    process.env.VITE_SUPABASE_URL = 'https://example.supabase.co'
    process.env.VITE_SUPABASE_ANON_KEY = 'anon-test-key'
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-role-test-key'
    delete process.env.AUTH_LOGIN_HASH_SECRET
    try {
      const res = {
        statusCode: 0,
        headers: {},
        body: '',
        setHeader(k, v) { this.headers[k] = v },
        end(chunk) { this.body = chunk || '' },
      }
      await handler({ method: 'POST', headers: {}, body: { email: 'student@example.com', password: 'secret-password' } }, res)
      expect(res.statusCode).toBe(500)
      expect(JSON.parse(res.body).error).toMatch(/temporarily unavailable/i)
      // No configuration detail leaks to the client.
      expect(res.body).not.toContain('AUTH_LOGIN_HASH_SECRET')
    } finally {
      process.env = saved
    }
  })
})
