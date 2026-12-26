import { describe, expect, it } from 'vitest'
import { canUseTool, normalizePlan, plusCheckoutKobo, PLAN_RULES, FREE_TOOLS, PLUS_TOOLS } from '../src/planRules.js'
import { TOOLS } from '../src/constants.js'

describe('RADIUS plan rules', () => {
  it('defines free and Plus quotas and memory caps', () => {
    expect(PLAN_RULES.free.hourlyRequests).toBe(10)
    expect(PLAN_RULES.plus.hourlyRequests).toBe(40)
    expect([PLAN_RULES.free.memoryEntries, PLAN_RULES.free.memoryChars]).toEqual([5, 100])
    expect([PLAN_RULES.plus.memoryEntries, PLAN_RULES.plus.memoryChars]).toEqual([30, 150])
  })

  it('shows every free mode before any Plus mode in the selector order', () => {
    const ids = TOOLS.map(({ id }) => id)
    expect(ids.slice(0, FREE_TOOLS.length)).toEqual(FREE_TOOLS)
    expect(ids.slice(FREE_TOOLS.length)).toEqual(PLUS_TOOLS)
  })

  it('allows the free modes and keeps Plus modes gated', () => {
    expect(canUseTool('free', 'chat')).toBe(true)
    expect(canUseTool('free', 'writer')).toBe(true)
    expect(canUseTool('free', 'code')).toBe(false)
    expect(canUseTool('plus', 'code')).toBe(true)
  })

  it('treats expired subscriptions as Free while legacy unlocks remain Plus', () => {
    expect(normalizePlan({ plan: 'plus', expires_at: '2000-01-01T00:00:00Z' })).toBe('free')
    expect(normalizePlan({ plan: 'free' }, true)).toBe('plus')
  })

  it('grosses up the Nigerian standard domestic card fee to the kobo for a ₦500 price', () => {
    expect(plusCheckoutKobo()).toBe(50762)
  })
})
