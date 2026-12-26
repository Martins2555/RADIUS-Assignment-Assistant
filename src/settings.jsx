import { useEffect, useState } from 'react'
import { RESPONSE_STYLES, SUBJECTS, accentColors, accentOrder, getPalette, hexToRgba } from './theme.js'
import { BackIcon, CameraIcon, FlameIcon, XSocialIcon } from './icons.jsx'
import { supabase } from './supabaseClient'
import { MemoryCard } from './memory.jsx'
import { GoldStar } from './plan.jsx'
import { XBonusCard } from './bonus.jsx'
import { TOOLS } from './constants.js'
import {
  DEFAULT_USAGE_DAYS, STATUS_LABELS, USAGE_DAY_OPTIONS, USAGE_LIMIT,
  buildUsageQuery, formatDurationMs, summarizeUsage,
} from './usageStats.js'
import { btnPrimary, styles } from './styles.js'
import { urlBase64ToUint8Array } from './helpers.js'
import { askConfirm, showNotice } from './dialogs.jsx'
import { useModalDialog } from './a11y.js'
import { GlassSelect } from './glassSelect.jsx'

// Filled in at build time (see vite.config.js): when this version of RADIUS was built.
const BUILD = typeof __BUILD_STAMP__ !== 'undefined' ? __BUILD_STAMP__ : null

// ---- PWA install prompt -----------------------------------------------------
// The browser fires this event once, early, so it is captured at module level
// and handed to the Settings "Install" card whenever that is on screen.
let deferredInstallPrompt = null

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault()
    deferredInstallPrompt = e
    window.dispatchEvent(new Event('radius-install-ready'))
  })
  window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null
    window.dispatchEvent(new Event('radius-install-ready'))
  })
}

function InstallCard({ c }) {
  const [canPrompt, setCanPrompt] = useState(!!deferredInstallPrompt)
  useEffect(() => {
    const sync = () => setCanPrompt(!!deferredInstallPrompt)
    window.addEventListener('radius-install-ready', sync)
    return () => window.removeEventListener('radius-install-ready', sync)
  }, [])

  const standalone =
    typeof window !== 'undefined' &&
    ((window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || window.navigator.standalone === true)
  if (standalone) return null

  const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent)
  const install = async () => {
    if (!deferredInstallPrompt) return
    deferredInstallPrompt.prompt()
    try { await deferredInstallPrompt.userChoice } catch (e) { /* ignore */ }
    deferredInstallPrompt = null
    setCanPrompt(false)
  }

  return (
    <SettingsCard c={c}>
      <p style={{ color: c.subtext, fontSize: '0.78rem', fontWeight: 'bold', letterSpacing: '0.04em', margin: '0 0 0.6rem' }}>INSTALL APP</p>
      <p style={{ margin: '0 0 0.7rem', fontSize: '0.88rem', lineHeight: '1.5', color: c.text }}>
        Add RADIUS to your home screen to open it full-screen like a normal app.
      </p>
      {canPrompt ? (
        <button
          type="button"
          onClick={install}
          style={{ padding: '0.65rem 1rem', borderRadius: '10px', border: 'none', backgroundColor: c.accent, backgroundImage: c.accentGrad, color: c.accentText, fontWeight: 'bold', fontSize: '0.88rem', cursor: 'pointer' }}
        >
          Install RADIUS
        </button>
      ) : (
        <p style={{ margin: 0, fontSize: '0.8rem', color: c.subtext, lineHeight: '1.5' }}>
          {isIOS
            ? 'On iPhone: tap the Share button in Safari, then "Add to Home Screen".'
            : 'Open your browser menu (the three dots) and tap "Install app" or "Add to Home screen".'}
        </p>
      )}
    </SettingsCard>
  )
}

export function AboutScreen({ theme, accentColor, onBack }) {
  const c = getPalette(theme, accentColor)
  const points = [
    { title: 'Understand, then answer', body: 'Every reply separates the explanation from the final answer, so you can follow the method before you read the result.' },
    { title: 'Quick follow-ups after every answer', body: 'Ask for a hint, a quiz, a summary, or the full solution with one tap - no need to retype your question.' },
    { title: 'Photograph your question', body: 'Upload a picture of a printed or handwritten question and RADIUS will read it and work through it with you.' },
    { title: 'Your work stays yours', body: 'Signed-in students get private history and uploads that only they can see.' },
  ]
  return (
    <div style={{ ...styles.settingsContainer, backgroundColor: c.bg, backgroundImage: userBackground && planInfo?.plan === 'plus' ? `linear-gradient(rgba(5,7,12,.72), rgba(5,7,12,.84)), url(\"${userBackground}\")` : c.bgGlow, backgroundSize: userBackground && planInfo?.plan === 'plus' ? 'cover' : undefined, backgroundAttachment: 'fixed', color: c.text }}>
      <div style={{ ...styles.topBar, position: 'sticky', top: 0, zIndex: 20, backgroundColor: 'var(--glass)', WebkitBackdropFilter: 'var(--blur)', backdropFilter: 'var(--blur)', borderBottom: '1px solid var(--glass-border)' }}>
        <button onClick={onBack} style={styles.iconBtn} aria-label="Back from About"><BackIcon color={c.text} /></button>
        <span style={{ fontWeight: 'bold' }}>About</span>
        <div style={{ width: '22px' }} />
      </div>
      <div style={{ padding: '0.5rem 0.2rem 2rem' }}>
        <h1 style={{ fontSize: '1.5rem', fontWeight: 'bold', margin: '0.5rem 0 0.8rem' }}>About RADIUS</h1>
        <p style={{ color: c.subtext, lineHeight: '1.6', margin: '0 0 1.5rem' }}>
          RADIUS is an academic assistant for university and college students. It covers mathematics, physics, chemistry,
          engineering, computer science, programming, biology, economics, business and English, and it is built around
          one idea: an answer is only useful if you understand how it was reached.
        </p>
        {points.map((p) => (
          <SettingsCard key={p.title} c={c}>
            <p style={{ fontWeight: 'bold', margin: '0 0 0.4rem' }}>{p.title}</p>
            <p style={{ color: c.subtext, fontSize: '0.88rem', margin: 0, lineHeight: '1.55' }}>{p.body}</p>
          </SettingsCard>
        ))}
        <SettingsCard c={c} style={{ backgroundColor: `${c.accent}14` }}>
          <p style={{ fontWeight: 'bold', margin: '0 0 0.4rem' }}>Using RADIUS honestly</p>
          <p style={{ color: c.subtext, fontSize: '0.88rem', margin: 0, lineHeight: '1.55' }}>
            RADIUS is a study tool. Check your institution's rules on assisted work, and always submit work you
            understand and can defend. RADIUS will tell you when it is unsure rather than invent facts, data or sources.
          </p>
        </SettingsCard>
      </div>
    </div>
  )
}

