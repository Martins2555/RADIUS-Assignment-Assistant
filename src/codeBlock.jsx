import { useEffect, useRef, useState } from 'react'
import { modeBase } from './theme.js'
import { loadHighlighter } from './syntax.js'
import { VS_CSS } from './syntaxTheme.js'

// A code block with its own one-tap Copy button underneath.
// Every fenced block in a reply is its own CodeBlock, so a reply with Python AND
// C++ shows two separate blocks, each copying only its own code.

const LANG_NAMES = {
  py: 'Python', python: 'Python', js: 'JavaScript', javascript: 'JavaScript', ts: 'TypeScript', typescript: 'TypeScript',
  jsx: 'JSX', tsx: 'TSX', c: 'C', cpp: 'C++', 'c++': 'C++', cs: 'C#', csharp: 'C#', java: 'Java', go: 'Go', rust: 'Rust',
  php: 'PHP', ruby: 'Ruby', rb: 'Ruby', sql: 'SQL', bash: 'Bash', sh: 'Shell', shell: 'Shell', zsh: 'Shell', html: 'HTML',
  css: 'CSS', xml: 'XML', json: 'JSON', yaml: 'YAML', yml: 'YAML', matlab: 'MATLAB', octave: 'Octave', r: 'R', kotlin: 'Kotlin',
  swift: 'Swift', dart: 'Dart', lua: 'Lua', perl: 'Perl', scala: 'Scala', latex: 'LaTeX', tex: 'LaTeX', md: 'Markdown',
  markdown: 'Markdown', vb: 'Visual Basic', vba: 'VBA', excel: 'Excel', output: 'Output', text: 'Text', txt: 'Text',
  plaintext: 'Text', arduino: 'Arduino', ino: 'Arduino', fortran: 'Fortran', julia: 'Julia', ps1: 'PowerShell', powershell: 'PowerShell',
}

export function prettyLang(lang) {
  const k = String(lang || '').toLowerCase()
  if (!k) return 'Code'
  return LANG_NAMES[k] || k.charAt(0).toUpperCase() + k.slice(1)
}

// Works on https pages (Clipboard API) and falls back to the old select-and-copy
// trick for browsers or webviews that refuse the Clipboard API.
export async function copyToClipboard(text) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch (e) { /* fall through to the fallback */ }
  try {
    const ta = document.createElement('textarea')
    ta.value = text
    ta.setAttribute('readonly', '')
    ta.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;'
    document.body.appendChild(ta)
    try {
      ta.focus()
      ta.select()
      ta.setSelectionRange(0, text.length)
      return !!document.execCommand('copy')
    } finally {
      ta.remove()
    }
  } catch (e) {
    return false
  }
}

function CopyGlyph({ color }) {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect x="9" y="9" width="12" height="12" rx="2.4" stroke={color} strokeWidth="1.9" />
      <path d="M5 15V5.8A1.8 1.8 0 0 1 6.8 4H16" stroke={color} strokeWidth="1.9" strokeLinecap="round" />
    </svg>
  )
}

