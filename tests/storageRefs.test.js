import { test, expect, vi } from 'vitest'
import {
  SIGNED_URL_TTL_SECONDS,
  clearSignedUrlCache,
  findStorageRefs,
  isOwnStoragePath,
  makeStorageRef,
  normalizeStorageRefs,
  parseStorageTarget,
  resolveStorageRefs,
  stripStorageRefs,
} from '../src/storageRefs.js'
import { cleanExportText, buildChatMarkdown } from '../src/exportDocs.js'
import { cleanMessageText, makeSnippet } from '../src/search.js'
import { markdownUrlTransform } from '../src/urlSafety.js'

const BASE = 'https://example.supabase.co'
const legacy = (path) => `${BASE}/storage/v1/object/sign/assignment-images/${path}?token=old-long-lived`

test('stored references are paths, and legacy signed URLs parse back to the path', () => {
  expect(makeStorageRef('u1/123-ab.png')).toBe('radius-file:u1/123-ab.png')
  expect(makeStorageRef('../etc/passwd')).toBeNull()
  expect(parseStorageTarget('radius-file:u1/123-ab.png')).toBe('u1/123-ab.png')
  expect(parseStorageTarget(legacy('u1/123-ab.png'), { supabaseUrl: BASE })).toBe('u1/123-ab.png')
  // Another project, another bucket, plain http, or traversal never parse.
  expect(parseStorageTarget('https://other.supabase.co/storage/v1/object/sign/assignment-images/u1/a.png', { supabaseUrl: BASE })).toBeNull()
  expect(parseStorageTarget(`${BASE}/storage/v1/object/public/avatars/u1/a.jpg`, { supabaseUrl: BASE })).toBeNull()
  expect(parseStorageTarget('http://example.supabase.co/storage/v1/object/sign/assignment-images/u1/a.png', { supabaseUrl: BASE })).toBeNull()
  expect(parseStorageTarget('radius-file:u1/../u2/a.png')).toBeNull()
  expect(parseStorageTarget('radius-file:u1/%2e%2e/u2/a.png')).toBeNull()
  expect(parseStorageTarget('https://example.com/a.png')).toBeNull()
})

test('ownership is the caller folder, not just the bucket', () => {
  expect(isOwnStoragePath('u1/a.png', 'u1')).toBe(true)
  expect(isOwnStoragePath('u2/a.png', 'u1')).toBe(false)
  expect(isOwnStoragePath('u1/a.png', '')).toBe(false)
  const refs = findStorageRefs(
    `![assignment image](radius-file:u1/a.png) [📄 n.pdf](${legacy('u2/n.pdf')}) [web](https://example.com)`,
    { userId: 'u1', supabaseUrl: BASE }
  )
  expect(refs).toEqual([
    { target: 'radius-file:u1/a.png', path: 'u1/a.png', own: true },
    { target: legacy('u2/n.pdf'), path: 'u2/n.pdf', own: false },
  ])
})

function fakeSupabase() {
  const createSignedUrls = vi.fn(async (paths, ttl) => ({
    data: paths.map((p) => ({ signedUrl: legacy(p).replace('old-long-lived', `fresh-${ttl}`) })),
    error: null,
  }))
  return { client: { storage: { from: () => ({ createSignedUrls }) } }, createSignedUrls }
}

test('display signing mints a <=1h URL for own files only, legacy included', async () => {
  clearSignedUrlCache()
  const { client, createSignedUrls } = fakeSupabase()
  const content = `![assignment image](radius-file:u1/a.png) [📄 old.pdf](${legacy('u1/old.pdf')}) ![theirs](radius-file:u2/b.png) [📄 theirs.pdf](${legacy('u2/theirs.pdf')})`
  const out = await resolveStorageRefs(content, { supabase: client, userId: 'u1', supabaseUrl: BASE })
  expect(createSignedUrls).toHaveBeenCalledTimes(1)
  expect(createSignedUrls.mock.calls[0][0]).toEqual(['u1/a.png', 'u1/old.pdf'])
  expect(createSignedUrls.mock.calls[0][1]).toBeLessThanOrEqual(3600)
  expect(SIGNED_URL_TTL_SECONDS).toBeLessThanOrEqual(3600)
  expect(out).toContain('fresh-3600')
  expect(out).not.toContain('old-long-lived')
  expect(out).not.toContain('radius-file:')
  expect(out).not.toContain('u2/')
  expect(out).toContain('assignment image') // other student's image: label only
  expect(out).toContain('📄 theirs.pdf')
  // A second render reuses the cached signed URLs instead of re-signing.
  const again = await resolveStorageRefs(content, { supabase: client, userId: 'u1', supabaseUrl: BASE })
  expect(again).toBe(out)
  expect(createSignedUrls).toHaveBeenCalledTimes(1)
  clearSignedUrlCache()
})

test('signing failure or no client falls back to labels, never the stored reference', async () => {
  clearSignedUrlCache()
  const content = `![assignment image](radius-file:u1/a.png) [📄 n.pdf](${legacy('u1/n.pdf')})`
  const failing = { storage: { from: () => ({ createSignedUrls: async () => ({ data: null, error: new Error('no') }) }) } }
  for (const supabase of [failing, null, {}]) {
    const out = await resolveStorageRefs(content, { supabase, userId: 'u1', supabaseUrl: BASE })
    expect(out).toBe('assignment image 📄 n.pdf')
  }
  // No references: text passes through untouched, ordinary links included.
  const plain = 'See [guide](https://example.com/guide.pdf) and ![pic](https://cdn.example.com/p.png)'
  expect(await resolveStorageRefs(plain, { supabase: failing, userId: 'u1', supabaseUrl: BASE })).toBe(plain)
})

test('strip and normalize keep paths and old URLs out of copy, export and re-saves', () => {
  const content = `![assignment image](radius-file:u1/a.png) [📄 n.pdf](${legacy('u1/n.pdf')}) [📄 t.pdf](${legacy('u2/t.pdf')})`
  const stripped = stripStorageRefs(content, { supabaseUrl: BASE })
  expect(stripped).toBe('assignment image 📄 n.pdf 📄 t.pdf')
  const normalized = normalizeStorageRefs(content, { userId: 'u1', supabaseUrl: BASE })
  expect(normalized).toBe('![assignment image](radius-file:u1/a.png) [📄 n.pdf](radius-file:u1/n.pdf) 📄 t.pdf')
  expect(normalized).not.toContain('token=')
  // Markdown export and search snippets show labels only.
  expect(cleanExportText(content)).not.toContain('radius-file:')
  expect(cleanExportText(content)).not.toContain('token=')
  const md = buildChatMarkdown([{ role: 'user', content }], { title: 'Chat' })
  expect(md).not.toContain('radius-file:')
  expect(md).not.toContain('supabase.co')
  expect(cleanMessageText(content)).not.toContain('radius-file')
  expect(makeSnippet(content, 'n.pdf')).toContain('n.pdf')
  expect(makeSnippet(content, 'n.pdf')).not.toContain('token')
})

test('a stored reference that reaches markdown rendering is dropped by urlTransform', () => {
  expect(markdownUrlTransform('radius-file:u1/a.png', 'src')).toBe('')
  expect(markdownUrlTransform('radius-file:u1/a.pdf', 'href')).toBe('')
})