export function SettingsScreen({ session, theme, themePreference, setThemePreference, accentColor, setAccentColor, profile, onSaveNickname, onSavePreference, onAvatarChange, avatarInputRef, enterToSend, setEnterToSend, onDeleteAccount, onBack, onReplayTour, planInfo, onUpgrade, userBackground, onBackgroundFile, onClearBackground }) {
  const c = getPalette(theme, accentColor)
  const handleLogout = async () => {
    await supabase.auth.signOut()
  }

  return (
    <div style={{ ...styles.settingsContainer, backgroundColor: c.bg, backgroundImage: userBackground && planInfo?.plan === 'plus' ? `linear-gradient(rgba(5,7,12,.72), rgba(5,7,12,.84)), url(\"${userBackground}\")` : c.bgGlow, backgroundSize: userBackground && planInfo?.plan === 'plus' ? 'cover' : undefined, backgroundAttachment: 'fixed', color: c.text }}>
      <div style={{ ...styles.topBar, position: 'sticky', top: 0, zIndex: 20, backgroundColor: 'var(--glass)', WebkitBackdropFilter: 'var(--blur)', backdropFilter: 'var(--blur)', borderBottom: '1px solid var(--glass-border)' }}>
        <button onClick={onBack} style={styles.iconBtn} aria-label="Back from Settings"><BackIcon color={c.text} /></button>
        <span className="radius-display" style={{ fontWeight: 700, fontSize: '1.1rem' }}>Settings</span>
        <div style={{ width: '22px' }} />
      </div>

      <SettingsBody
        session={session}
        theme={theme}
        themePreference={themePreference}
        setThemePreference={setThemePreference}
        accentColor={accentColor}
        setAccentColor={setAccentColor}
        profile={profile}
        onSaveNickname={onSaveNickname}
        onSavePreference={onSavePreference}
        onAvatarChange={onAvatarChange}
        avatarInputRef={avatarInputRef}
        enterToSend={enterToSend}
        setEnterToSend={setEnterToSend}
        onDeleteAccount={onDeleteAccount}
        onLogout={handleLogout}
        onReplayTour={onReplayTour}
        planInfo={planInfo}
        onUpgrade={onUpgrade}
        userBackground={userBackground}
        onBackgroundFile={onBackgroundFile}
        onClearBackground={onClearBackground}
        c={c}
      />
    </div>
  )
}

function SettingsCard({ c, children, style }) {
  return (
    <div style={{ backgroundColor: 'var(--glass)', border: '1px solid var(--glass-border)', borderRadius: '20px', padding: '1.2rem', marginBottom: '1rem', boxShadow: '0 8px 24px rgba(0,0,0,0.14)', ...style }}>
      {children}
    </div>
  )
}

