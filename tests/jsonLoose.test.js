import { test } from 'vitest'
import assert from 'node:assert/strict'
import { parseLoose } from '../src/jsonLoose.js'

test('parses strict JSON as well as code-fenced JSON surrounded by prose', () => {
  assert.deepEqual(parseLoose('{"a":[1,2,3],"b":"ok"}'), { a: [1, 2, 3], b: 'ok' })
  const messy = '\uFEFFHere is your drawing:\n```json\n{"type":"flow","nodes":[]}\n```\nHope this helps!'
  assert.deepEqual(parseLoose(messy), { type: 'flow', nodes: [] })
})

test('handles comments, trailing commas, single quotes and smart quotes', () => {
  const src = `{
    // a line comment
    /* a block comment */
    title: 'Beam forces',
    label: “Reaction A”,
    note: ‘pinned’,
    pts: [1, 2,],
  }`
  assert.deepEqual(parseLoose(src), { title: 'Beam forces', label: 'Reaction A', note: 'pinned', pts: [1, 2] })
})

test('accepts unquoted and numeric keys and Python-style booleans/null', () => {
  const out = parseLoose('{ name: "Load", count: 3, on: True, off: False, missing: None, u: undefined, n: NaN, inf: Infinity }')
  assert.deepEqual(out, { name: 'Load', count: 3, on: true, off: false, missing: null, u: null, n: null, inf: null })
  assert.deepEqual(parseLoose('{0: "zero", 1: "one"}'), { 0: 'zero', 1: 'one' })
})

test('keeps LaTeX-like backslashes and decodes standard escapes', () => {
  const out = parseLoose(String.raw`{ eq: "\Omega + \(x\)", hex: 0x10, neg: -2.5e2 }`)
  assert.equal(out.eq, String.raw`\Omega + \(x\)`)
  assert.equal(out.hex, 16)
  assert.equal(out.neg, -250)
  assert.deepEqual(parseLoose(String.raw`{s:"line1\nline2 \u0041"}`), { s: 'line1\nline2 A' })
})

test('throws short, descriptive errors on invalid input when partial is off', () => {
  assert.throws(() => parseLoose('plain text with nothing fenced'), /no JSON found/)
  assert.throws(() => parseLoose(''), /no JSON found/)
  assert.throws(() => parseLoose('{a 1}'), /missing ":"/)
  assert.throws(() => parseLoose('{a: "unclosed}'), /unfinished text/)
})

test('partial mode closes unfinished objects/arrays and drops a half-written last item', () => {
  const cut = '{"type":"flow","nodes":[{"text":"Start"},{"text":"Fin'
  assert.deepEqual(parseLoose(cut, { partial: true }), { type: 'flow', nodes: [{ text: 'Start' }] })
  assert.deepEqual(parseLoose('{"title":"Test","items":[1, 2', { partial: true }), { title: 'Test', items: [1, 2] })
  assert.deepEqual(parseLoose('{"a":', { partial: true }), {})
  assert.throws(() => parseLoose(cut), Error)
})