function CheckGlyph({ color }) {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M5 12.5l4.6 4.6L19 7.4" stroke={color} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

// The VS Code colours are added to the page once.
let themeAdded = false
function addTheme() {
  if (themeAdded || typeof document === 'undefined') return
  themeAdded = true
  const el = document.createElement('style')
  el.setAttribute('data-vscode-theme', '1')
  el.textContent = VS_CSS
  document.head.appendChild(el)
}

export function CodeBlock({ lang, code, c, copyLocked = false }) {
  const [state, setState] = useState('idle') // idle | copied | failed
  const [html, setHtml] = useState(null)
  const [runState, setRunState] = useState('idle')
  const [runResult, setRunResult] = useState('')
  const timer = useRef(null)
  const runSequence = useRef(0)
  useEffect(() => () => clearTimeout(timer.current), [])
  useEffect(() => {
    runSequence.current++
    setRunState('idle')
    setRunResult('')
  }, [code, lang])

  // Plain text shows straight away; the colours are added a moment later (and again, at most
  // a few times a second, while a long reply is still streaming in).
  useEffect(() => {
    addTheme()
    let alive = true
    const t = setTimeout(() => {
      loadHighlighter()
        .then((highlight) => { if (alive) setHtml(highlight(code, lang)) })
        .catch(() => { if (alive) setHtml(null) })
    }, 140)
    return () => { alive = false; clearTimeout(t) }
  }, [code, lang])

  const dark = c.bg === modeBase.dark.bg
  const name = prettyLang(lang)
  const lines = code ? code.split('\n').length : 0

  async function onRun() {
    const sequence = ++runSequence.current
    setRunState('running')
    setRunResult('')
    try {
      const { runJavaScriptSandbox } = await import('./codeRunner.js')
      const result = await runJavaScriptSandbox(code)
      if (runSequence.current === sequence) {
        setRunResult(result)
        setRunState('done')
      }
    } catch (error) {
      if (runSequence.current === sequence) {
        setRunResult(error.message || 'Could not run this JavaScript.')
        setRunState('error')
      }
    }
  }

  async function onCopy() {
    const ok = await copyToClipboard(code)
    setState(ok ? 'copied' : 'failed')
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setState('idle'), 2000)
  }

  const copied = state === 'copied'
  const failed = state === 'failed'
  // Phase C H2: while the reply is being checked its code cannot be copied
  // away either; the button re-enables as soon as the check settles.
  const label = copyLocked ? 'Copy unlocks when checking finishes' : copied ? 'Copied' : failed ? 'Could not copy, hold the code to select it' : lang ? `Copy ${name} code` : 'Copy code'

  return (
    <div
      className="code-block"
      style={{
        margin: '0.7em 0',
        borderRadius: '14px',
        overflow: 'hidden',
        border: `1px solid ${c.border}`,
        backgroundColor: dark ? '#1e1e1e' : '#ffffff',
        boxShadow: dark ? '0 2px 10px rgba(0,0,0,0.25)' : '0 2px 10px rgba(20,24,40,0.07)',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.6rem', padding: '0.4rem 0.8rem', backgroundColor: dark ? 'rgba(255,255,255,0.05)' : 'rgba(60,60,67,0.07)', borderBottom: `1px solid ${c.border}` }}>
        <span style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.72rem', fontWeight: 800, letterSpacing: '0.04em', textTransform: 'uppercase', color: c.subtext }}>
          <span style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: c.accent, flexShrink: 0 }} />
          {name}
        </span>
        <span style={{ fontSize: '0.7rem', color: c.subtext }}>{lines} {lines === 1 ? 'line' : 'lines'}</span>
      </div>

      <div data-noswipe="true" style={{ overflowX: 'auto', WebkitOverflowScrolling: 'touch' }}>
        <pre
          className={`vs ${dark ? 'vs-dark' : 'vs-light'}`}
          style={{
            margin: 0,
            padding: '0.85rem 0.95rem',
            background: 'none',
            borderRadius: 0,
            overflow: 'visible',
            width: 'max-content',
            minWidth: '100%',
            boxSizing: 'border-box',
            fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
            fontSize: '0.82rem',
            lineHeight: 1.6,
            tabSize: 4,
            whiteSpace: 'pre',
            color: dark ? '#d4d4d4' : '#1f1f1f',
          }}
        >
          {html ? (
            <code
              style={{ background: 'none', padding: 0, fontSize: 'inherit', fontFamily: 'inherit', color: 'inherit' }}
              dangerouslySetInnerHTML={{ __html: html }}
            />
          ) : (
            <code style={{ background: 'none', padding: 0, fontSize: 'inherit', fontFamily: 'inherit', color: 'inherit' }}>{code}</code>
          )}
        </pre>
      </div>

      {['javascript', 'js'].includes(String(lang || '').toLowerCase()) && (
        <>
          <button
            type="button"
            onClick={onRun}
            disabled={runState === 'running'}
            aria-label={runState === 'running' ? 'Running JavaScript in safe interpreter' : 'Run JavaScript in safe interpreter'}
            style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.45rem', padding: '0.65rem 1rem', border: 'none', borderTop: `1px solid ${c.border}`, cursor: runState === 'running' ? 'wait' : 'pointer', fontSize: '0.84rem', fontWeight: 700, fontFamily: 'inherit', color: c.text, backgroundColor: dark ? 'rgba(255,255,255,0.04)' : 'rgba(60,60,67,0.04)' }}
          >
            <span aria-hidden="true">{runState === 'running' ? '…' : '▶'}</span>
            <span>{runState === 'running' ? 'Running…' : 'Run JavaScript (ES5 safe mode)'}</span>
          </button>
          {runResult && <div role="status" aria-live="polite" style={{ padding: '0.65rem 0.85rem', borderTop: `1px solid ${c.border}`, color: runState === 'error' ? c.warn : c.text, fontSize: '0.78rem' }}>
            <div style={{ color: c.subtext, marginBottom: '0.35rem' }}>Limited ES5 interpreter; no browser or network access. This is not a full compiler.</div>
            <pre style={{ margin: 0, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace' }}>{runResult}</pre>
          </div>}
        </>
      )}

      <button
        type="button"
        disabled={copyLocked}
        onClick={onCopy}
        aria-label={label}
        style={{
          width: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '0.5rem',
          padding: '0.7rem 1rem',
          border: 'none',
          borderTop: `1px solid ${c.border}`,
          cursor: copyLocked ? 'not-allowed' : 'pointer',
          opacity: copyLocked ? 0.55 : 1,
          fontSize: '0.84rem',
          fontWeight: 700,
          fontFamily: 'inherit',
          WebkitTapHighlightColor: 'transparent',
          transition: 'background-color 0.2s ease, color 0.2s ease',
          backgroundColor: copied ? c.accent : dark ? 'rgba(255,255,255,0.05)' : 'rgba(60,60,67,0.06)',
          backgroundImage: copied ? c.accentGrad : 'none',
          color: copied ? c.accentText : failed ? c.warn : c.text,
        }}
      >
        {copied ? <CheckGlyph color={c.accentText} /> : <CopyGlyph color={failed ? c.warn : c.text} />}
        <span>{label}</span>
      </button>
    </div>
  )
}
