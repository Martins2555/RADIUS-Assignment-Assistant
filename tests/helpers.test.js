import { test } from 'vitest'
import assert from 'node:assert/strict'
import { smartTitle, splitStudy, buildHistory, extractFilesFromContent, cleanStreamText, userFacingError } from '../src/helpers.js'

test('smartTitle cleans chatty leads and adds a short prefix for tool chats', () => {
  assert.equal(smartTitle('Please solve question 1: Find the derivative of x^2'), 'The derivative of x^2')
  assert.equal(smartTitle('y = x^2', { tool: 'graph' }), 'Graph: Y = x^2')
  assert.equal(smartTitle(''), '')
  assert.ok(smartTitle('Explain photosynthesis').length <= 46)
})

test('cleanStreamText strips well-formed and malformed leading type tags while streaming', () => {
  assert.equal(cleanStreamText('[TYPE:ASSIGNMENT] Here is the worked solution.'), 'Here is the worked solution.')
  assert.equal(cleanStreamText('[TYPE:ASSIGNTo find the reactions and maximum bending moment.'), 'To find the reactions and maximum bending moment.')
  assert.equal(cleanStreamText('[TYPE:ASSIGN'), '')
})

test('splitStudy separates visible text from KIND, STUDY and SRC hidden markers', () => {
  const deck = { flashcards: [{ q: 'What is 2+2?', a: '4' }], quiz: [] }
  const sources = [{ t: 'Example source', u: 'https://example.com/source' }]
  const content =
    '<!--KIND:explain-->\nHere is the explanation.\n' +
    `<!--STUDY:${encodeURIComponent(JSON.stringify(deck))}-->` +
    `\n<!--SRC:${encodeURIComponent(JSON.stringify(sources))}-->`
  const out = splitStudy(content)
  assert.equal(out.kind, 'explain')
  assert.deepEqual(out.deck, deck)
  assert.deepEqual(out.sources, sources)
  assert.ok(out.text.includes('Here is the explanation.'))
  assert.ok(!out.text.includes('<!--'))

  // Broken encoded JSON does not crash the reader.
  assert.equal(splitStudy('Text <!--STUDY:%E0%A4%A-->').deck, null)
  assert.deepEqual(splitStudy('Plain reply').deck, null)
  assert.equal(splitStudy('Plain reply').text, 'Plain reply')
})

test('buildHistory strips hidden markers and merges consecutive turns from the same side', () => {
  const deck = { quiz: [{ q: 'A?', options: ['1'], answer: 0 }] }
  const msgs = [
    { role: 'assistant', content: 'First greeting' }, // leading assistant is kept by buildHistory (model wrapper handles turn order)
    { role: 'user', content: 'Hello' },
    { role: 'user', content: 'Please help with physics' },
    { role: 'assistant', content: `<!--KIND:solution-->\nSolution steps\n<!--STUDY:${encodeURIComponent(JSON.stringify(deck))}-->` },
  ]
  const h = buildHistory(msgs)
  assert.deepEqual(h.map((t) => t.role), ['assistant', 'user', 'assistant'])
  assert.equal(h[1].content, 'Hello\n\nPlease help with physics')
  assert.ok(!h[2].content.includes('<!--'))
  assert.ok(!h[2].content.includes('STUDY:'))
  assert.ok(h[2].content.includes('Solution steps'))

  // Messages that become empty after cleaning are skipped, and empty input is safe.
  assert.deepEqual(buildHistory([{ role: 'user', content: '' }, null].filter(Boolean)), [])
  assert.deepEqual(buildHistory(null), [])
})

test('extractFilesFromContent pulls only storage-backed attachments and caps at 15', () => {
  const base = 'https://abc.supabase.co/storage/v1/object/sign/assignment-images/u'
  const content = [
    `![assignment image](${base}/photo.jpeg?token=abc)`,
    '[📄 notes.pdf](radius-file:u/notes.pdf)',
    '[external](https://example.com/file.pdf)',
    `![noext](${base}/blob-no-extension?token=ghi)`,
    '![other](https://cdn.example.com/image.png)',
    '[📊 lesson.pptx](radius-file:u/lesson.pptx)',
  ].join('\n')
  // Legacy signed URLs and stored path references both yield the storage path.
  assert.deepEqual(extractFilesFromContent(content), [
    { path: 'u/photo.jpeg', mimeType: 'image/jpeg' },
    { path: 'u/notes.pdf', mimeType: 'application/pdf' },
    { path: 'u/blob-no-extension', mimeType: 'image/jpeg' },
  ])

  const many = Array.from({ length: 20 }, (_, i) => `![img](radius-file:u/img${i}.png)`).join(' ')
  assert.equal(extractFilesFromContent(many).length, 15)
  assert.deepEqual(extractFilesFromContent(''), [])
})

test('userFacingError turns raw browser fetch failures into plain reconnect words', () => {
  assert.match(userFacingError(new TypeError('Failed to fetch')), /connection problem/i)
  assert.match(userFacingError(new Error('TypeError: Failed to fetch')), /tap Retry/)
  assert.equal(userFacingError(new Error('Load failed'), 'Try again.'), 'Try again.')
  assert.equal(userFacingError(new TypeError('Failed to fetch'), 'Custom fallback.'), 'Custom fallback.')
  // Real server messages already say what to do, so they pass through untouched.
  assert.equal(
    userFacingError(new Error('RADIUS is briefly overloaded. Please try again in a few seconds.')),
    'RADIUS is briefly overloaded. Please try again in a few seconds.'
  )
  assert.equal(userFacingError(null), 'Connection problem. Check your internet connection and tap Retry.')
})
