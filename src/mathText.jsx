import { useMemo } from 'react'
import katex from 'katex'
import { rescueInline } from './plainMath.js'

// Short pieces of text that may contain maths (quiz questions and options, flashcards, explanations).
// Anything written as LaTeX between $ ... $, as a bare LaTeX command, or as a plain-text formula
// (ΔU = Q – W, T_C/T_H) is drawn as real maths with stacked fractions and proper symbols.

const MATH_SPLIT = /(\$\$[\s\S]+?\$\$|\$[^$\n]+?\$)/g

function renderTeX(tex) {
  try {
    return katex.renderToString(tex, { throwOnError: false, displayMode: false, strict: 'ignore' })
  } catch (e) {
    return ''
  }
}

function splitMath(text) {
  const src = rescueInline(String(text == null ? '' : text))
  return src.split(MATH_SPLIT).map((p, i) => {
    if (i % 2 === 0) return { math: false, text: p }
    const body = p.startsWith('$$') ? p.slice(2, -2) : p.slice(1, -1)
    const html = renderTeX(body.trim())
    return html ? { math: true, html } : { math: false, text: p }
  })
}

export function MathText({ text }) {
  const parts = useMemo(() => splitMath(text), [text])
  return (
    <>
      {parts.map((p, i) => (p.math
        ? <span key={i} style={{ display: 'inline-block', maxWidth: '100%', overflowX: 'auto', overflowY: 'hidden', verticalAlign: 'middle' }} dangerouslySetInnerHTML={{ __html: p.html }} />
        : p.text ? <span key={i}>{p.text}</span> : null))}
    </>
  )
}
