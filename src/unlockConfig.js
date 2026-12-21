// Contact details for requesting an unlock code.
// Defaults preserve the original links, and can be overridden with Vite env vars
// in Vercel (VITE_UNLOCK_X_USER_ID, VITE_UNLOCK_X_HANDLE, VITE_UNLOCK_WHATSAPP_NUMBER)
// without editing source code.

const viteEnv = (typeof import.meta !== 'undefined' && import.meta.env) || {}

export function buildUnlockConfig(env = {}) {
  const pick = (key, fallback) => (env[key] !== undefined && String(env[key]).trim() !== '' ? String(env[key]).trim() : fallback)
  return {
    xHandle: pick('VITE_UNLOCK_X_HANDLE', 'RadiusMO').replace(/^@/, ''),
    xUserId: pick('VITE_UNLOCK_X_USER_ID', '1817816481905680385'),
    whatsappNumber: pick('VITE_UNLOCK_WHATSAPP_NUMBER', '2347013892555').replace(/\D/g, ''),
  }
}

export const UNLOCK_CONFIG = buildUnlockConfig(viteEnv)
export const X_USER_ID = UNLOCK_CONFIG.xUserId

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
