// Optional Sentry error reporting.
//
// Rules:
//   * Only activates when VITE_SENTRY_DSN is set (your own Sentry project DSN).
//   * Never hard-codes or invents a DSN.
//   * Loads @sentry/react lazily via dynamic import() ONLY when a DSN is set —
//     when VITE_SENTRY_DSN is absent, @sentry/react is never fetched or initialised.
//   * sendDefaultPii is always false (never attach IP/email/headers by default).

export function isSentryEnabled(env = (typeof import.meta !== 'undefined' && import.meta.env) || {}) {
  return Boolean(env && String(env.VITE_SENTRY_DSN || '').trim())
}

let loaderPromise = null

function loadSentry(env) {
  const dsn = String(env?.VITE_SENTRY_DSN || '').trim()
  if (!dsn) return Promise.resolve(null)
  if (!loaderPromise) {
    loaderPromise = import('@sentry/react')
      .then((Sentry) => {
        try {
          Sentry.init({
            dsn,
            environment: env?.MODE || 'production',
            sendDefaultPii: false,
            tracesSampleRate: 0,
          })
        } catch (e) { /* never let monitoring crash the app */ }
        return Sentry
      })
      .catch(() => null)
  }
  return loaderPromise
}

export function initSentry(env) {
  const targetEnv = env || ((typeof import.meta !== 'undefined' && import.meta.env) || {})
  return loadSentry(targetEnv)
}

export function reportError(error, context) {
  const env = (typeof import.meta !== 'undefined' && import.meta.env) || {}
  if (!isSentryEnabled(env)) return Promise.resolve(null)
  return loadSentry(env)
    .then((Sentry) => {
      if (!Sentry || typeof Sentry.captureException !== 'function') return null
      try {
        return Sentry.captureException(error, context ? { extra: context } : undefined)
      } catch (e) {
        return null
      }
    })
    .catch(() => null)
}