function SettingsBody({ session, theme, themePreference, setThemePreference, accentColor, setAccentColor, profile, onSaveNickname, onSavePreference, onAvatarChange, avatarInputRef, enterToSend, setEnterToSend, onDeleteAccount, onLogout, onReplayTour, planInfo, onUpgrade, userBackground, onBackgroundFile, onClearBackground, c }) {
  const [nicknameDraft, setNicknameDraft] = useState(profile?.nickname || '')
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState('')
  const plusDaysRemaining = planInfo?.expires_at ? Math.ceil((Date.parse(planInfo.expires_at) - Date.now()) / 86400000) : null

  const handleDeleteClick = async () => {
    if (!(await askConfirm({ title: 'Delete your account?', message: 'Your account and everything in it, including your chats and saved files, will be permanently deleted. This cannot be undone.', confirmText: 'Delete account', danger: true }))) return
    setDeleting(true)
    setDeleteError('')
    try {
      await onDeleteAccount()
    } catch (e) {
      setDeleteError(e.message || 'Your account could not be deleted. Please try again.')
    } finally {
      setDeleting(false)
    }
  }

  const nicknameChanged = nicknameDraft.trim() && nicknameDraft.trim() !== (profile?.nickname || '')
  const initial = (profile?.nickname || session.user.email || '?')[0].toUpperCase()

  return (
    <div style={{ padding: '1.2rem 1rem 2rem' }}>
      {/* Profile header */}
      <SettingsCard c={c} style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
        <div style={{ position: 'relative', flexShrink: 0 }}>
          <div
            onClick={() => avatarInputRef.current?.click()}
            role="button"
            tabIndex={0}
            aria-label="Change profile picture"
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); avatarInputRef.current?.click() } }}
            style={{
              width: '64px',
              height: '64px',
              borderRadius: '50%',
              backgroundColor: c.accent,
              backgroundImage: profile?.avatar_url ? `url(${profile.avatar_url})` : c.accentGrad,
              backgroundSize: 'cover',
              backgroundPosition: 'center',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: c.accentText,
              fontSize: '1.4rem',
              fontWeight: 'bold',
              cursor: 'pointer',
              border: `2px solid ${c.border}`,
            }}
          >
            {!profile?.avatar_url && initial}
          </div>
          <div
            onClick={() => avatarInputRef.current?.click()}
            aria-hidden="true"
            style={{
              position: 'absolute',
              bottom: -2,
              right: -2,
              width: '24px',
              height: '24px',
              borderRadius: '50%',
              backgroundColor: c.bg,
              border: `1.5px solid ${c.border}`,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
            }}
          >
            <CameraIcon color={c.text} />
          </div>
          <input ref={avatarInputRef} type="file" accept="image/*" onChange={onAvatarChange} style={{ display: 'none' }} />
        </div>

        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: 'flex', gap: '0.5rem' }}>
            <input
              value={nicknameDraft}
              onChange={(e) => setNicknameDraft(e.target.value)}
              placeholder="Add a nickname"
              style={{
                flex: 1,
                minWidth: 0,
                padding: '0.5rem 0.7rem',
                borderRadius: '8px',
                border: `1px solid ${c.border}`,
                backgroundColor: c.bg,
                color: c.text,
                fontSize: '0.9rem',
                outline: 'none',
              }}
            />
            {nicknameChanged && (
              <button
                onClick={() => onSaveNickname(nicknameDraft.trim())}
                style={{ padding: '0.5rem 0.8rem', borderRadius: '8px', border: 'none', backgroundColor: c.accent, backgroundImage: c.accentGrad, color: c.accentText, fontWeight: 'bold', fontSize: '0.85rem', cursor: 'pointer' }}
              >
                Save
              </button>
            )}
          </div>
          <p style={{ color: c.subtext, fontSize: '0.78rem', margin: '0.5rem 0 0', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {session.user.email}
          </p>
        </div>
      </SettingsCard>

      {/* Streak */}
      <SettingsCard c={c} style={{ display: 'flex', alignItems: 'center', gap: '0.7rem' }}>
        <div style={{ width: '38px', height: '38px', borderRadius: '10px', backgroundColor: `${c.accent}22`, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
          <FlameIcon color={c.accent} />
        </div>
        <div>
          <p style={{ margin: 0, fontWeight: 'bold', color: c.text, fontSize: '0.95rem' }}>
            {profile?.streak_count > 0 ? `${profile.streak_count}-day streak` : 'No streak yet'}
          </p>
          <p style={{ margin: '2px 0 0', color: c.subtext, fontSize: '0.78rem' }}>Use RADIUS at least once a day to keep it going. Just for you — not shared or ranked.</p>
        </div>
      </SettingsCard>

      {/* Appearance */}
      <SettingsCard c={c}>
        <p style={{ color: c.subtext, fontSize: '0.78rem', fontWeight: 'bold', letterSpacing: '0.04em', margin: '0 0 0.7rem' }}>APPEARANCE</p>
        <div style={{ display: 'flex', backgroundColor: c.surfaceAlt, borderRadius: '14px', padding: '4px', border: `1px solid ${c.border}` }}>
          {[
            { key: 'dark', label: '🌙 Dark' },
            { key: 'light', label: '☀️ Light' },
            { key: 'system', label: '📱 System' },
          ].map((opt) => (
            <button
              key={opt.key}
              onClick={() => setThemePreference(opt.key)}
              style={{
                flex: 1,
                padding: '0.6rem 0',
                borderRadius: '11px',
                border: 'none',
                backgroundColor: themePreference === opt.key ? c.accent : 'transparent', backgroundImage: themePreference === opt.key ? c.accentGrad : 'none',
                color: themePreference === opt.key ? c.accentText : c.subtext,
                fontWeight: themePreference === opt.key ? 700 : 500,
                fontSize: '0.82rem',
                cursor: 'pointer',
                transition: 'background-color 0.15s',
              }}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <p style={{ color: c.subtext, fontSize: '0.78rem', fontWeight: 'bold', letterSpacing: '0.04em', margin: '1.3rem 0 0.5rem' }}>ANSWER LENGTH</p>
        <GlassSelect
          title="Answer length"
          c={c}
          value={profile?.response_style || 'balanced'}
          options={RESPONSE_STYLES}
          onChange={(v) => onSavePreference('response_style', v)}
        />

        <p style={{ color: c.subtext, fontSize: '0.78rem', fontWeight: 'bold', letterSpacing: '0.04em', margin: '1.3rem 0 0.5rem' }}>DEFAULT SUBJECT</p>
        <GlassSelect
          title="Default subject"
          c={c}
          value={profile?.preferred_subject || 'auto'}
          options={SUBJECTS}
          onChange={(v) => onSavePreference('preferred_subject', v)}
        />

        <p style={{ color: c.subtext, fontSize: '0.78rem', fontWeight: 'bold', letterSpacing: '0.04em', margin: '1.3rem 0 0.5rem' }}>DIAGRAMS</p>
        <div onClick={() => onSavePreference('always_diagrams', profile?.always_diagrams === false)} role="switch" tabIndex={0} aria-checked={profile?.always_diagrams !== false} aria-label="Always draw diagrams" onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSavePreference('always_diagrams', profile?.always_diagrams === false) } }} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', cursor: 'pointer', gap: '0.8rem' }}>
          <div>
            <p style={{ margin: 0, fontSize: '0.9rem', color: c.text }}>Always draw diagrams</p>
            <p style={{ margin: '0.2rem 0 0', fontSize: '0.76rem', color: c.subtext }}>Draw a diagram for physics and engineering questions, like pulleys, circuits, beams, lenses and forces, even when you do not ask</p>
          </div>
          <div style={{ width: '46px', height: '26px', borderRadius: '13px', backgroundColor: profile?.always_diagrams !== false ? c.accent : c.surfaceAlt, position: 'relative', flexShrink: 0, transition: 'background-color 0.2s' }}>
            <div style={{ position: 'absolute', top: '3px', left: profile?.always_diagrams !== false ? '23px' : '3px', width: '20px', height: '20px', borderRadius: '50%', backgroundColor: '#fff', transition: 'left 0.2s' }} />
          </div>
        </div>

        <p style={{ color: c.subtext, fontSize: '0.78rem', fontWeight: 'bold', letterSpacing: '0.04em', margin: '1.3rem 0 0.7rem' }}>CHAT COLOR</p>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.55rem' }}>
          {accentOrder.map((key) => (
            <button
              key={key}
              onClick={() => { if (!planInfo?.plan || planInfo.plan === 'free') { if (!['green', 'blue'].includes(key)) { onUpgrade?.(); return } } setAccentColor(key) }}
              aria-label={accentColors[key].label}
              title={`${accentColors[key].label}${!planInfo?.plan || planInfo.plan === 'free' ? ' (RADIUS Plus)' : ''}`}
              style={{
                width: '34px',
                height: '34px',
                position: 'relative',
                borderRadius: '50%',
                border: accentColor === key ? `2.5px solid ${c.text}` : '2.5px solid transparent',
                padding: 0,
                cursor: 'pointer',
                backgroundColor: 'transparent',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <span style={{ width: '24px', height: '24px', borderRadius: '50%', backgroundImage: `linear-gradient(135deg, ${accentColors[key][theme] || accentColors[key].dark}, ${accentColors[key][theme === 'light' ? 'light2' : 'dark2']})`, boxShadow: `0 3px 10px ${hexToRgba(accentColors[key][theme] || accentColors[key].dark, 0.45)}`, display: 'block' }} />
              {!planInfo?.plan || (planInfo.plan === 'free' && !['green', 'blue'].includes(key)) ? <span aria-hidden="true" style={{ position: 'absolute', right: '-3px', top: '-5px', color: '#e5ad27', fontSize: '.65rem' }}>★</span> : null}
            </button>
          ))}
        </div>
        <p style={{ color: c.subtext, fontSize: '0.75rem', marginTop: '0.7rem' }}>Green and blue are free. Other colors are marked for RADIUS Plus.</p>
      </SettingsCard>

      <SettingsCard c={c}>
        <p style={{ color: c.subtext, fontSize: '0.78rem', fontWeight: 'bold', letterSpacing: '0.04em', margin: '0 0 0.55rem' }}>BACKGROUND PICTURE</p>
        <p style={{ color: c.subtext, fontSize: '0.8rem', lineHeight: 1.45, margin: '0 0 0.8rem' }}>Choose a picture from this device’s gallery. It stays on this device and is not uploaded.</p>
        <input id="radius-local-background" type="file" accept="image/*" style={{ display: 'none' }} onChange={(e) => { const file = e.target.files?.[0]; if (file) onBackgroundFile?.(file); e.target.value = '' }} />
        <button type="button" onClick={() => { if (planInfo?.plan !== 'plus') { onUpgrade?.(); return } document.getElementById('radius-local-background')?.click() }} style={{ ...styles.chipBtn, borderColor: c.border, color: c.text }}>
          {planInfo?.plan === 'plus' ? (userBackground ? 'Change background picture' : 'Choose from gallery') : <>Choose from gallery <GoldStar /></>}
        </button>
        {userBackground && planInfo?.plan === 'plus' && <button type="button" onClick={onClearBackground} style={{ ...styles.chipBtn, marginLeft: '.5rem', borderColor: c.border, color: c.text }}>Remove</button>}
      </SettingsCard>

      {/* Notifications */}
      <NotificationsCard c={c} session={session} />

      {/* Messaging */}
      <SettingsCard c={c}>
        <p style={{ color: c.subtext, fontSize: '0.78rem', fontWeight: 'bold', letterSpacing: '0.04em', margin: '0 0 0.7rem' }}>MESSAGING</p>
        <div
          onClick={() => setEnterToSend(!enterToSend)}
          role="switch"
          tabIndex={0}
          aria-checked={!!enterToSend}
          aria-label="Enter key sends message"
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setEnterToSend(!enterToSend) } }}
          style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', cursor: 'pointer' }}
        >
          <div>
            <p style={{ margin: 0, fontSize: '0.9rem', color: c.text }}>Enter key sends message</p>
            <p style={{ margin: '0.25rem 0 0', fontSize: '0.78rem', color: c.subtext }}>
              {enterToSend ? 'Enter sends — Shift+Enter for a new line' : 'Enter starts a new line — tap send to submit'}
            </p>
          </div>
          <span
            style={{
              width: '42px',
              height: '24px',
              borderRadius: '12px',
              backgroundColor: enterToSend ? c.accent : c.border,
              position: 'relative',
              flexShrink: 0,
              transition: 'background-color 0.15s ease',
            }}
          >
            <span
              style={{
                position: 'absolute',
                top: '2px',
                left: enterToSend ? '20px' : '2px',
                width: '20px',
                height: '20px',
                borderRadius: '50%',
                backgroundColor: '#fff',
                transition: 'left 0.15s ease',
              }}
            />
          </span>
        </div>
      </SettingsCard>

      <MemoryCard c={c} session={session} planInfo={planInfo} onUpgrade={onUpgrade} />

      {planInfo?.plan === 'plus' ? <UsageCard c={c} session={session} /> : (
        <SettingsCard c={c}>
          <button type="button" onClick={() => onUpgrade?.()} style={{ border: 0, padding: 0, background: 'none', color: c.text, cursor: 'pointer', fontWeight: 700 }}>Usage analytics <GoldStar /></button>
          <p style={{ margin: '.45rem 0 0', color: c.subtext, fontSize: '.78rem' }}>Included with RADIUS Plus.</p>
        </SettingsCard>
      )}
      <XBonusCard c={c} session={session} planInfo={planInfo} />

      {/* Guided tour */}
      <SettingsCard c={c}>
        <p style={{ color: c.subtext, fontSize: '0.78rem', fontWeight: 'bold', letterSpacing: '0.04em', margin: '0 0 0.6rem' }}>GUIDED TOUR</p>
        <p style={{ margin: '0 0 0.85rem', fontSize: '0.86rem', color: c.text, lineHeight: 1.5 }}>
          New to RADIUS or want a refresher? Replay the tour of all 16 tools.
        </p>
        <button
          type="button"
          onClick={() => onReplayTour && onReplayTour()}
          style={{ ...styles.chipBtn, borderColor: c.accent, color: c.accent, fontWeight: 700, cursor: 'pointer' }}
        >
          Replay tour
        </button>
      </SettingsCard>

      {/* Install as an app */}
      <InstallCard c={c} />

      {/* Membership */}
      <SettingsCard c={c} style={{ padding: 0, overflow: 'hidden' }}>
        <button
          onClick={() => onUpgrade?.()}
          style={{
            width: '100%',
            padding: '1rem 1.2rem',
            border: 'none',
            background: `linear-gradient(135deg, ${c.accent}26, transparent)`,
            color: c.text,
            fontWeight: 'bold',
            fontSize: '0.95rem',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <span>{planInfo?.plan === 'plus' ? '★ RADIUS Plus' : '★ Upgrade to RADIUS Plus'}</span>
          <span style={{ fontSize: '0.75rem', color: c.subtext, fontWeight: 'normal' }}>{planInfo?.plan === 'plus' ? 'Renew' : '₦1,999 / 30 days'}</span>
        </button>
        {planInfo?.plan === 'plus' && planInfo.expires_at && (
          <p style={{ margin: '0 1rem 0.8rem', fontSize: '0.78rem', color: c.subtext }}>
            {plusDaysRemaining <= 3 ? `Plus expires in ${Math.max(0, plusDaysRemaining)} day${plusDaysRemaining === 1 ? '' : 's'}. Renew now to add another 30 days.` : `Plus active until ${new Date(planInfo.expires_at).toLocaleDateString()}.`}
          </p>
        )}
      </SettingsCard>

      {/* Socials */}
      <SettingsCard c={c}>
        <p style={{ color: c.subtext, fontSize: '0.78rem', fontWeight: 'bold', letterSpacing: '0.04em', margin: '0 0 0.7rem' }}>OFFICIAL HANDLES</p>
        <a
          href="https://x.com/RadiusAI"
          target="_blank"
          rel="noreferrer"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '0.7rem',
            padding: '0.7rem',
            borderRadius: '10px',
            backgroundColor: c.bg,
            border: `1px solid ${c.border}`,
            color: c.text,
            textDecoration: 'none',
            fontSize: '0.9rem',
          }}
        >
          <div style={{ width: '30px', height: '30px', borderRadius: '50%', backgroundColor: theme === 'dark' ? '#fff' : '#000', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
            <XSocialIcon color={theme === 'dark' ? '#000' : '#fff'} />
          </div>
          <span>@RadiusAI on X</span>
        </a>
      </SettingsCard>

      <SettingsCard c={c} style={{ borderColor: '#ef444455' }}>
        <p style={{ color: '#ef4444', fontWeight: 'bold', fontSize: '0.9rem', margin: '0 0 0.4rem' }}>Delete account</p>
        <p style={{ color: c.subtext, fontSize: '0.82rem', margin: '0 0 0.8rem', lineHeight: '1.5' }}>
          This permanently removes your conversations, uploads, and sign-in. This cannot be undone.
        </p>
        {deleteError && <p style={{ color: 'var(--warn, #fbbf24)', fontSize: '0.82rem', margin: '0 0 0.6rem' }}>{deleteError}</p>}
        <button
          onClick={handleDeleteClick}
          disabled={deleting}
          style={{ padding: '0.6rem 1rem', borderRadius: '8px', border: '1.5px solid #ef4444', backgroundColor: 'transparent', color: '#ef4444', fontWeight: 'bold', fontSize: '0.85rem', cursor: 'pointer', opacity: deleting ? 0.6 : 1 }}
        >
          {deleting ? 'Deleting...' : 'Delete my account'}
        </button>
      </SettingsCard>

      <button onClick={onLogout} style={{ ...styles.logoutBtn, borderColor: c.border, color: '#ef4444', width: '100%', boxSizing: 'border-box' }}>
        Log Out
      </button>
      <p style={{ color: c.subtext, fontSize: '0.72rem', textAlign: 'center', margin: '1rem 0 0', opacity: 0.8 }}>
        {BUILD ? `RADIUS build ${BUILD.code} \u00b7 ${BUILD.time}` : 'RADIUS (test build)'}
      </p>
      {BUILD && (
        <p style={{ color: c.subtext, fontSize: '0.68rem', textAlign: 'center', margin: '0.2rem 0 0', opacity: 0.6 }}>
          Updated {BUILD.date}, {BUILD.time} (Nigeria time)
        </p>
      )}
    </div>
  )
}

const USAGE_TOOL_LABELS = Object.fromEntries(TOOLS.map((t) => [t.id, t.label]))
const ACTION_KIND_LABELS = { regen: 'Regenerate', explain: 'Explain', hint: 'Hint', quiz: 'Quiz', summary: 'Summary', solution: 'Show solution' }
const STATUS_CARD_LABELS = {
  ok: 'OK',
  partial: 'Partial',
  failed: 'Failed',
  rate_limited: 'Rate limited',
  locked: 'Locked',
  other: 'Other',
}

// Mirrors MemoryCard: on the main Settings list it is just a compact, tappable
// card ("See more details ›") that never loads request_logs on its own. Tapping it
// (or pressing Enter/Space) opens the same kind of focus-trapped modal dialog with
// the 7 / 30 day buttons and the full breakdown inside.
export function UsageCard({ c, session }) {
  const [open, setOpen] = useState(false)
  const [days, setDays] = useState(DEFAULT_USAGE_DAYS)
  const [reloadKey, setReloadKey] = useState(0)
  const [status, setStatus] = useState('idle')
  const [summary, setSummary] = useState(null)
  const [truncated, setTruncated] = useState(false)
  const dialogRef = useModalDialog(open, () => setOpen(false), {})

  useEffect(() => {
    if (!open) return undefined
    let cancelled = false
    async function load() {
      if (!session?.user?.id) {
        setStatus('error')
        setSummary(null)
        return
      }
      setStatus('loading')
      try {
        const query = buildUsageQuery(supabase.from('request_logs'), {
          userId: session.user.id,
          days,
          limit: USAGE_LIMIT,
        })
        const { data, error } = await query
        if (cancelled) return
        if (error) {
          const msg = String(error.message || '').toLowerCase()
          const code = String(error.code || '')
          const missing = code === '42P01' || code === 'PGRST205' || code === '42501'
            || msg.includes('request_logs') || msg.includes('does not exist')
            || msg.includes('permission denied') || msg.includes('row-level security')
          setStatus(missing ? 'unavailable' : 'error')
          setSummary(null)
          return
        }
        const rows = Array.isArray(data) ? data : []
        setSummary(summarizeUsage(rows, { toolLabels: USAGE_TOOL_LABELS }))
        setTruncated(rows.length >= USAGE_LIMIT)
        setStatus('ready')
      } catch (e) {
        if (cancelled) return
        setSummary(null)
        setStatus('error')
      }
    }
    load()
    return () => { cancelled = true }
  }, [open, days, reloadKey, session?.user?.id])

  const smallBtn = (active) => ({
    ...styles.chipBtn,
    fontSize: '0.74rem',
    padding: '0.3rem 0.65rem',
    borderColor: active ? c.accent : c.border,
    color: active ? c.accentText : c.text,
    backgroundColor: active ? c.accent : 'transparent',
    backgroundImage: active ? c.accentGrad : 'none',
  })
  const small = { ...styles.chipBtn, padding: '0.3rem 0.7rem', fontSize: '0.74rem', borderColor: c.border, color: c.text, flexShrink: 0 }

  return (
    <>
      <div
        role="button"
        tabIndex={0}
        aria-haspopup="dialog"
        aria-label="Open usage analytics"
        onClick={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            setOpen(true)
          }
        }}
        style={{ backgroundColor: 'var(--glass)', border: '1px solid var(--glass-border)', borderRadius: '20px', padding: '1.2rem', marginBottom: '1rem', cursor: 'pointer' }}
      >
        <p style={{ color: c.subtext, fontSize: '0.78rem', fontWeight: 'bold', letterSpacing: '0.04em', margin: 0 }}>USAGE ANALYTICS</p>
        <p style={{ color: c.subtext, fontSize: '0.8rem', lineHeight: 1.5, margin: '0.5rem 0 0' }}>
          How your questions, tools and replies have been doing over the last few weeks.
        </p>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '0.7rem', fontSize: '0.85rem', fontWeight: 600, color: c.text }}>
          <span>See more details</span>
          <span style={{ color: c.subtext, fontSize: '1.3rem', lineHeight: 1 }}>{'›'}</span>
        </div>
      </div>

      {open && (
        <div
          onClick={() => setOpen(false)}
          style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(0,0,0,0.5)', WebkitBackdropFilter: 'blur(16px)', backdropFilter: 'blur(16px)', zIndex: 200, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1.2rem' }}
        >
          <div
            ref={dialogRef}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-label="Usage analytics"
            onClick={(e) => e.stopPropagation()}
            style={{ backgroundColor: 'var(--glass-strong)', WebkitBackdropFilter: 'var(--blur-heavy)', backdropFilter: 'var(--blur-heavy)', border: '1px solid var(--glass-border)', borderRadius: '22px', padding: '1.2rem', maxWidth: '420px', width: '100%', maxHeight: '82vh', display: 'flex', flexDirection: 'column', boxSizing: 'border-box', color: c.text }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.6rem', flexShrink: 0 }}>
              <p style={{ fontSize: '1.05rem', fontWeight: 'bold', margin: 0 }}>Usage analytics</p>
              <button type="button" aria-label="Close usage analytics" style={small} onClick={() => setOpen(false)}>{'✕'}</button>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', marginTop: '0.75rem', flexWrap: 'wrap', flexShrink: 0 }}>
              <div style={{ display: 'flex', gap: '0.35rem' }} role="group" aria-label="Usage time window">
                {USAGE_DAY_OPTIONS.map((d) => (
                  <button key={d} type="button" aria-pressed={days === d} onClick={() => setDays(d)} style={smallBtn(days === d)}>
                    {d} days
                  </button>
                ))}
              </div>
              <button type="button" onClick={() => setReloadKey((k) => k + 1)} style={small}>Refresh</button>
            </div>
            <p style={{ color: c.subtext, fontSize: '0.75rem', lineHeight: 1.5, margin: '0.55rem 0 0.85rem', flexShrink: 0 }}>
              Uses only counts and short labels — never what you typed or the answers themselves.
            </p>

            <div style={{ overflowY: 'auto', WebkitOverflowScrolling: 'touch', minHeight: 0 }}>
              {status === 'loading' && (
                <p role="status" style={{ margin: 0, fontSize: '0.84rem', color: c.subtext }}>Loading your usage stats...</p>
              )}

              {status === 'unavailable' && (
                <div>
                  <p role="status" style={{ margin: 0, fontSize: '0.84rem', color: c.subtext, lineHeight: 1.5 }}>
                    Usage logging is not set up on this server yet (the request_logs table or its read policy may not be available). Your chats and study tools still work normally.
                  </p>
                </div>
              )}

              {status === 'error' && (
                <p role="alert" style={{ margin: 0, fontSize: '0.84rem', color: c.text, lineHeight: 1.5 }}>
                  Could not load your usage stats right now. Check your connection and tap Retry.
                </p>
              )}

              {status !== 'loading' && (status === 'unavailable' || status === 'error') && (
                <button
                  type="button"
                  onClick={() => setReloadKey((k) => k + 1)}
                  style={{ ...smallBtn(false), marginTop: '0.75rem' }}
                >
                  Retry
                </button>
              )}

              {status === 'ready' && summary && summary.total === 0 && (
                <p style={{ margin: 0, fontSize: '0.84rem', color: c.subtext, lineHeight: 1.5 }}>
                  No requests were recorded in the last {days} days yet. Once you send assignment questions, their counts and outcomes will show up here.
                </p>
              )}

              {status === 'ready' && summary && summary.total > 0 && (
                <div>
                  <div style={{ display: 'flex', gap: '0.7rem', marginBottom: '0.8rem' }}>
                    <div style={{ flex: 1, padding: '0.7rem', borderRadius: '12px', border: `1px solid ${c.border}`, backgroundColor: c.bg }}>
                      <p style={{ margin: 0, fontSize: '0.72rem', color: c.subtext }}>Total requests</p>
                      <p style={{ margin: '0.2rem 0 0', fontSize: '1.4rem', fontWeight: 800, color: c.text }}>{summary.total}</p>
                    </div>
                    <div style={{ flex: 1, padding: '0.7rem', borderRadius: '12px', border: `1px solid ${c.border}`, backgroundColor: c.bg }}>
                      <p style={{ margin: '0', fontSize: '0.72rem', color: c.subtext }}>Fully OK replies</p>
                      <p style={{ margin: '0.2rem 0 0', fontSize: '1.4rem', fontWeight: 800, color: c.accent }}>{summary.successPercent}%</p>
                      <p style={{ margin: 0, fontSize: '0.7rem', color: c.subtext }}>({summary.statusCounts.ok} of {summary.total})</p>
                    </div>
                  </div>

                  <p style={{ margin: '0 0 0.4rem', fontSize: '0.75rem', fontWeight: 700, color: c.subtext }}>OUTCOMES</p>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '0.4rem', marginBottom: '0.9rem' }}>
                    {Object.keys(STATUS_CARD_LABELS).map((k) => (
                      <div key={k} style={{ padding: '0.45rem 0.5rem', borderRadius: '10px', border: `1px solid ${c.border}`, backgroundColor: c.bg }}>
                        <p style={{ margin: 0, fontSize: '1rem', fontWeight: 700, color: c.text }}>{summary.statusCounts[k]}</p>
                        <p title={STATUS_LABELS[k]} style={{ margin: 0, fontSize: '0.68rem', color: c.subtext, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{STATUS_CARD_LABELS[k]}</p>
                      </div>
                    ))}
                  </div>

                  {summary.latency.ok && (
                    <p style={{ margin: '0 0 0.9rem', fontSize: '0.8rem', color: c.text }}>
                      Median OK reply time: <strong>{formatDurationMs(summary.latency.ok.median)}</strong>{' '}
                      <span style={{ color: c.subtext, fontSize: '0.74rem' }}>(over {summary.latency.ok.count} timed OK {summary.latency.ok.count === 1 ? 'reply' : 'replies'})</span>
                    </p>
                  )}

                  <p style={{ margin: '0 0 0.4rem', fontSize: '0.75rem', fontWeight: 700, color: c.subtext }}>PER TOOL</p>
                  <div style={{ marginBottom: '0.9rem' }}>
                    {summary.tools.map((t) => (
                      <div key={t.key} style={{ marginBottom: '0.45rem' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem', color: c.text, marginBottom: '0.2rem' }}>
                          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{t.label}</span>
                          <span style={{ color: c.subtext, flexShrink: 0 }}>{t.count} ({t.sharePercent}%)</span>
                        </div>
                        <div style={{ height: '5px', borderRadius: '3px', backgroundColor: c.bg, overflow: 'hidden' }}>
                          <div style={{ height: '100%', width: `${Math.min(100, t.sharePercent)}%`, backgroundColor: c.accent, borderRadius: '3px' }} />
                        </div>
                      </div>
                    ))}
                  </div>

                  {summary.actionKinds.length > 0 && (
                    <p style={{ margin: '0 0 0.9rem', fontSize: '0.78rem', color: c.subtext, lineHeight: 1.6 }}>
                      <strong style={{ color: c.text }}>Quick actions used: </strong>
                      {summary.actionKinds.map((a) => `${ACTION_KIND_LABELS[a.kind] || a.kind}: ${a.count}`).join(' · ')}
                    </p>
                  )}

                  <p style={{ margin: '0 0 0.4rem', fontSize: '0.75rem', fontWeight: 700, color: c.subtext }}>BY PROVIDER</p>
                  {summary.providers.rows.length === 0 ? (
                    <p style={{ margin: '0 0 0.5rem', fontSize: '0.8rem', color: c.subtext }}>No AI provider was reached in this window.</p>
                  ) : (
                    <div style={{ marginBottom: '0.5rem' }}>
                      {summary.providers.rows.map((p) => (
                        <p key={p.key} style={{ margin: '0 0 0.35rem', fontSize: '0.82rem', color: c.text }}>
                          {p.label}: <strong>{p.count}</strong>{' '}
                          <span style={{ color: c.subtext, fontSize: '0.75rem' }}>({p.sharePercent}% of provider-recorded · {p.okPercent}% fully OK)</span>
                        </p>
                      ))}
                    </div>
                  )}
                  {summary.providers.unattributedTotal > 0 && (
                    <p style={{ margin: '0 0 0.5rem', padding: '0.55rem 0.7rem', borderRadius: '10px', border: `1px solid ${c.border}`, backgroundColor: c.bg, fontSize: '0.76rem', color: c.subtext, lineHeight: 1.5 }}>
                      No provider recorded: <strong style={{ color: c.text }}>{summary.providers.unattributedTotal}</strong> request(s).
                      Requests that failed before a model ran, hit the hourly rate limit ({summary.statusCounts.rate_limited}), or hit the free daily limit ({summary.statusCounts.locked}) are logged with no provider, so they are never counted against any AI model above.
                    </p>
                  )}

                  {truncated && (
                    <p style={{ margin: 0, fontSize: '0.72rem', color: c.subtext }}>Showing the latest {USAGE_LIMIT} requests in this window.</p>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  )
}

function NotificationsCard({ c, session }) {
  const vapid = import.meta.env.VITE_VAPID_PUBLIC_KEY
  const supported = typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
  const isIos = typeof navigator !== 'undefined' && /iphone|ipad|ipod/i.test(navigator.userAgent)
  const standalone = typeof window !== 'undefined' && (window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true)
  const [permission, setPermission] = useState(supported ? Notification.permission : 'denied')
  const [subscribed, setSubscribed] = useState(false)
  const [replies, setReplies] = useState(true)
  const [reminders, setReminders] = useState(true)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')

  useEffect(() => {
    if (!supported) return
    let cancelled = false
    ;(async () => {
      try {
        const reg = await navigator.serviceWorker.ready
        const sub = await reg.pushManager.getSubscription()
        if (cancelled) return
        setSubscribed(!!sub)
        if (sub) {
          const { data } = await supabase.from('push_subscriptions').select('notify_replies, notify_reminders').eq('endpoint', sub.endpoint).maybeSingle()
          if (!cancelled && data) {
            setReplies(data.notify_replies !== false)
            setReminders(data.notify_reminders !== false)
          }
        }
      } catch (e) { /* ignore */ }
    })()
    return () => { cancelled = true }
  }, [supported])

  const enable = async () => {
    setBusy(true)
    setNote('')
    try {
      if (!vapid) throw new Error('Notifications are not set up on the server yet.')
      const perm = await Notification.requestPermission()
      setPermission(perm)
      if (perm !== 'granted') throw new Error('Notifications are blocked. Allow them for RADIUS in your browser or phone settings.')
      const reg = await navigator.serviceWorker.ready
      let sub = await reg.pushManager.getSubscription()
      if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(vapid) })
      const json = sub.toJSON()
      const { error } = await supabase.from('push_subscriptions').upsert(
        { user_id: session.user.id, endpoint: json.endpoint, p256dh: json.keys.p256dh, auth: json.keys.auth, notify_replies: true, notify_reminders: true, user_agent: (navigator.userAgent || '').slice(0, 200) },
        { onConflict: 'endpoint' }
      )
      if (error) throw new Error('Could not save this device. Has the latest database update been run?')
      setSubscribed(true)
      setReplies(true)
      setReminders(true)
      localStorage.setItem('radius-notify-replies', 'true')
    } catch (e) {
      setNote(e.message || 'Could not turn notifications on.')
    }
    setBusy(false)
  }

  const disable = async () => {
    setBusy(true)
    try {
      const reg = await navigator.serviceWorker.ready
      const sub = await reg.pushManager.getSubscription()
      if (sub) {
        await supabase.from('push_subscriptions').delete().eq('endpoint', sub.endpoint)
        await sub.unsubscribe()
      }
      setSubscribed(false)
    } catch (e) {
      setNote('Could not turn notifications off. Try again.')
    }
    setBusy(false)
  }

  const setPref = async (field, value) => {
    if (field === 'notify_replies') { setReplies(value); localStorage.setItem('radius-notify-replies', String(value)) }
    else setReminders(value)
    try {
      const reg = await navigator.serviceWorker.ready
      const sub = await reg.pushManager.getSubscription()
      if (sub) await supabase.from('push_subscriptions').update({ [field]: value }).eq('endpoint', sub.endpoint)
    } catch (e) { /* ignore */ }
  }

  const sendTest = async () => {
    try {
      const reg = await navigator.serviceWorker.ready
      await reg.showNotification('RADIUS notifications work', { body: 'You will see alerts like this when your answers are ready.', icon: '/logo.png', badge: '/logo.png', tag: 'radius-test' })
    } catch (e) {
      setNote('Could not show a test notification.')
    }
  }

  const switchRow = (label, hint, value, onChange) => (
    <div onClick={() => onChange(!value)} role="switch" tabIndex={0} aria-checked={!!value} aria-label={label} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onChange(!value) } }} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', cursor: 'pointer', marginTop: '0.8rem', gap: '0.8rem' }}>
      <div>
        <p style={{ margin: 0, fontSize: '0.9rem', color: c.text }}>{label}</p>
        <p style={{ margin: '0.2rem 0 0', fontSize: '0.76rem', color: c.subtext }}>{hint}</p>
      </div>
      <div style={{ width: '46px', height: '26px', borderRadius: '13px', backgroundColor: value ? c.accent : c.surfaceAlt, position: 'relative', flexShrink: 0, transition: 'background-color 0.2s' }}>
        <div style={{ position: 'absolute', top: '3px', left: value ? '23px' : '3px', width: '20px', height: '20px', borderRadius: '50%', backgroundColor: '#fff', transition: 'left 0.2s' }} />
      </div>
    </div>
  )

  return (
    <SettingsCard c={c}>
      <p style={{ color: c.subtext, fontSize: '0.78rem', fontWeight: 'bold', letterSpacing: '0.04em', margin: '0 0 0.6rem' }}>NOTIFICATIONS</p>
      {!supported ? (
        <p style={{ margin: 0, fontSize: '0.85rem', color: c.subtext }}>
          {isIos && !standalone ? 'On iPhone, add RADIUS to your home screen first (Share, then Add to Home Screen), then open it from there to turn notifications on.' : 'This browser does not support notifications.'}
        </p>
      ) : !subscribed ? (
        <>
          <p style={{ margin: 0, fontSize: '0.88rem', color: c.text }}>Get told when your answer is ready, even if RADIUS is minimised, plus a streak reminder.</p>
          {isIos && !standalone && <p style={{ margin: '0.5rem 0 0', fontSize: '0.78rem', color: c.subtext }}>On iPhone this only works from the home screen app.</p>}
          <button type="button" disabled={busy || permission === 'denied'} onClick={enable} style={{ ...btnPrimary(c), marginTop: '0.8rem', opacity: busy || permission === 'denied' ? 0.5 : 1 }}>
            {busy ? 'Turning on...' : 'Turn on notifications'}
          </button>
          {permission === 'denied' && <p style={{ margin: '0.5rem 0 0', fontSize: '0.78rem', color: 'var(--warn, #fbbf24)' }}>Blocked in your browser settings. Allow notifications for this site, then come back.</p>}
        </>
      ) : (
        <>
          <p style={{ margin: 0, fontSize: '0.88rem', color: '#22c55e', fontWeight: 700 }}>Notifications are on for this device</p>
          {switchRow('Answer ready', 'When RADIUS finishes while you are in another app', replies, (v) => setPref('notify_replies', v))}
          {switchRow('Streak reminders', 'A daily nudge if your streak is about to end', reminders, (v) => setPref('notify_reminders', v))}
          <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.9rem' }}>
            <button type="button" onClick={sendTest} style={{ ...styles.chipBtn, borderColor: c.border, color: c.text }}>Send a test</button>
            <button type="button" disabled={busy} onClick={disable} style={{ ...styles.chipBtn, borderColor: c.border, color: c.subtext }}>Turn off</button>
          </div>
        </>
      )}
      {note && <p style={{ margin: '0.6rem 0 0', fontSize: '0.8rem', color: 'var(--warn, #fbbf24)' }}>{note}</p>}
    </SettingsCard>
  )
}
