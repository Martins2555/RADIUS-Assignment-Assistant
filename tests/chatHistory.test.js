import { test } from 'vitest'
import assert from 'node:assert/strict'
import { attachEarlierFiles, fitHistory, trimForBackup, isOwnFile, needsEarlierFiles, ownFilePath, parseStoragePath } from '../api/_chatHistory.js'

test('fitHistory cleans markers, drops non-user/assistant turns and alternates roles', () => {
  const ownPng = 'https://example.supabase.co/storage/v1/object/sign/assignment-images/u/p.png?token=1'
  const out = fitHistory([
    { role: 'system', content: 'should be ignored' },
    { role: 'assistant', content: 'Leading assistant line' },
    { role: 'user', content: `Hi <!-- private note --> ![img](${ownPng})` },
    { role: 'user', content: 'More text' },
    { role: 'assistant', content: 'Ok\n```diagram\n{"type":"flow"}\n```' },
    null,
  ], undefined, 'u')
  assert.equal(out.length, 2)
  assert.equal(out[0].role, 'user')
  assert.ok(out[0].content.includes('Hi'))
  assert.ok(out[0].content.includes('More text'))
  assert.ok(out[0].content.includes('[Attached file]'))
  assert.ok(!out[0].content.includes('private note'))
  assert.deepEqual(out[0].files, [{ path: 'u/p.png', mimeType: 'image/png' }])
  assert.equal(out[1].role, 'assistant')
  assert.ok(out[1].content.includes('[Diagram shown to the student]'))

  assert.deepEqual(fitHistory(null), [])
  assert.deepEqual(fitHistory('bad'), [])
})

test('fitHistory keeps ordinary web links, and never downloads files from another host or folder', () => {
  const foreign = 'https://other.supabase.co/storage/v1/object/sign/assignment-images/u/f.pdf'
  const otherStudent = 'https://example.supabase.co/storage/v1/object/sign/assignment-images/someone-else/f.pdf?token=1'
  const web = 'https://example.com/guide.pdf'
  const out = fitHistory([{ role: 'user', content: `Read [this](${foreign}) and [that](${web}) and [theirs](${otherStudent}) ![mine](radius-file:u/photo.png) ![theirs](radius-file:someone-else/photo.png)` }], undefined, 'u')
  // Only the caller's own files are handed to the model for download; every
  // attachment reference is stripped from the text the model sees.
  assert.deepEqual(out[0].files, [{ path: 'u/photo.png', mimeType: 'image/png' }])
  assert.ok(out[0].content.includes(web))
  assert.ok(!out[0].content.includes(foreign))
  assert.ok(!out[0].content.includes(otherStudent))
  assert.ok(!out[0].content.includes('radius-file:'))
  assert.ok(!out[0].content.includes('someone-else'))
})

test('isOwnFile requires the caller folder for legacy URLs and path references', () => {
  const legacy = 'https://example.supabase.co/storage/v1/object/sign/assignment-images/u/a.pdf?token=1'
  assert.equal(isOwnFile(legacy, 'u'), true)
  assert.equal(isOwnFile(legacy, 'someone-else'), false)
  assert.equal(isOwnFile(legacy), false) // no caller: fail closed
  assert.equal(isOwnFile('radius-file:u/a.pdf', 'u'), true)
  assert.equal(isOwnFile('radius-file:someone-else/a.pdf', 'u'), false)
  assert.equal(isOwnFile('https://other.supabase.co/storage/v1/object/sign/assignment-images/u/a.pdf', 'u'), false)
  assert.equal(isOwnFile('https://example.supabase.co/storage/v1/object/sign/avatars/u/a.jpg', 'u'), false)
  assert.equal(isOwnFile('https://evil.test/x', 'u'), false)
  assert.equal(isOwnFile('not a url', 'u'), false)
  // Traversal, encoded or plain, never parses to a path.
  assert.equal(parseStoragePath('radius-file:u/../someone-else/a.pdf'), null)
  assert.equal(parseStoragePath('radius-file:u/%2e%2e/someone-else/a.pdf'), null)
  assert.equal(parseStoragePath('radius-file:u%2fsomeone-else/a.pdf'), null)
  assert.equal(parseStoragePath('https://example.supabase.co/storage/v1/object/sign/assignment-images/u/%2e%2e/a.pdf'), null)
  assert.equal(ownFilePath({ path: 'u/a.pdf' }, 'u'), 'u/a.pdf')
  assert.equal(ownFilePath({ path: 'someone-else/a.pdf' }, 'u'), null)
  assert.equal(ownFilePath({ url: legacy }, 'u'), 'u/a.pdf')
  assert.equal(ownFilePath({ url: legacy }, 'someone-else'), null)
  assert.equal(ownFilePath(null, 'u'), null)
})

test('attachEarlierFiles downloads by path through the injected reader', async () => {
  const turns = [{ role: 'user', content: 'hi', files: [{ path: 'u/p.png', mimeType: 'image/png' }, { path: 'u/q.pdf', mimeType: 'application/pdf' }] }]
  const contents = [{ role: 'user', parts: [{ text: 'hi' }] }]
  const seen = []
  const added = await attachEarlierFiles(turns, contents, undefined, async (path) => {
    seen.push(path)
    return path.endsWith('.png') ? Buffer.from('png-bytes') : null
  })
  assert.equal(added, 1)
  assert.deepEqual(seen, ['u/p.png', 'u/q.pdf'])
  assert.equal(contents[0].parts.length, 2)
  assert.equal(contents[0].parts[1].inline_data.mime_type, 'image/png')
  assert.equal(Buffer.from(contents[0].parts[1].inline_data.data, 'base64').toString(), 'png-bytes')
  // No reader: nothing is fetched from a stored URL.
  assert.equal(await attachEarlierFiles(turns, [{ role: 'user', parts: [] }]), 0)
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
