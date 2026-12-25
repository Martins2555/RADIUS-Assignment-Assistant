import { describe, expect, it } from 'vitest'
import { clientIp, digest } from '../api/auth-login.js'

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
