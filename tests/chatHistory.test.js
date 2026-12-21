import { test } from 'vitest'
import assert from 'node:assert/strict'
import { fitHistory, trimForBackup, isOwnFile, needsEarlierFiles } from '../api/_chatHistory.js'

test('fitHistory cleans markers, drops non-user/assistant turns and alternates roles', () => {
  const ownPng = 'https://example.supabase.co/storage/v1/object/sign/assignment-images/u/p.png?token=1'
  const out = fitHistory([
    { role: 'system', content: 'should be ignored' },
    { role: 'assistant', content: 'Leading assistant line' },
    { role: 'user', content: `Hi <!-- private note --> ![img](${ownPng})` },
    { role: 'user', content: 'More text' },
    { role: 'assistant', content: 'Ok\n```diagram\n{"type":"flow"}\n```' },
    null,
  ])
  assert.equal(out.length, 2)
  assert.equal(out[0].role, 'user')
  assert.ok(out[0].content.includes('Hi'))
  assert.ok(out[0].content.includes('More text'))
  assert.ok(out[0].content.includes('[Attached file]'))
  assert.ok(!out[0].content.includes('private note'))
  assert.deepEqual(out[0].files, [{ url: ownPng, mimeType: 'image/png' }])
  assert.equal(out[1].role, 'assistant')
  assert.ok(out[1].content.includes('[Diagram shown to the student]'))

  assert.deepEqual(fitHistory(null), [])
  assert.deepEqual(fitHistory('bad'), [])
})

test('fitHistory keeps ordinary web links, and never downloads files from another host', () => {
  const foreign = 'https://other.supabase.co/storage/v1/object/sign/assignment-images/u/f.pdf'
  const web = 'https://example.com/guide.pdf'
  const out = fitHistory([{ role: 'user', content: `Read [this](${foreign}) and [that](${web})` }])
  // Only files from this app's own storage host are handed to the model for download.
  assert.deepEqual(out[0].files, [])
  assert.ok(out[0].content.includes(web))
  assert.ok(!out[0].content.includes(foreign))
  assert.equal(isOwnFile('https://example.supabase.co/storage/v1/object/sign/assignment-images/u/a.pdf'), true)
  assert.equal(isOwnFile('https://evil.test/x'), false)
  assert.equal(isOwnFile('not a url'), false)
})

test('fitHistory summarizes the middle of long chats while keeping head and tail', () => {
  const longHist = Array.from({ length: 20 }, (_, i) => ({
    role: i % 2 === 0 ? 'user' : 'assistant',
    content: `Turn ${i}: ` + 'word '.repeat(400),
  }))
  const totalBefore = longHist.reduce((s, t) => s + t.content.length, 0)
  const fitted = fitHistory(longHist, 10000)
  const totalAfter = fitted.reduce((s, t) => s + t.content.length, 0)
  assert.ok(totalAfter < totalBefore)
  assert.ok(fitted.length < longHist.length)
  assert.ok(fitted[0].content.startsWith('Turn 0:'))
  assert.ok(fitted[1].content.startsWith('Turn 1:'))
  assert.ok(fitted.some((t) => t.content.includes('[Key details from the middle of this long chat')))
  for (let i = 1; i < fitted.length; i++) assert.notEqual(fitted[i].role, fitted[i - 1].role)
})

test('trimForBackup keeps first 3 and last 5 when a long chat exceeds the budget', () => {
  const msgs = Array.from({ length: 20 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: 'x'.repeat(2000) }))
  const trimmed = trimForBackup(msgs, 24000)
  assert.deepEqual(trimmed.map((m) => m.content ? msgs.indexOf(m) : -1), [0, 1, 2, 15, 16, 17, 18, 19])

  // Few messages or small payloads are returned untouched.
  const few = Array.from({ length: 9 }, (_, i) => ({ role: 'user', content: 'x'.repeat(5000) + i }))
  assert.equal(trimForBackup(few, 1000), few)
  assert.equal(trimForBackup(msgs, 50000), msgs)
})

test('needsEarlierFiles points at photos/files by name or question number', () => {
  assert.equal(needsEarlierFiles('Look at the photo again'), true)
  assert.equal(needsEarlierFiles('Do question 2'), true)
  assert.equal(needsEarlierFiles('Do question 2', true), false) // new file already attached
  assert.equal(needsEarlierFiles('Explain integration by parts'), false)
})
