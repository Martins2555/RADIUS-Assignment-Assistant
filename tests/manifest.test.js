import { test } from 'vitest'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

const root = path.resolve(new URL('..', import.meta.url).pathname)
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'public/manifest.webmanifest'), 'utf8'))

function pngSize(relPublicPath) {
  const file = path.join(root, 'public', relPublicPath.replace(/^\//, ''))
  const buf = fs.readFileSync(file)
  assert.equal(buf.toString('ascii', 1, 4), 'PNG', `${relPublicPath} is a real PNG`)
  return `${buf.readUInt32BE(16)}x${buf.readUInt32BE(20)}`
}

test('manifest declares real icon sizes that match the PNG files on disk', () => {
  const purposes = new Set()
  for (const icon of manifest.icons) {
    assert.equal(icon.type, 'image/png')
    assert.equal(pngSize(icon.src), icon.sizes, `${icon.src} matches declared ${icon.sizes}`)
    purposes.add(icon.purpose)
  }
  assert.ok(manifest.icons.some((i) => i.sizes === '192x192' && i.purpose === 'any'))
  assert.ok(manifest.icons.some((i) => i.sizes === '512x512' && i.purpose === 'any'))
  assert.ok(purposes.has('maskable'))
})

test('manifest has shortcuts for New Chat, Study Pack and Past Qs plus education categories', () => {
  assert.deepEqual(manifest.categories, ['education', 'productivity'])
  const names = manifest.shortcuts.map((s) => s.name)
  assert.deepEqual(names, ['New Chat', 'Study Pack', 'Past Qs'])
  for (const s of manifest.shortcuts) {
    assert.ok(s.url.startsWith('/'), 'shortcut URLs stay inside the app scope')
  }
  assert.equal(manifest.shortcuts[1].url, '/?tool=notes')
  assert.equal(manifest.shortcuts[2].url, '/?tool=pastq')
})
