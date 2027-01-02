import { createContext, memo, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { getPalette } from './theme.js'
import { BookmarkIcon, CopyIcon, DownloadIcon, PencilIcon, ReplyIcon, ShareIcon, ThumbsDownIcon, ThumbsUpIcon } from './icons.jsx'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import rehypeKatex from 'rehype-katex'
import { diagramComponents } from './DiagramBlock.jsx'
import { splitStudy } from './helpers.js'
import { noSelectStyle, useLongPress, useSwipeReply } from './gestures.js'
import { styles } from './styles.js'
import { StudyDeck } from './study.jsx'
import { SlideDeck, parseSlides } from './slides.jsx'
import { isSafeHttpsUrl, markdownUrlTransform } from './urlSafety.js'
import { findStorageRefs, stripStorageRefs } from './storageRefs.js'

// Display-time storage signing (audit H3) reaches the bubble through context
// so the checking-state prop list above stays exactly as H2 left it.
const StorageResolverContext = createContext(null)

// Small site-logo chips shown under a reply that used web search results.
function SourceChips({ sources, c }) {
  const [failed, setFailed] = useState({})
  // Stored source URLs are only rendered as https links (audit L2).
  const list = Array.isArray(sources) ? sources.filter((s) => s && isSafeHttpsUrl(s.u)) : []
  if (!list.length) return null
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', margin: '0.5rem 0 0.1rem 0.2rem', flexWrap: 'wrap' }}>
      <span style={{ fontSize: '0.7rem', color: c.subtext, fontWeight: 600, marginRight: '2px' }}>Sources</span>
      {list.map((s, i) => {
        let host = ''
        try { host = new URL(s.u).hostname.replace(/^www\./, '') } catch (e) { host = '' }
        return (
          <a
            key={i}
            href={s.u}
            target="_blank"
            rel="noopener noreferrer"
            title={host || s.t}
            aria-label={host || s.t}
            style={{ width: '28px', height: '28px', borderRadius: '50%', backgroundColor: c.surfaceAlt, border: `1px solid ${c.border}`, display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden', textDecoration: 'none', color: c.text, fontSize: '0.72rem', fontWeight: 700 }}
          >
            {failed[i] || !host ? (
              (host[0] || '?').toUpperCase()
            ) : (
              <img src={`https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=64`} alt="" width="16" height="16" onError={() => setFailed((f) => ({ ...f, [i]: true }))} style={{ borderRadius: '4px', display: 'block' }} />
            )}
          </a>
        )
      })}
    </div>
  )
}

// Sent messages taller than this (about 7 lines) are cropped, with a
// "Show more" button underneath — like Gemini/ChatGPT — so a pasted question
// does not fill the whole screen.
const COLLAPSED_USER_H = 180

function MessageBubbleImpl({ id, role, content, theme, accentColor, feedback, defaultOpen, checking, onLongPress, onCopy, onFeedback, onShare, onExportPdf, onExportWord, onExportPptx, onExportMarkdown, onReply, onSaveLibrary }) {
  const c = getPalette(theme, accentColor)
  const isUser = role === 'user'
  // Phase C H2: this reply is still streaming and its independent check is
  // pending, so it may yet be corrected in place. Copy/share/export (and
  // saving it away) stay locked until the check settles; reading, replying
  // and feedback are unaffected. Saved messages never carry this flag.
  const actionsLocked = !isUser && checking === true
  const lockedBtnStyle = actionsLocked ? { ...styles.msgFeedbackBtn, opacity: 0.35, cursor: 'not-allowed' } : styles.msgFeedbackBtn
  const { text: displayText, deck, sources, kind } = isUser ? { text: content, deck: null, sources: [], kind: null } : splitStudy(content)
  const onResolveStorageRefs = useContext(StorageResolverContext)
  // Attachment references are stored as paths (older messages: a long-lived
  // signed URL). Neither is rendered as-is: labels show first, then the
  // student's own files are swapped for a fresh signed URL (<= 1h, audit H3),
  // refreshed before it expires while the chat stays open.
  const [resolvedText, setResolvedText] = useState(() => stripStorageRefs(displayText))
  const [resolveTick, setResolveTick] = useState(0)
  const resolvedForRef = useRef(displayText)
  useEffect(() => {
    if (resolvedForRef.current !== displayText) {
      resolvedForRef.current = displayText
      setResolvedText(stripStorageRefs(displayText))
    }
    if (!findStorageRefs(displayText).length || typeof onResolveStorageRefs !== 'function') return undefined
    let cancelled = false
    let timer = null
    Promise.resolve(onResolveStorageRefs(displayText))
      .then((text) => {
        if (cancelled || typeof text !== 'string') return
        setResolvedText(text)
        timer = setTimeout(() => setResolveTick((t) => t + 1), 50 * 60 * 1000)
      })
      .catch(() => {})
    return () => { cancelled = true; if (timer) clearTimeout(timer) }
  }, [displayText, onResolveStorageRefs, resolveTick])
  const [solutionOpen, setSolutionOpen] = useState(!!defaultOpen)
  const [expanded, setExpanded] = useState(false)
  const [canCollapse, setCanCollapse] = useState(false)
  const userTextRef = useRef(null)
  useLayoutEffect(() => {
    if (!isUser) return undefined
    const el = userTextRef.current
    const measure = () => { if (el) setCanCollapse(el.scrollHeight > COLLAPSED_USER_H + 8) }
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [isUser, resolvedText])
  const [exportOpen, setExportOpen] = useState(false)
  const [exporting, setExporting] = useState('') // '' | 'word' | 'pptx' | 'failed'
  const collapsed = !isUser && kind === 'solution' && !solutionOpen
  // Only user messages get the custom long-press menu (copy/edit) — they have
  // no action buttons below them. AI replies already have copy/feedback
  // buttons right underneath, so long-pressing one falls through to normal
  // native text selection (highlight a word/phrase, drag handles, the OS's
  // own copy popup) instead of our menu intercepting the gesture and only
  // offering a whole-bubble copy.
  const longPress = useLongPress((x, y) => onLongPress(x, y, { id, role, content }))
  const pressHandlers = isUser ? longPress : {}
  const swipe = useSwipeReply(() => onReply(role, displayText))

  // A reply written as "### Slide N: ..." sections is shown as a swipeable slide deck.
  const slidesParsed = useMemo(() => (isUser ? null : parseSlides(resolvedText)), [isUser, resolvedText])

  const renderMd = (txt) => (
    <ReactMarkdown
      urlTransform={markdownUrlTransform}
      remarkPlugins={[[remarkGfm, { singleTilde: false }], remarkMath]}
      rehypePlugins={[[rehypeKatex, { errorColor: c.warn }]]}
      components={{
        ...diagramComponents(c, false, actionsLocked),
        blockquote: ({ node, ...rest }) => (
          <blockquote {...rest} className="reply-quote" style={{ margin: '0 0 0.55rem 0', padding: '0.45rem 0.7rem', borderLeft: `4px solid ${isUser ? 'rgba(255,255,255,0.75)' : c.accent}`, backgroundColor: isUser ? 'rgba(0,0,0,0.14)' : c.surfaceAlt, borderRadius: '10px', fontSize: '0.82rem', lineHeight: 1.4 }} />
        ),
        table: ({ node, ...rest }) => (
          <div
            data-noswipe="true"
            className="md-table-wrap"
            style={{ '--tbl-border': isUser ? 'rgba(0,0,0,0.28)' : c.border, '--tbl-head': isUser ? 'rgba(0,0,0,0.14)' : c.surfaceAlt }}
          >
            <table {...rest} className="md-table" />
          </div>
        ),
        img: (props) => (!props.src ? (
          <span>{props.alt || ''}</span>
        ) : (
          <a href={props.src} target="_blank" rel="noreferrer">
            <img
              {...props}
              style={{
                width: '104px',
                height: '104px',
                objectFit: 'cover',
                borderRadius: '10px',
                margin: '3px',
                display: 'inline-block',
                verticalAlign: 'middle',
                border: `1px solid ${isUser ? 'rgba(0,0,0,0.15)' : c.border}`,
              }}
            />
          </a>
        )),
        a: (props) => {
          if (!props.href) return <span>{props.children}</span>
          const raw = Array.isArray(props.children) ? props.children.join('') : String(props.children ?? '')
          if (raw.startsWith('📄 ')) {
            const label = raw.slice(2).trim()
            const ext = (label.includes('.') ? label.split('.').pop() : 'FILE').toUpperCase().slice(0, 4)
            return (
              <a
                href={props.href}
                target="_blank"
                rel="noreferrer"
                style={{
                  textDecoration: 'none',
                  color: 'inherit',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.5rem',
                  padding: '0.45rem 0.7rem',
                  borderRadius: '10px',
                  border: '1.5px solid currentColor',
                  opacity: 0.95,
                  maxWidth: '190px',
                  margin: '3px',
                  verticalAlign: 'middle',
                }}
              >
                <span
                  style={{
                    fontSize: '0.6rem',
                    fontWeight: 'bold',
                    padding: '2px 5px',
                    borderRadius: '4px',
                    backgroundColor: 'currentColor',
                    color: isUser ? c.accent : c.bg,
                    flexShrink: 0,
                  }}
                >
                  {ext}
                </span>
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: '0.82rem' }}>{label}</span>
              </a>
            )
          }
          return (
            <a href={props.href} target="_blank" rel="noreferrer" style={{ color: 'inherit' }}>
              {props.children}
            </a>
          )
        },
        p: (props) => <p {...props} style={{ margin: '0 0 0.5rem 0' }} />,
      }}
    >
      {txt}
    </ReactMarkdown>
  )

  return (
    <div {...swipe.handlers} style={{ touchAction: 'pan-y', position: 'relative', display: 'flex', flexDirection: 'column', alignItems: isUser ? 'flex-end' : 'flex-start', marginBottom: '0.35rem' }}>
      <div ref={swipe.iconRef} style={{ position: 'absolute', left: '6px', top: '14px', width: '30px', height: '30px', borderRadius: '50%', backgroundColor: c.surface, border: `1px solid ${c.border}`, display: 'flex', alignItems: 'center', justifyContent: 'center', opacity: 0, transform: 'scale(0.85)', pointerEvents: 'none' }}>
        <ReplyIcon color={c.text} />
      </div>
      {!isUser && (kind === 'explain' || kind === 'solution') && (
        <button
          type="button"
          onClick={() => kind === 'solution' && setSolutionOpen((v) => !v)}
          style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', margin: '0 0 0.25rem 0.2rem', background: 'none', border: 'none', padding: 0, color: c.accent, fontSize: '0.74rem', fontWeight: 800, cursor: kind === 'solution' ? 'pointer' : 'default' }}
        >
          {kind === 'solution' ? `Full solution ${solutionOpen ? '▾' : '▸'}` : 'Explanation'}
        </button>
      )}
      {collapsed ? (
        <button
          type="button"
          onClick={() => setSolutionOpen(true)}
          style={{ ...styles.chipBtn, borderColor: c.border, color: c.text, borderStyle: 'dashed', padding: '0.7rem 1.1rem' }}
        >
          Tap to reveal the full solution
        </button>
      ) : (
      <div
        ref={swipe.bubbleRef}
        {...pressHandlers}
        style={{
          maxWidth: isUser ? '85%' : '100%',
          ...(isUser ? {} : { width: '100%', boxSizing: 'border-box' }),
          padding: '0.7rem 1rem',
          borderRadius: isUser ? '20px 20px 6px 20px' : '20px 20px 20px 6px',
          backgroundColor: isUser ? c.accent : c.surface,
          backgroundImage: isUser ? c.accentGrad : 'none',
          boxShadow: isUser ? `0 6px 16px ${c.accentSoft}` : '0 2px 10px rgba(0,0,0,0.12)',
          color: isUser ? c.accentText : c.text,
          border: isUser ? 'none' : `1px solid ${c.border}`,
          ...(isUser ? noSelectStyle : {}),
        }}
      >
        <div
          ref={isUser ? userTextRef : undefined}
          className="radius-markdown"
          style={{ lineHeight: '1.6', ...(isUser && canCollapse && !expanded ? { maxHeight: `${COLLAPSED_USER_H}px`, overflow: 'hidden' } : {}) }}
        >
          {slidesParsed ? (
            <>
              {slidesParsed.intro && renderMd(slidesParsed.intro)}
              <SlideDeck slides={slidesParsed.slides} c={c} />
              {slidesParsed.outro && renderMd(slidesParsed.outro)}
            </>
          ) : renderMd(resolvedText)}
        </div>
      </div>
      )}
      {isUser && canCollapse && (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
          style={{ marginTop: '0.3rem', minHeight: '2rem', padding: '0.25rem 0.6rem', background: 'none', border: 'none', borderRadius: '8px', color: c.accent, fontSize: '0.8rem', fontWeight: 700, fontFamily: 'inherit', cursor: 'pointer' }}
        >
          {expanded ? 'Show less ▾' : 'Show more ▸'}
        </button>
      )}
      {!isUser && deck && <StudyDeck deck={deck} c={c} />}
      {!isUser && sources.length > 0 && <SourceChips sources={sources} c={c} />}
      {actionsLocked && (
        <p role="status" style={{ margin: '0.25rem 0 0 0.2rem', fontSize: '0.66rem', color: c.subtext, opacity: 0.75 }}>
          Checking this answer… copy, share and download unlock when the check finishes.
        </p>
      )}
      {!isUser && <p style={{ margin: '0.25rem 0 0 0.2rem', fontSize: '0.66rem', color: c.subtext, opacity: 0.58 }}>RADIUS is AI and can make mistakes.</p>}
      {!isUser && (
        <div style={{ display: 'flex', gap: '0.6rem', marginTop: '0.3rem', paddingLeft: '0.2rem' }}>
          <button type="button" onClick={() => onReply(role, displayText)} style={styles.msgFeedbackBtn} aria-label="Reply">
            <ReplyIcon color={c.subtext} />
          </button>
          <button type="button" disabled={actionsLocked} onClick={() => onCopy(displayText)} style={lockedBtnStyle} aria-label="Copy" title={actionsLocked ? 'Available once checking finishes' : undefined}>
            <CopyIcon color={c.subtext} />
          </button>
          <button type="button" disabled={actionsLocked} onClick={() => onShare(displayText)} style={lockedBtnStyle} aria-label="Share" title={actionsLocked ? 'Available once checking finishes' : undefined}>
            <ShareIcon color={c.subtext} />
          </button>
          <div style={{ position: 'relative', display: 'inline-flex' }}>
            <button type="button" disabled={actionsLocked} onClick={() => { setExportOpen((o) => !o); if (exporting === 'failed') setExporting('') }} style={lockedBtnStyle} aria-label="Download" title={actionsLocked ? 'Available once checking finishes' : undefined}>
              <DownloadIcon color={exportOpen && !actionsLocked ? c.accent : c.subtext} />
            </button>
            {exportOpen && !actionsLocked && (
              <>
                <div onClick={() => setExportOpen(false)} style={{ position: 'fixed', inset: 0, zIndex: 40 }} />
                <div role="menu" aria-label="Download reply" onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setExportOpen(false) } }} style={{ position: 'absolute', left: 0, bottom: '2rem', zIndex: 41, minWidth: '190px', padding: '0.3rem', borderRadius: '14px', border: '1px solid var(--glass-border)', backgroundColor: 'var(--glass-strong)', WebkitBackdropFilter: 'blur(16px)', backdropFilter: 'blur(16px)', boxShadow: '0 8px 28px rgba(0,0,0,0.35)' }}>
                  {[
                    { key: 'pdf', label: 'Save as PDF', show: true, run: () => { setExportOpen(false); onExportPdf(displayText) } },
                    { key: 'md', label: 'Save as Markdown (.md)', show: !!onExportMarkdown, run: async () => { if (exporting) return; setExporting('md'); try { await onExportMarkdown(displayText); setExporting(''); setExportOpen(false) } catch (e) { setExporting('failed') } } },
                    { key: 'word', label: exporting === 'word' ? 'Preparing Word file...' : 'Save as Word (.docx)', show: !!onExportWord, run: async () => { if (exporting) return; setExporting('word'); try { await onExportWord(displayText); setExporting(''); setExportOpen(false) } catch (e) { setExporting('failed') } } },
                    { key: 'pptx', label: exporting === 'pptx' ? 'Preparing PowerPoint...' : 'Save as PowerPoint (.pptx)', show: !!slidesParsed && !!onExportPptx, run: async () => { if (exporting) return; setExporting('pptx'); try { await onExportPptx(slidesParsed.slides, displayText); setExporting(''); setExportOpen(false) } catch (e) { setExporting('failed') } } },
                  ].filter((o) => o.show).map((o) => (
                    <button key={o.key} type="button" onClick={o.run} style={{ display: 'block', width: '100%', textAlign: 'left', padding: '0.6rem 0.8rem', border: 'none', background: 'none', borderRadius: '10px', color: c.text, fontSize: '0.86rem', fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer' }}>
                      {o.label}
                    </button>
                  ))}
                  {exporting === 'failed' && <div style={{ padding: '0.3rem 0.8rem 0.5rem', fontSize: '0.74rem', color: c.warn || '#f59e0b' }}>Could not make the file. Please try again.</div>}
                </div>
              </>
            )}
          </div>
          {onSaveLibrary && (
            <button type="button" disabled={actionsLocked} onClick={() => onSaveLibrary(displayText, kind, deck)} style={lockedBtnStyle} aria-label="Save to Study Library" title={actionsLocked ? 'Available once checking finishes' : undefined}>
              <BookmarkIcon color={c.subtext} />
            </button>
          )}
          <button
            type="button"
            onClick={() => onFeedback(id, feedback === 'up' ? null : 'up')}
            style={styles.msgFeedbackBtn}
            aria-label="Good response"
          >
            <ThumbsUpIcon color={feedback === 'up' ? c.accent : c.subtext} filled={feedback === 'up'} />
          </button>
          <button
            type="button"
            onClick={() => onFeedback(id, feedback === 'down' ? null : 'down')}
            style={styles.msgFeedbackBtn}
            aria-label="Bad response"
          >
            <ThumbsDownIcon color={feedback === 'down' ? '#ef4444' : c.subtext} filled={feedback === 'down'} />
          </button>
        </div>
      )}
    </div>
  )
}

