import { describe, expect, it } from 'vitest'
import { paystackCallbackBaseUrl } from '../api/paystack.js'

describe('Paystack callback URL selection', () => {
  it('returns preview checkouts to the preview deployment, not production', () => {
    expect(paystackCallbackBaseUrl({
      VERCEL_ENV: 'preview',
      VERCEL_URL: 'radius-assignment-assistant-preview.vercel.app',
      PUBLIC_APP_URL: 'https://radiusassist.vercel.app',
    })).toBe('https://radius-assignment-assistant-preview.vercel.app')
  })

  it('uses the configured public app URL in production', () => {
    expect(paystackCallbackBaseUrl({
      VERCEL_ENV: 'production',
      VERCEL_URL: 'radius-prod-123.vercel.app',
      PUBLIC_APP_URL: 'https://radiusassist.vercel.app/',
    })).toBe('https://radiusassist.vercel.app')
  })

  it('defaults to the canonical production URL when no Vercel metadata exists', () => {
    expect(paystackCallbackBaseUrl({})).toBe('https://radiusassist.vercel.app')
  })
})
