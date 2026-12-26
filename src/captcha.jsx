import { useCallback, useEffect, useRef, useState } from 'react'

// Cloudflare Turnstile. Does nothing until VITE_TURNSTILE_SITE_KEY is set in Vercel.
const SITE_KEY = import.meta.env.VITE_TURNSTILE_SITE_KEY || ''
const SCRIPT = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
let loading = null

function loadTurnstile() {
  if (window.turnstile) return Promise.resolve()
  if (!loading) {
    loading = new Promise((resolve, reject) => {
      const s = document.createElement('script')
      s.src = SCRIPT
      s.async = true
      s.onload = resolve
      s.onerror = () => { loading = null; s.remove(); reject(new Error('blocked')) }
      document.head.appendChild(s)
    })
  }
  return loading
}

// A token works once, so call reset() after every attempt.
export function useCaptcha() {
  const [token, setToken] = useState('')
  const [round, setRound] = useState(0)
  const reset = useCallback(() => { setToken(''); setRound((n) => n + 1) }, [])
  return { token: token || undefined, ready: !SITE_KEY || !!token, round, setToken, reset }
}

export function Captcha({ captcha }) {
  const box = useRef(null)
  const [failed, setFailed] = useState(false)
  const { round, setToken } = captcha
  useEffect(() => {
    if (!SITE_KEY) return undefined
    let id = null
    let alive = true
    setFailed(false)
    loadTurnstile().then(() => {
      if (!alive || !box.current) return
      id = window.turnstile.render(box.current, {
        sitekey: SITE_KEY,
        size: 'flexible',
        callback: (t) => { setFailed(false); setToken(t) },
        'expired-callback': () => setToken(''),
        'error-callback': () => { setToken(''); setFailed(true) },
      })
    }).catch(() => { if (alive) setFailed(true) })
    return () => {
      alive = false
      setToken('')
      if (id !== null && window.turnstile) window.turnstile.remove(id)
    }
  }, [round, setToken])
  if (!SITE_KEY) return null
  return (
    <div>
      <div ref={box} />
      {failed && (
        <p style={{ margin: '0.3rem 0 0', fontSize: '0.8rem', color: 'var(--warn, #fbbf24)' }}>
          The security check could not load. Check your connection and reload.
        </p>
      )}
    </div>
  )
}
