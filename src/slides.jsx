import { useEffect, useRef, useState } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import rehypeKatex from 'rehype-katex'
import { markdownUrlTransform } from './urlSafety.js'

// Slides mode: a reply written as "### Slide N: Title" sections is shown as a
// real slide deck. One slide at a time, swipe (or drag, or use the arrows or the
// keyboard) to move between them, with the slide sliding across like in
// PowerPoint. The visual idea and speaker notes sit under the slide.

// ---------------------------------------------------------------------------
// Parsing: markdown reply -> { intro, slides[], outro }
// ---------------------------------------------------------------------------
const HEAD_RE = /^[ \t]*(?:#{1,6}[ \t]*)?(?:\*\*)?Slide[ \t]*(\d+)[ \t]*[:.)\-\u2013\u2014]?[ \t]*(.*?)[ \t]*$/i
const VISUAL_RE = /^[ \t]*(?:[-*\u2022][ \t]+)?(?:\*\*)?Visual(?: idea)?(?:\*\*)?[ \t]*:[ \t]*(?:\*\*)?[ \t]*(.*)$/i
const NOTES_RE = /^[ \t]*(?:[-*\u2022][ \t]+)?(?:\*\*)?Speaker notes?(?:\*\*)?[ \t]*:[ \t]*(?:\*\*)?[ \t]*(.*)$/i
const BULLET_RE = /^[ \t]*(?:[-*\u2022]|\d+[.)])[ \t]+(.*)$/
const HR_RE = /^[ \t]*(?:-{3,}|\*{3,}|_{3,})[ \t]*$/
const OFFER_RE = /^(?:want me|would you like|do you want|shall i|should i|let me know|i can (?:also )?(?:shorten|change|add|adjust|tailor|make))/i

