import { useEffect, useMemo, useState } from 'react'
import { getPalette } from './theme.js'
import { useModalDialog } from './a11y.js'
import { styles } from './styles.js'
import {
  buildTourSteps, canGoBack, canGoNext, clampTourStep, markTourSeen, placeTourCard,
} from './onboarding.js'

// Accessible one-time guided tour of the core RADIUS controls. Focus is trapped inside the dialog,
// Escape or Close/Skip marks the tour as seen, and animations are removed when
// the user prefers reduced motion.
export function TourOverlay({ open, onClose, theme = 'dark', accentColor = 'green' }) {
  const c = getPalette(theme, accentColor)
  const steps = useMemo(() => buildTourSteps(), [])
  const [stepIndex, setStepIndex] = useState(0)
  const [cardPosition, setCardPosition] = useState({ left: 12, top: 12 })
  const currentStep = steps.length ? steps[clampTourStep(stepIndex, steps.length)] : null
  const [reduceMotion, setReduceMotion] = useState(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false
  )

  useEffect(() => {
    if (open) setStepIndex(0)
  }, [open])

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return undefined
    const mql = window.matchMedia('(prefers-reduced-motion: reduce)')
    const onChange = (e) => setReduceMotion(e.matches)
    mql.addEventListener?.('change', onChange)
    return () => mql.removeEventListener?.('change', onChange)
  }, [])

  useEffect(() => {
    if (!open || !currentStep?.target || typeof document === 'undefined') return undefined
    const target = document.querySelector(`[data-tour="${currentStep.target}"]`)
    if (!target) return undefined
    // Keep the target in view, leave the page crisp, and anchor the compact guide
    // beside (or above/below) the target instead of covering it in the center.
    try { target.scrollIntoView({ behavior: 'auto', block: 'center', inline: 'center' }) } catch (e) { /* optional spotlight */ }
    target.classList.add('radius-tour-highlight')
    let frame = 0
    const updatePosition = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const targetRect = target.getBoundingClientRect()
        const cardRect = dialogRef.current?.getBoundingClientRect()
        if (!cardRect) return
        const position = placeTourCard(targetRect, cardRect.width || 340, cardRect.height || 360, window.innerWidth, window.innerHeight)
        setCardPosition({ left: position.x, top: position.y })
      })
    }
    updatePosition()
    window.addEventListener('resize', updatePosition)
    window.addEventListener('scroll', updatePosition, true)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('resize', updatePosition)
      window.removeEventListener('scroll', updatePosition, true)
      target.classList.remove('radius-tour-highlight')
    }
  }, [open, currentStep?.target, reduceMotion])

  const closeTour = () => {
    markTourSeen()
    if (typeof onClose === 'function') onClose()
  }

  const dialogRef = useModalDialog(open, closeTour, {})

  if (!open || !steps.length) return null
  const step = currentStep
  const last = !canGoNext(step.index, step.total)
  const total = step.total

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1300,
        pointerEvents: 'none',
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="RADIUS tools tour"
        aria-labelledby="radius-tour-title"
        tabIndex={-1}
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight' && canGoNext(step.index, total)) {
            e.preventDefault()
            setStepIndex((i) => clampTourStep(i + 1, total))
          } else if (e.key === 'ArrowLeft' && canGoBack(step.index)) {
            e.preventDefault()
            setStepIndex((i) => clampTourStep(i - 1, total))
          }
        }}
        style={{
          position: 'fixed',
          left: `${cardPosition.left}px`,
          top: `${cardPosition.top}px`,
          width: 'min(340px, calc(100vw - 24px))',
          maxHeight: 'min(72vh, 520px)',
          overflowY: 'auto',
          boxSizing: 'border-box',
          pointerEvents: 'auto',
          borderRadius: '18px',
          border: `1px solid ${c.border}`,
          backgroundColor: c.surface,
          color: c.text,
          padding: '1.3rem',
          boxShadow: '0 24px 64px rgba(0,0,0,0.45)',
          transition: reduceMotion ? 'none' : 'opacity 0.2s ease',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.6rem' }}>
          <span
            style={{
              ...styles.chipBtn,
              cursor: 'default',
              fontSize: '0.72rem',
              padding: '0.25rem 0.65rem',
              borderColor: c.accent,
              color: c.accent,
            }}
          >
            {step.label}
          </span>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <span style={{ fontSize: '0.75rem', color: c.subtext }}>
              Step {step.index + 1} of {total}
            </span>
            <button
              type="button"
              onClick={closeTour}
              aria-label="Close tour"
              style={{ ...styles.iconBtn, width: '30px', height: '30px', color: c.subtext, fontSize: '1rem', cursor: 'pointer', border: 'none', background: 'transparent' }}
            >
              ✕
            </button>
          </div>
        </div>

        <div
          role="progressbar"
          aria-label="Tour progress"
          aria-valuemin={1}
          aria-valuemax={total}
          aria-valuenow={step.index + 1}
          style={{ height: '5px', borderRadius: '3px', backgroundColor: c.surfaceAlt || c.border, margin: '0.85rem 0 1rem', overflow: 'hidden' }}
        >
          <div
            style={{
              height: '100%',
              width: `${((step.index + 1) / total) * 100}%`,
              backgroundColor: c.accent,
              backgroundImage: c.accentGrad,
              transition: reduceMotion ? 'none' : 'width 0.2s ease',
            }}
          />
        </div>

        <h2 id="radius-tour-title" className="radius-display" style={{ margin: '0 0 0.5rem', fontSize: '1.3rem', fontWeight: 800 }}>
          {step.title}
        </h2>
        <p style={{ margin: '0 0 0.9rem', fontSize: '0.92rem', lineHeight: 1.55, color: c.subtext }}>{step.summary}</p>

        <ol style={{ margin: '0 0 0.9rem', paddingLeft: '1.3rem', fontSize: '0.9rem', lineHeight: 1.55 }}>
          {step.steps.map((s, i) => (
            <li key={i} style={{ marginBottom: '0.45rem' }}>{s}</li>
          ))}
        </ol>

        {step.tip && (
          <p style={{ margin: '0 0 1rem', padding: '0.6rem 0.8rem', borderRadius: '12px', backgroundColor: c.bg, border: `1px solid ${c.border}`, fontSize: '0.8rem', color: c.text }}>
            {step.tip}
          </p>
        )}

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.6rem', flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={closeTour}
            style={{ ...styles.chipBtn, borderColor: c.border, color: c.subtext }}
          >
            {last ? 'Close' : 'Cancel tour'}
          </button>
          <div style={{ display: 'flex', gap: '0.5rem' }}>
            <button
              type="button"
              disabled={!canGoBack(step.index)}
              onClick={() => setStepIndex((i) => clampTourStep(i - 1, total))}
              style={{ ...styles.chipBtn, borderColor: c.border, color: c.text, opacity: canGoBack(step.index) ? 1 : 0.4 }}
            >
              Previous
            </button>
            {last ? (
              <button
                type="button"
                onClick={closeTour}
                style={{ ...styles.chipBtn, borderColor: c.accent, backgroundColor: c.accent, backgroundImage: c.accentGrad, color: c.accentText }}
              >
                Finish tour
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setStepIndex((i) => clampTourStep(i + 1, total))}
                style={{ ...styles.chipBtn, borderColor: c.accent, backgroundColor: c.accent, backgroundImage: c.accentGrad, color: c.accentText }}
              >
                Next
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
