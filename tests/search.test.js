import { test } from 'vitest'
import assert from 'node:assert/strict'
import { escapeIlike, ilikePattern, cleanMessageText, makeSnippet, snippetsByConversation } from '../src/search.js'

test('escapeIlike escapes %, _ and backslashes so wildcards cannot match everything', () => {
  assert.equal(escapeIlike('100%'), '100\\%')
  assert.equal(escapeIlike('file_name'), 'file\\_name')
  assert.equal(escapeIlike('a\\b'), 'a\\\\b')
  assert.equal(ilikePattern(' 100%_x '), '%100\\%\\_x%')
  assert.equal(ilikePattern('normal'), '%normal%')
})

test('cleanMessageText strips hidden JSON markers, URLs and markdown without losing words', () => {
  const raw = '<!--KIND:solution-->Solve for momentum <!--SRC:%5B%7B%22u%22%3A%22x%22%7D%5D--> body:\n\n![photo](https://example.supabase.co/storage/v1/x.jpg) [📄 paper.pdf](https://example.supabase.co/storage/v1/p.pdf) **momentum** = mv\n<!--STUDY:%7B%22secret%22%3A123%7D-->'
  const clean = cleanMessageText(raw)
  assert.ok(!clean.includes('STUDY'))
  assert.ok(!clean.includes('secret'))
  assert.ok(!clean.includes('https://'))
  assert.ok(clean.includes('momentum = mv'))
  assert.ok(clean.includes('paper.pdf'))
  assert.ok(!clean.includes('<!--'))
})

test('makeSnippet centres on the match with ellipses, is case-insensitive, and handles hidden-metadata hits', () => {
  const long = 'Intro words here. '.repeat(20) + 'The impulse equals change in momentum over time. ' + 'More explanation text here. '.repeat(20)
  const s = makeSnippet(long, 'MOMENTUM', 20)
  assert.ok(s.startsWith('…'))
  assert.ok(s.endsWith('…'))
  assert.ok(s.toLowerCase().includes('momentum'))

  // Match happens only inside stripped STUDY JSON -> falls back to visible opening text cleanly.
  const hiddenOnly = 'Visible opening sentence about forces. <!--STUDY:ZXhhbXBsZVdhcmRTdHVmZjEyMzQ1Njc4OWFiY2RlZg--> '
  const hiddenSnip = makeSnippet(hiddenOnly, 'ZXhhbXBsZQ', 20)
  assert.ok(hiddenSnip.includes('Visible opening sentence'))
  assert.ok(!hiddenSnip.includes('STUDY'))
  assert.equal(makeSnippet('', 'x'), '')
  assert.equal(makeSnippet('Short text', 'text').startsWith('…'), false)
})

test('snippetsByConversation maps first (most recent) matching row per conversation id', () => {
  // In Sidebar these rows come pre-filtered by the DB `.ilike('content', pattern)` query.
  const torqueRows = [
    { conversation_id: 'c1', content: 'Second match about torque and lever arm torque' },
    { conversation_id: 'c1', content: 'First match torque earlier' },
  ]
  const map = snippetsByConversation(torqueRows, 'torque')
  assert.deepEqual(Object.keys(map), ['c1'])
  assert.ok(map.c1.includes('torque and lever'))

  const allRows = [
    ...torqueRows,
    { conversation_id: 'c2', content: 'A battery voltage question' },
    { conversation_id: '', content: '' },
  ]
  const map2 = snippetsByConversation(allRows.filter((r) => r && r.content && r.content.toLowerCase().includes('battery')), 'battery')
  assert.deepEqual(Object.keys(map2), ['c2'])
  assert.ok(map2.c2.toLowerCase().includes('battery voltage'))
})
