import { getPalette } from './theme.js'
import { plusCheckoutNaira, PLUS_PRICE_NAIRA } from './planRules.js'

export function GoldStar() {
  return <span aria-label="RADIUS Plus feature" title="RADIUS Plus feature" style={{ color: '#f5c542', fontSize: '0.92em', marginLeft: '0.35rem' }}>★</span>
}

export function UpgradePrompt({ theme, accentColor, onClose, onUpgrade, expiresAt }) {
  const c = getPalette(theme, accentColor)
  const total = plusCheckoutNaira()
  return <div role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }} style={{ position: 'fixed', inset: 0, zIndex: 130, background: 'rgba(0,0,0,.64)', display: 'grid', placeItems: 'center', padding: '1rem' }}>
    <section role="dialog" aria-modal="true" aria-labelledby="radius-plus-heading" style={{ width: 'min(100%, 390px)', background: c.surface, color: c.text, border: `1px solid ${c.border}`, borderRadius: 22, padding: '1.35rem', boxShadow: '0 24px 80px rgba(0,0,0,.45)' }}>
      <button onClick={onClose} aria-label="Close upgrade prompt" style={{ float: 'right', color: c.subtext, background: 'none', border: 0, fontSize: '1.2rem' }}>×</button>
      <p style={{ margin: '0 0 .3rem', color: '#f5c542', fontWeight: 800 }}>★ RADIUS PLUS</p>
      <h2 id="radius-plus-heading" style={{ margin: '0 0 .5rem', fontSize: '1.35rem' }}>Unlock every study tool</h2>
      <p style={{ color: c.subtext, lineHeight: 1.55 }}>40 requests per hour, every mode, 30 memory entries, unlimited pinned chats, usage analytics and more.</p>
      <p style={{ fontSize: '1.05rem', fontWeight: 750 }}>₦{PLUS_PRICE_NAIRA.toLocaleString()} for 30 days <span style={{ display: 'block', color: c.subtext, fontSize: '.78rem', fontWeight: 400 }}>Approx. ₦{total.toLocaleString()} total including the estimated domestic card fee. No automatic renewal.</span></p>
      {expiresAt && <p style={{ color: c.subtext, fontSize: '.8rem' }}>Renew early and the new 30 days are added after your current expiry.</p>}
      <button onClick={onUpgrade} style={{ width: '100%', border: 0, borderRadius: 12, padding: '.85rem', background: 'linear-gradient(135deg,#f4cc54,#dca51a)', color: '#241900', fontWeight: 800, fontSize: '.95rem', cursor: 'pointer' }}>Continue to secure Paystack checkout</button>
      <p style={{ margin: '.7rem 0 0', textAlign: 'center', fontSize: '.7rem', color: c.subtext }}>Payment is verified before Plus is activated.</p>
    </section>
  </div>
}
