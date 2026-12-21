// Contact details for requesting an unlock code.
// Defaults preserve the original links, and can be overridden with Vite env vars
// in Vercel (VITE_X_USER_ID, VITE_X_HANDLE, VITE_WHATSAPP_NUMBER) without editing
// source code. Older VITE_UNLOCK_* variable names still work as fallbacks.

const viteEnv = (typeof import.meta !== 'undefined' && import.meta.env) || {}

const DEFAULT_X_USER_ID = '1817816481905680385'
const DEFAULT_X_HANDLE = 'RadiusMO'
const DEFAULT_WHATSAPP_NUMBER = '2347013892555'

// Blank strings (like the empty lines copied from .env.example) count as unset,
// so defaults are never wiped out by an empty variable.
function pickFirst(env, keys, fallback) {
  for (const key of keys) {
    if (env && env[key] !== undefined && String(env[key]).trim() !== '') {
      return String(env[key]).trim()
    }
  }
  return fallback
}

export function buildUnlockConfig(env = {}) {
  return {
    xHandle: pickFirst(env, ['VITE_X_HANDLE', 'VITE_UNLOCK_X_HANDLE'], DEFAULT_X_HANDLE).replace(/^@/, ''),
    xUserId: pickFirst(env, ['VITE_X_USER_ID', 'VITE_UNLOCK_X_USER_ID'], DEFAULT_X_USER_ID),
    whatsappNumber: pickFirst(env, ['VITE_WHATSAPP_NUMBER', 'VITE_UNLOCK_WHATSAPP_NUMBER'], DEFAULT_WHATSAPP_NUMBER).replace(/\D/g, ''),
  }
}

export const UNLOCK_CONFIG = buildUnlockConfig(viteEnv)
export const X_USER_ID = UNLOCK_CONFIG.xUserId
export const X_HANDLE = UNLOCK_CONFIG.xHandle
export const WHATSAPP_NUMBER = UNLOCK_CONFIG.whatsappNumber

export function requestCodeUrlFor(config, email) {
  if (!config.xUserId) return `https://x.com/${config.xHandle}`
  const msg = `Hi, I'd like an unlock code for RADIUS. My account email is ${email || '(your email)'}. How do I pay?`
  return `https://x.com/messages/compose?recipient_id=${encodeURIComponent(config.xUserId)}&text=${encodeURIComponent(msg)}`
}

export function requestCodeWhatsappUrlFor(config, email) {
  const msg = `Hi, I'd like an unlock code for RADIUS. My account email is ${email || '(your email)'}. How do I pay?`
  return `https://wa.me/${config.whatsappNumber}?text=${encodeURIComponent(msg)}`
}

export function requestCodeUrl(email) {
  return requestCodeUrlFor(UNLOCK_CONFIG, email)
}

export function requestCodeWhatsappUrl(email) {
  return requestCodeWhatsappUrlFor(UNLOCK_CONFIG, email)
}
