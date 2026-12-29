import { getPalette } from './theme.js'
import { PLUS_PRICE_NAIRA } from './planRules.js'

export function GoldStar() {
  return <span aria-label="RADIUS Plus feature" title="RADIUS Plus feature" style={{ color: '#f5c542', fontSize: '0.92em', marginLeft: '0.35rem' }}>★</span>
}

const PLUS_PERKS = [
  ['40 requests every hour', '4× the free limit'],
  ['Every study mode', 'Including Slides, Code and Proofread'],
  ['Bigger memory', '30 saved entries'],
  ['Make it yours', 'All chat colours and your own background'],
  ['Stay organised', 'Unlimited pinned chats and usage analytics'],
]

export function UpgradePrompt({ theme, accentColor, onClose, onUpgrade, expiresAt }) {
  const c = getPalette(theme, accentColor)
  return <div role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }} style={{ position: 'fixed', inset: 0, zIndex: 130, background: 'rgba(0,0,0,.72)', backdropFilter: 'blur(8px)', WebkitBackdropFilter: 'blur(8px)', display: 'grid', placeItems: 'center', padding: '1rem' }}>
    <section role="dialog" aria-modal="true" aria-labelledby="radius-plus-heading" style={{ position: 'relative', width: 'min(100%, 400px)', maxHeight: 'calc(100dvh - 2rem)', overflowY: 'auto', backgroundColor: c.surface, backgroundImage: `radial-gradient(420px 220px at 50% -60px, ${c.accentSoft}, transparent 70%)`, color: c.text, border: `1px solid ${c.border}`, borderRadius: 24, padding: '1.4rem 1.25rem 1rem', boxShadow: `0 24px 80px rgba(0,0,0,.55), 0 0 0 1px ${c.accentSoft}` }}>
      <button onClick={onClose} aria-label="Close upgrade prompt" style={{ position: 'absolute', top: 14, right: 14, width: 32, height: 32, borderRadius: '50%', display: 'grid', placeItems: 'center', color: c.subtext, background: c.fill, border: 0, fontSize: '1.15rem', lineHeight: 1 }}>×</button>
      <span style={{ display: 'inline-block', padding: '.3rem .7rem', borderRadius: 999, background: c.accentSoft, color: c.accent, fontSize: '.7rem', fontWeight: 800, letterSpacing: '.12em' }}>RADIUS PLUS</span>
      <h2 id="radius-plus-heading" style={{ margin: '.8rem 0 .3rem', fontSize: '1.45rem', lineHeight: 1.2 }}>Unlock every study tool</h2>
      <p style={{ margin: 0, color: c.subtext, fontSize: '.88rem', lineHeight: 1.5 }}>More requests, more modes and more room to work.</p>
      <ul style={{ listStyle: 'none', margin: '1.1rem 0', padding: 0, display: 'grid', gap: '.7rem' }}>
        {PLUS_PERKS.map(([title, detail]) => <li key={title} style={{ display: 'flex', gap: '.7rem', alignItems: 'flex-start' }}>
          <span aria-hidden="true" style={{ flex: '0 0 22px', height: 22, borderRadius: '50%', display: 'grid', placeItems: 'center', background: c.accentSoft, color: c.accent }}>
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none"><path d="M2 6.4 4.8 9 10 3.4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </span>
          <span style={{ fontSize: '.9rem', fontWeight: 650, lineHeight: 1.35 }}>{title}<span style={{ display: 'block', color: c.subtext, fontSize: '.76rem', fontWeight: 400 }}>{detail}</span></span>
        </li>)}
      </ul>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '.75rem', padding: '.85rem 1rem', borderRadius: 16, background: c.fill, border: `1px solid ${c.accent}`, marginBottom: '.8rem' }}>
        <span style={{ fontSize: '.85rem', fontWeight: 700 }}>30-day pass<span style={{ display: 'block', color: c.subtext, fontSize: '.73rem', fontWeight: 400 }}>No extra fees. No auto-renewal.</span></span>
        <span style={{ fontSize: '1.45rem', fontWeight: 800, whiteSpace: 'nowrap' }}>₦{PLUS_PRICE_NAIRA.toLocaleString()}</span>
      </div>
      {expiresAt && <p style={{ margin: '0 0 .8rem', color: c.subtext, fontSize: '.78rem' }}>Renew early and the new 30 days are added after your current expiry.</p>}
      <button onClick={onUpgrade} style={{ width: '100%', border: 0, borderRadius: 14, padding: '.95rem', backgroundImage: c.accentGrad, color: c.accentText, fontWeight: 800, fontSize: '1rem', boxShadow: `0 8px 24px ${c.accentGlow}` }}>Continue with Paystack</button>
      <p style={{ margin: '.7rem 0 0', display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '.35rem', fontSize: '.72rem', color: c.subtext }}>
        <svg aria-hidden="true" width="11" height="12" viewBox="0 0 11 12" fill="none" stroke="currentColor" strokeWidth="1.3"><rect x="1" y="5" width="9" height="6" rx="1.5" /><path d="M3 5V3.5a2.5 2.5 0 0 1 5 0V5" /></svg>
        Plus activates after payment is verified.
      </p>
      <button onClick={onClose} style={{ display: 'block', margin: '.35rem auto 0', padding: '.45rem 1rem', background: 'none', border: 0, color: c.subtext, fontSize: '.82rem' }}>Not now</button>
    </section>
  </div>
}
