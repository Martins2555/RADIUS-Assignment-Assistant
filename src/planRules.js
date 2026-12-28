export const PLAN_RULES = Object.freeze({
  free: Object.freeze({ hourlyRequests: 10, memoryEntries: 5, memoryChars: 100, pinnedChats: 5, colors: ['green', 'blue'], backgroundImage: false, usageAnalytics: false }),
  plus: Object.freeze({ hourlyRequests: 40, memoryEntries: 30, memoryChars: 150, pinnedChats: Infinity, colors: ['green', 'blue', 'purple', 'pink', 'orange', 'teal', 'cyan', 'indigo', 'red', 'amber', 'lime', 'magenta'], backgroundImage: true, usageAnalytics: true }),
})

export const FREE_TOOLS = Object.freeze(['chat', 'notes', 'graph', 'writer', 'pastq'])
export const PLUS_TOOLS = Object.freeze(['cite', 'plan', 'project', 'tutor', 'revise', 'verify', 'research', 'format', 'slides', 'proof', 'code'])

export function normalizePlan(value, isLegacyUnlocked = false) {
  if (isLegacyUnlocked) return 'plus'
  if (value?.plan === 'plus' && (!value.expires_at || Date.parse(value.expires_at) > Date.now())) return 'plus'
  return 'free'
}

export function canUseTool(plan, tool) {
  return plan === 'plus' || FREE_TOOLS.includes(tool)
}

// The customer pays exactly this. Paystack is set to take its fee from the merchant.
export const PLUS_PRICE_NAIRA = 2000
export function plusCheckoutKobo(price = PLUS_PRICE_NAIRA) {
  return Math.round(price * 100)
}
export function plusCheckoutNaira(price = PLUS_PRICE_NAIRA) {
  return plusCheckoutKobo(price) / 100
}
