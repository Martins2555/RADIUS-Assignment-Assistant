import { test } from 'vitest'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { stripCitationMarkers, citedSourceIndexes } from '../src/citationMarkers.js'
import { splitStudy } from '../src/helpers.js'
import { buildLeanSystemInstruction } from '../api/_leanPrompt.js'

test('essay citation markers are stripped with tidy spacing and punctuation', () => {
  const essay =
    'The Triple Entente (Britain, France, and Russia) [5]. This system meant war [3, 4]. ' +
    'Competition in Africa and Asia [3, 4]. It created instability [3]. ' +
    'Assassinated in Sarajevo [2, 5]. Alliances escalated it [5] and Europe fell [1].'
  assert.equal(
    stripCitationMarkers(essay, 5),
    'The Triple Entente (Britain, France, and Russia). This system meant war. ' +
      'Competition in Africa and Asia. It created instability. ' +
      'Assassinated in Sarajevo. Alliances escalated it and Europe fell.',
  )
})

test('legitimate brackets survive: maths intervals, code, links, arrays', () => {
  assert.equal(stripCitationMarkers('x lies in $[0, 1]$ and $y \\in [2, 5]$.', 5), 'x lies in $[0, 1]$ and $y \\in [2, 5]$.')
  assert.equal(stripCitationMarkers('The interval [0, 1] is closed.', 5), 'The interval [0, 1] is closed.')
  assert.equal(stripCitationMarkers('Use `a[3]` then:\n```js\nconst v = a[3] + b[5]\n```', 5), 'Use `a[3]` then:\n```js\nconst v = a[3] + b[5]\n```')
  assert.equal(stripCitationMarkers('See [5](https://example.com) and [the guide](https://example.com/g).', 5), 'See [5](https://example.com) and [the guide](https://example.com/g).')
  assert.equal(stripCitationMarkers('The value a[3] is set.', 5), 'The value a[3] is set.')
})

test('markers beyond the fetched source count are not citations', () => {
  assert.equal(stripCitationMarkers('Chapter [12] covers it [4].', 5), 'Chapter [12] covers it.')
  assert.deepEqual(citedSourceIndexes('Facts [2, 5] and [3]. Interval [0, 1].', 5), [1, 2, 4])
})

test('stored answers with a Sources marker display without citation numbers', () => {
  const sources = [{ u: 'https://example.com/a', t: 'A' }]
  const stored = `Alliances divided Europe [5]. War followed [3, 4].\n\n<!--SRC:${encodeURIComponent(JSON.stringify(sources))}-->`
  const { text, sources: shown } = splitStudy(stored)
  assert.equal(text, 'Alliances divided Europe. War followed.')
  assert.equal(shown.length, 1)
  // Research answers keep markers: they reference their own numbered list.
  const research = `## Key Findings\n- Fact one [1]\n## Credible Sources\n1. A source\n\n<!--SRC:${encodeURIComponent(JSON.stringify(sources))}-->`
  assert.ok(splitStudy(research).text.includes('Fact one [1]'))
  // No sources marker: nothing is stripped (calculative intervals etc.).
  assert.equal(splitStudy('x is in [2, 5] here.').text, 'x is in [2, 5] here.')
})

test('prompts ban bracketed citation numbers in ordinary answers', () => {
  const lean = buildLeanSystemInstruction({ mode: 'non-calculative', tool: 'chat' })
  assert.ok(lean.includes('never put bracketed citation numbers'))
  assert.ok(!lean.includes('mark facts taken from them [1], [2]'))
  const generate = readFileSync(new URL('../api/generate.js', import.meta.url), 'utf8')
  assert.ok(generate.includes('do NOT put bracketed citation numbers'))
  assert.ok(!generate.includes('put the matching [1], [2] marker right after every fact'))
  // Research format still marks findings against its numbered source list.
  assert.ok(generate.includes('marked [1], [2] by source'))
})
