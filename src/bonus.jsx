import { useState } from 'react'
export function XBonusCard({ c, session, planInfo }) {
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  if (planInfo?.plan === 'plus') return null

  async function claim() {
    if (busy) return
    setBusy(true)
    setMessage('Opening @RadiusAI on X. The follow check is trust-based.')
    window.open('https://x.com/RadiusAI', '_blank', 'noopener,noreferrer')
    try {
      const response = await fetch('/api/bonus', { method: 'POST', headers: { Authorization: `Bearer ${session.access_token}` } })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(data.error || 'Could not claim the bonus.')
      setMessage(data.claimed ? '5 extra requests added for today. This account can claim the follow bonus once.' : 'This account has already claimed its one-time follow bonus.')
      if (data.claimed) window.dispatchEvent(new Event('radius-plan-refresh'))
    } catch (error) { setMessage(error?.message || 'Could not claim the bonus. Please try again.') }
    setBusy(false)
  }

  return <div style={{ background: 'var(--glass)', border: '1px solid var(--glass-border)', borderRadius: 20, padding: '1.2rem', marginBottom: '1rem' }}>
    <p style={{ margin: '0 0 .45rem', color: c.subtext, fontSize: '.78rem', fontWeight: 800, letterSpacing: '.04em' }}>FOLLOW @RADIUSAI ON X</p>
    <p style={{ margin: '0 0 .8rem', color: c.subtext, fontSize: '.8rem', lineHeight: 1.45 }}>Follow @RadiusAI and claim 5 extra requests. One claim per account; unused bonus requests expire at midnight Nigeria time. This is trust-based and is not independently verified.</p>
    <button type="button" disabled={busy} onClick={claim} style={{ border: `1px solid ${c.border}`, borderRadius: 11, padding: '.6rem .85rem', background: 'transparent', color: c.text, fontWeight: 700, cursor: busy ? 'wait' : 'pointer' }}>{busy ? 'Checking…' : 'Follow and claim 5 requests'}</button>
    {message && <p role="status" style={{ color: c.subtext, fontSize: '.75rem', margin: '.6rem 0 0' }}>{message}</p>}
  </div>
}
