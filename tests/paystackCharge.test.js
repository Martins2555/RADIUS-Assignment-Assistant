import { describe, expect, it } from 'vitest'
import { chargeProblem, paystackCallbackBaseUrl } from '../api/paystack.js'

const charge = { status: 'success', currency: 'NGN', amount: 50762, requested_amount: 50762 }

describe('Paystack charge check', () => {
  it('accepts a charge where the merchant or the customer bears the fee', () => {
    expect(chargeProblem(charge, 50762)).toBe(null)
    expect(chargeProblem({ ...charge, amount: 51536 }, 50762)).toBe(null)
  })
  it('rejects underpayment, a different price and failed charges', () => {
    expect(chargeProblem({ ...charge, amount: 100 }, 50762)).toBe('wrong_amount')
    expect(chargeProblem({ ...charge, requested_amount: 100, amount: 60000 }, 50762)).toBe('wrong_amount')
    expect(chargeProblem({ ...charge, status: 'failed' }, 50762)).toBe('not_successful')
  })
  it('returns the user to the address they paid from, only if it is ours', () => {
    expect(paystackCallbackBaseUrl({}, 'radius-assignment-assistant.vercel.app')).toBe('https://radius-assignment-assistant.vercel.app')
    expect(paystackCallbackBaseUrl({}, 'evil.example.com')).toBe('https://radiusassist.vercel.app')
  })
})