// A heading only counts as a slide when it is written as a markdown heading, or as
// a bold "Slide N" line. A plain sentence that merely starts with "Slide 3 shows..." does not.
function headMatch(line) {
  const isHeading = /^[ \t]*#{1,6}[ \t]*\S/.test(line)
  const isBold = /^[ \t]*\*\*[ \t]*Slide[ \t]*\d+/i.test(line)
  if (!isHeading && !isBold) return null
  const m = HEAD_RE.exec(line)
  if (!m) return null
  const title = (m[2] || '').replace(/\*\*/g, '').replace(/[#*\s]+$/, '').trim()
  return { n: Number(m[1]), title }
}

export function parseSlides(text) {
  const lines = String(text || '').split('\n')
  const heads = []
  let fence = false
  lines.forEach((ln, i) => {
    if (/^[ \t]*(?:```|~~~)/.test(ln)) fence = !fence
    if (fence) return
    const h = headMatch(ln)
    if (h) heads.push({ i, ...h })
  })
  if (heads.length < 2) return null

  const intro = lines.slice(0, heads[0].i).join('\n').trim()
  let outro = ''
  const slides = heads.map((h, k) => {
    const end = k + 1 < heads.length ? heads[k + 1].i : lines.length
    const body = lines.slice(h.i + 1, end)
    const slide = { n: k + 1, title: h.title, bullets: [], visual: '', notes: '' }
    const tail = []
    let state = 'bullets'
    for (const raw of body) {
      if (HR_RE.test(raw)) continue
      const blank = !raw.trim()
      if (blank) {
        if (state === 'notes' && slide.notes) state = 'after'
        else if (state === 'visual') state = 'bullets'
        continue
      }
      const vm = VISUAL_RE.exec(raw)
      if (vm && state !== 'notes') { slide.visual = vm[1].trim(); state = 'visual'; continue }
      const nm = NOTES_RE.exec(raw)
      if (nm) { slide.notes = nm[1].trim(); state = 'notes'; continue }
      const bm = BULLET_RE.exec(raw)
      const line = (bm ? bm[1] : raw).trim()
      if (state === 'notes') slide.notes += (slide.notes ? ' ' : '') + line
      else if (state === 'visual') slide.visual += (slide.visual ? ' ' : '') + line
      else if (state === 'after') tail.push(line)
      else slide.bullets.push(line)
    }
    if (k === heads.length - 1) {
      // The closing "want me to shorten it?" line belongs under the deck, not on the last slide.
      while (slide.bullets.length && OFFER_RE.test(slide.bullets[slide.bullets.length - 1])) tail.unshift(slide.bullets.pop())
      outro = tail.join('\n\n').trim()
    } else if (tail.length) {
      slide.notes += (slide.notes ? ' ' : '') + tail.join(' ')
    }
    return slide
  })
  return { intro, slides, outro }
}

// ---------------------------------------------------------------------------
// Viewer
// ---------------------------------------------------------------------------
const EASE = 'transform 0.42s cubic-bezier(0.22, 0.8, 0.24, 1)'
const HINT_KEY = 'radius_slide_hint_seen'

function Inline({ text }) {
  return (
    <ReactMarkdown
      urlTransform={markdownUrlTransform}
      remarkPlugins={[[remarkGfm, { singleTilde: false }], remarkMath]}
      rehypePlugins={[[rehypeKatex, { errorColor: '#b45309' }]]}
      components={{ p: ({ children }) => <>{children}</>, a: ({ children }) => <>{children}</>, img: ({ alt }) => <>{alt || ''}</> }}
    >
      {text}
    </ReactMarkdown>
  )
}

function Chevron({ dir, color }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d={dir === 'left' ? 'M14.5 5.5L8 12l6.5 6.5' : 'M9.5 5.5L16 12l-6.5 6.5'} stroke={color} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function SlideCard({ slide, index, total, c }) {
  const isTitle = index === 0
  const title = slide.title || `Slide ${index + 1}`
  return (
    <div
      style={{
        flex: 1,
        minWidth: 0,
        display: 'flex',
        flexDirection: 'column',
        position: 'relative',
        overflow: 'hidden',
        minHeight: 'clamp(215px, 52vw, 340px)',
        borderRadius: '18px',
        border: `1px solid ${c.border}`,
        backgroundColor: c.surfaceAlt,
        backgroundImage: isTitle ? `linear-gradient(150deg, ${c.accentSoft}, transparent 72%)` : 'none',
        boxShadow: '0 8px 22px rgba(0,0,0,0.16)',
        boxSizing: 'border-box',
      }}
    >
      <div style={{ height: '4px', backgroundImage: c.accentGrad, backgroundColor: c.accent, flexShrink: 0 }} />
      {isTitle ? (
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', textAlign: 'center', padding: '1.1rem 1.2rem 1.7rem', gap: '0.7rem' }}>
          <div style={{ fontSize: '0.64rem', fontWeight: 800, letterSpacing: '0.16em', textTransform: 'uppercase', color: c.accent }}>Presentation</div>
          <div style={{ fontSize: 'clamp(1.2rem, 1.2rem + 1.6vw, 1.9rem)', fontWeight: 800, lineHeight: 1.22, color: c.text }}>
            <Inline text={title} />
          </div>
          {slide.bullets.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', color: c.subtext, fontSize: 'clamp(0.84rem, 0.7rem + 0.7vw, 1.02rem)', lineHeight: 1.45 }}>
              {slide.bullets.map((b, k) => (
                <div key={k}><Inline text={b} /></div>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', padding: '0.95rem 1.1rem 1.7rem', gap: '0.75rem', minHeight: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
            <span style={{ flexShrink: 0, minWidth: '26px', height: '26px', padding: '0 6px', boxSizing: 'border-box', borderRadius: '9px', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '0.78rem', fontWeight: 800, backgroundColor: c.accent, backgroundImage: c.accentGrad, color: c.accentText }}>{index + 1}</span>
            <div style={{ fontSize: 'clamp(1.02rem, 0.95rem + 1vw, 1.42rem)', fontWeight: 800, lineHeight: 1.25, color: c.text }}>
              <Inline text={title} />
            </div>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
            {slide.bullets.map((b, k) => (
              <div key={k} style={{ display: 'flex', gap: '0.6rem', alignItems: 'flex-start', fontSize: 'clamp(0.86rem, 0.72rem + 0.75vw, 1.08rem)', lineHeight: 1.45, color: c.text }}>
                <span style={{ flexShrink: 0, width: '7px', height: '7px', marginTop: '0.55em', borderRadius: '50%', backgroundColor: c.accent }} />
                <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}><Inline text={b} /></span>
              </div>
            ))}
          </div>
        </div>
      )}
      <div style={{ position: 'absolute', right: '12px', bottom: '8px', fontSize: '0.66rem', fontWeight: 700, color: c.subtext, opacity: 0.8 }}>{index + 1} / {total}</div>
    </div>
  )
}

export function SlideDeck({ slides, c }) {
  const count = slides.length
  const [index, setIndex] = useState(0)
  const [notesOpen, setNotesOpen] = useState(false)
  const [hint, setHint] = useState(false)
  const viewRef = useRef(null)
  const trackRef = useRef(null)
  const dragRef = useRef(null)
  const idx = Math.min(index, count - 1)

  // Show the "swipe" hint until the student has moved through a slide once, ever.
  useEffect(() => {
    try { setHint(localStorage.getItem(HINT_KEY) !== '1') } catch (e) { setHint(true) }
  }, [])

  const reduced = () => typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const transition = reduced() ? 'none' : EASE

  function go(next) {
    const n = Math.max(0, Math.min(count - 1, next))
    if (n === idx) return
    setIndex(n)
    if (hint) {
      setHint(false)
      try { localStorage.setItem(HINT_KEY, '1') } catch (e) { /* private mode: hint just shows again */ }
    }
  }

  // Slide offset while a finger / mouse is dragging. Written straight to the DOM so the deck does
  // not re-render on every pixel of movement. Past the first / last slide it pulls back like a rubber band.
  function paint(dx) {
    const track = trackRef.current
    if (!track) return
    let x = dx
    if ((idx === 0 && x > 0) || (idx === count - 1 && x < 0)) x *= 0.3
    track.style.transform = `translate3d(calc(${-idx * 100}% + ${x}px), 0, 0)`
  }

  function settle(next) {
    const track = trackRef.current
    if (!track) return
    track.style.transition = transition
    track.style.transform = `translate3d(${-next * 100}%, 0, 0)`
    go(next)
  }

  function onPointerDown(e) {
    if (e.pointerType === 'mouse' && e.button !== 0) return
    dragRef.current = { x: e.clientX, y: e.clientY, t: Date.now(), dx: 0, lock: null }
  }

  function onPointerMove(e) {
    const d = dragRef.current
    if (!d) return
    const dx = e.clientX - d.x
    const dy = e.clientY - d.y
    if (d.lock === null) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return
      d.lock = Math.abs(dx) > Math.abs(dy) ? 'h' : 'v'
      if (d.lock === 'h') {
        try { e.currentTarget.setPointerCapture(e.pointerId) } catch (err) { /* not supported: drag still works while the pointer stays inside */ }
        if (trackRef.current) trackRef.current.style.transition = 'none'
        if (e.pointerType === 'mouse' && viewRef.current) viewRef.current.style.userSelect = 'none'
      }
    }
    if (d.lock !== 'h') return
    d.dx = dx
    paint(dx)
  }

  function onPointerEnd() {
    const d = dragRef.current
    dragRef.current = null
    if (viewRef.current) viewRef.current.style.userSelect = ''
    if (!d || d.lock !== 'h') return
    const w = (viewRef.current && viewRef.current.offsetWidth) || 320
    const v = d.dx / Math.max(Date.now() - d.t, 1)
    let next = idx
    if ((d.dx < -w * 0.18 || v < -0.45) && idx < count - 1) next = idx + 1
    else if ((d.dx > w * 0.18 || v > 0.45) && idx > 0) next = idx - 1
    settle(next)
  }

  function onKeyDown(e) {
    if (e.key === 'ArrowRight') { e.preventDefault(); go(idx + 1) }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); go(idx - 1) }
    else if (e.key === 'Home') { e.preventDefault(); go(0) }
    else if (e.key === 'End') { e.preventDefault(); go(count - 1) }
  }

  const cur = slides[idx]
  const arrow = (dir) => {
    const disabled = dir === 'left' ? idx === 0 : idx === count - 1
    return (
      <button
        type="button"
        onClick={() => go(idx + (dir === 'left' ? -1 : 1))}
        disabled={disabled}
        aria-label={dir === 'left' ? 'Previous slide' : 'Next slide'}
        style={{ width: '36px', height: '36px', flexShrink: 0, borderRadius: '50%', border: `1px solid ${c.border}`, backgroundColor: c.fill, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: disabled ? 'default' : 'pointer', opacity: disabled ? 0.35 : 1, transition: 'opacity 0.2s ease', WebkitTapHighlightColor: 'transparent', padding: 0 }}
      >
        <Chevron dir={dir} color={c.text} />
      </button>
    )
  }

  return (
    <div data-noswipe="true" style={{ margin: '0.4rem 0 0.2rem' }}>
      <div
        ref={viewRef}
        className="slide-deck"
        tabIndex={0}
        role="group"
        aria-roledescription="carousel"
        aria-label={`Slides, ${idx + 1} of ${count}`}
        onKeyDown={onKeyDown}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
        style={{ overflow: 'hidden', touchAction: 'pan-y', cursor: count > 1 ? 'grab' : 'default', borderRadius: '20px' }}
      >
        <div
          ref={trackRef}
          style={{ display: 'flex', alignItems: 'stretch', transform: `translate3d(${-idx * 100}%, 0, 0)`, transition, willChange: 'transform' }}
        >
          {slides.map((s, k) => (
            <div
              key={k}
              aria-hidden={k !== idx}
              style={{ flex: '0 0 100%', minWidth: 0, display: 'flex', padding: '2px 6px 8px', boxSizing: 'border-box', opacity: k === idx ? 1 : 0.5, transition: reduced() ? 'none' : 'opacity 0.35s ease' }}
            >
              <SlideCard slide={s} index={k} total={count} c={c} />
            </div>
          ))}
        </div>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.6rem', marginTop: '0.35rem' }}>
        {arrow('left')}
        {count <= 12 ? (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', flex: 1, flexWrap: 'wrap' }}>
            {slides.map((s, k) => (
              <button
                key={k}
                type="button"
                onClick={() => go(k)}
                aria-label={`Go to slide ${k + 1}`}
                style={{ width: k === idx ? '20px' : '7px', height: '7px', padding: 0, border: 'none', borderRadius: '999px', backgroundColor: k === idx ? c.accent : c.subtext, opacity: k === idx ? 1 : 0.4, cursor: 'pointer', transition: 'width 0.3s ease, opacity 0.3s ease, background-color 0.3s ease', WebkitTapHighlightColor: 'transparent' }}
              />
            ))}
          </div>
        ) : (
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '5px' }}>
            <span style={{ fontSize: '0.74rem', fontWeight: 700, color: c.subtext }}>Slide {idx + 1} of {count}</span>
            <div style={{ width: '100%', maxWidth: '180px', height: '4px', borderRadius: '999px', backgroundColor: c.fill, overflow: 'hidden' }}>
              <div style={{ width: `${((idx + 1) / count) * 100}%`, height: '100%', backgroundColor: c.accent, transition: reduced() ? 'none' : 'width 0.35s ease' }} />
            </div>
          </div>
        )}
        {arrow('right')}
      </div>

      {hint && count > 1 && (
        <div style={{ textAlign: 'center', fontSize: '0.72rem', color: c.subtext, marginTop: '0.4rem' }}>Swipe left or right to move between slides</div>
      )}

      <div key={idx} className="slide-fade" style={{ marginTop: '0.6rem', display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
        {cur.visual && (
          <div style={{ display: 'flex', gap: '0.55rem', alignItems: 'flex-start', padding: '0.55rem 0.7rem', borderRadius: '12px', border: `1px dashed ${c.border}`, fontSize: '0.8rem', lineHeight: 1.45, color: c.subtext }}>
            <span style={{ flexShrink: 0, fontSize: '0.64rem', fontWeight: 800, letterSpacing: '0.08em', textTransform: 'uppercase', color: c.accent, paddingTop: '0.18rem' }}>Visual</span>
            <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}><Inline text={cur.visual} /></span>
          </div>
        )}
        {cur.notes && (
          <div style={{ borderRadius: '12px', backgroundColor: c.fill }}>
            <button
              type="button"
              onClick={() => setNotesOpen((v) => !v)}
              aria-expanded={notesOpen}
              style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0.55rem 0.75rem', background: 'none', border: 'none', cursor: 'pointer', color: c.text, fontSize: '0.78rem', fontWeight: 800, fontFamily: 'inherit', WebkitTapHighlightColor: 'transparent' }}
            >
              <span>Speaker notes</span>
              <span style={{ color: c.subtext }}>{notesOpen ? '\u25BE' : '\u25B8'}</span>
            </button>
            {notesOpen && (
              <div style={{ padding: '0 0.75rem 0.7rem', fontSize: '0.84rem', lineHeight: 1.55, color: c.text, overflowWrap: 'anywhere' }}>
                <Inline text={cur.notes} />
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