export function LongPressMenu({ menu, onClose, theme, accentColor, onCopy, onEdit, onReply }) {
  const c = getPalette(theme, accentColor)
  if (!menu) return null
  const isUser = menu.role === 'user'
  const top = typeof window !== 'undefined' ? Math.min(menu.y, window.innerHeight - 170) : menu.y
  const left = typeof window !== 'undefined' ? Math.min(menu.x, window.innerWidth - 170) : menu.x

  return (
    <>
      <div onClick={onClose} style={{ position: 'fixed', inset: 0, zIndex: 65, backgroundColor: 'rgba(0,0,0,0.4)', WebkitBackdropFilter: 'blur(16px)', backdropFilter: 'blur(16px)' }} />
      <div style={{ ...styles.attachMenu, position: 'fixed', top, left, bottom: 'auto', right: 'auto', zIndex: 70, backgroundColor: 'var(--glass-strong)', borderColor: 'var(--glass-border)' }}>
        <button
          type="button"
          style={{ ...styles.attachMenuItem, color: c.text, background: 'none', border: 'none', textAlign: 'left', width: '100%', display: 'flex', alignItems: 'center', gap: '0.5rem' }}
          onClick={() => { onReply(menu.role, splitStudy(menu.content).text); onClose() }}
        >
          <ReplyIcon color={c.text} /> Reply
        </button>
        <button
          type="button"
          style={{ ...styles.attachMenuItem, color: c.text, background: 'none', border: 'none', textAlign: 'left', width: '100%', display: 'flex', alignItems: 'center', gap: '0.5rem' }}
          onClick={() => { onCopy(menu.content); onClose() }}
        >
          <CopyIcon color={c.text} /> Copy
        </button>
        {isUser && (
          <button
            type="button"
            style={{ ...styles.attachMenuItem, color: c.text, background: 'none', border: 'none', textAlign: 'left', width: '100%', display: 'flex', alignItems: 'center', gap: '0.5rem' }}
            onClick={() => { onEdit(menu.content); onClose() }}
          >
            <PencilIcon color={c.text} /> Edit &amp; resend
          </button>
        )}
      </div>
    </>
  )
}

// Bubbles only re-render when their own content changes, so a streaming reply no
// longer re-parses the Markdown and maths of every earlier message on each frame.
export const MessageBubble = memo(function MessageBubble(props) {
  return (
    <StorageResolverContext.Provider value={props.onResolveStorageRefs}>
      <MessageBubbleImpl {...props} />
    </StorageResolverContext.Provider>
  )
})
