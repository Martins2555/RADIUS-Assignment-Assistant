import { test } from 'vitest'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'

const root = path.resolve(new URL('..', import.meta.url).pathname)
const swCode = fs.readFileSync(path.join(root, 'public/sw.js'), 'utf8')

function makeHarness({ fetchImpl, preloaded = {} } = {}) {
  const listeners = {}
  const stores = new Map()
  const deleted = []
  const opened = []

  const defaultFetch = async (req) => new Response(`<html>${typeof req === 'string' ? req : req.url}</html>`, {
    status: 200,
    headers: { 'Content-Type': 'text/html' },
  })
  const fetchFn = fetchImpl || defaultFetch

  for (const [k, entries] of Object.entries(preloaded)) {
    stores.set(k, new Map(Object.entries(entries)))
  }

  const makeCache = (name) => {
    if (!stores.has(name)) stores.set(name, new Map())
    const m = stores.get(name)
    return {
      name,
      async add(url) {
        const res = await fetchFn(url)
        if (res && res.ok) m.set(url, res.clone())
      },
      async put(urlOrReq, res) {
        const key = typeof urlOrReq === 'string' ? urlOrReq : urlOrReq.url
        m.set(key, res.clone ? res.clone() : res)
      },
      async match(key) {
        const k = typeof key === 'string' ? key : key.url
        return m.get(k)
      },
    }
  }

  const selfObj = {
    location: { origin: 'https://radius.test' },
    clients: {
      async claim() {},
      async matchAll() { return [] },
      async openWindow() { return {} },
    },
    registration: {
      async showNotification() {},
      async getNotifications() { return [] },
    },
    async skipWaiting() {},
    addEventListener(type, handler) { listeners[type] = handler },
  }

  const cachesObj = {
    async open(name) { opened.push(name); return makeCache(name) },
    async keys() { return Array.from(stores.keys()) },
    async delete(name) { deleted.push(name); return stores.delete(name) },
    async match(key) {
      for (const m of stores.values()) {
        const k = typeof key === 'string' ? key : key.url
        if (m.has(k)) return m.get(k)
      }
      return undefined
    },
  }

  const sandbox = { self: selfObj, caches: cachesObj, fetch: (...args) => fetchFn(...args), Response, URL, Promise, setTimeout, clearTimeout }
  vm.createContext(sandbox)
  vm.runInContext(swCode, sandbox)

  function dispatchEvent(type, props = {}) {
    let waited = null
    let responded = null
    const ev = {
      ...props,
      waitUntil(p) { waited = p },
      respondWith(p) { responded = Promise.resolve(p) },
    }
    if (listeners[type]) listeners[type](ev)
    return { done: waited, responded }
  }

  return { listeners, stores, deleted, opened, dispatchEvent }
}

test('sw.js precaches shell & offline page into radius-shell-v2 and cleans old radius-shell-* caches', async () => {
  const h = makeHarness({
    preloaded: { 'radius-shell-v1': { '/': 'old' }, 'some-other-cache': { '/keep': 'yes' } },
  })
  assert.ok(h.listeners.install && h.listeners.activate && h.listeners.fetch && h.listeners.push && h.listeners.notificationclick)

  const inst = h.dispatchEvent('install')
  await inst.done
  const v2 = h.stores.get('radius-shell-v2')
  assert.ok(v2, 'radius-shell-v2 cache created')
  for (const u of ['/', '/offline.html', '/logo.webp', '/icon-192.png', '/icon-512.png']) {
    assert.ok(v2.has(u), `precached ${u}`)
  }

  const act = h.dispatchEvent('activate')
  await act.done
  assert.ok(h.deleted.includes('radius-shell-v1'), 'deleted old radius-shell-v1')
  assert.ok(!h.deleted.includes('radius-shell-v2'))
  assert.ok(!h.deleted.includes('some-other-cache'))
})

test('sw.js never intercepts/caches POST or /api/ and never caches navigation API URLs', async () => {
  const calls = []
  const h = makeHarness({ fetchImpl: async (u) => { calls.push(typeof u === 'string' ? u : u.url); return new Response('ok', { headers: { 'content-type': 'text/html' } }) } })
  // POST navigation
  let d = h.dispatchEvent('fetch', { request: { method: 'POST', mode: 'navigate', url: 'https://radius.test/chat' } })
  assert.equal(d.responded, null)
  // GET to /api/generate
  d = h.dispatchEvent('fetch', { request: { method: 'GET', mode: 'navigate', url: 'https://radius.test/api/generate' } })
  assert.equal(d.responded, null)
  // /api/title fetch
  d = h.dispatchEvent('fetch', { request: { method: 'GET', mode: 'same-origin', url: 'https://radius.test/api/title' } })
  assert.equal(d.responded, null)
  assert.equal(calls.length, 0)
})

test('offline navigation falls back to /offline.html first, then cached "/" when offline page is missing', async () => {
  const state = { offline: false }
  const h = makeHarness({
    fetchImpl: async (u) => {
      if (state.offline) throw new Error('network down')
      const url = typeof u === 'string' ? u : u.url
      return new Response(url === '/offline.html' ? 'OFFLINE-PAGE' : 'APP-SHELL', {
        status: 200,
        headers: { 'content-type': 'text/html' },
      })
    },
  })
  await h.dispatchEvent('install').done
  state.offline = true

  const nav = h.dispatchEvent('fetch', { request: { method: 'GET', mode: 'navigate', url: 'https://radius.test/some-route' } })
  const res = await nav.responded
  assert.ok(res)
  assert.equal(await res.text(), 'OFFLINE-PAGE')

  h.stores.get('radius-shell-v2').delete('/offline.html')
  const nav2 = h.dispatchEvent('fetch', { request: { method: 'GET', mode: 'navigate', url: 'https://radius.test/another-route' } })
  const res2 = await nav2.responded
  assert.ok(res2)
  assert.equal(await res2.text(), 'APP-SHELL')
})

test('offline.html is self-contained (inline CSS) with Retry and auto reload on online event', () => {
  const html = fs.readFileSync(path.join(root, 'public/offline.html'), 'utf8')
  assert.ok(html.includes('<style>'), 'has inline <style>')
  assert.ok(!/<link[^>]+stylesheet/i.test(html), 'no external stylesheet dependency')
  assert.ok(html.includes('Try again'), 'has Try again button')
  assert.ok(/addEventListener\(\s*['"]online['"]/.test(html), 'listens for window online event')
  assert.ok(html.includes('reload('), 'reloads the page')
})

test('reconstructed database docs and migrations state verification status and include request_logs user RLS', () => {
  const doc = fs.readFileSync(path.join(root, 'docs/DATABASE.md'), 'utf8')
  assert.ok(doc.includes('RECONSTRUCTED') && doc.includes('UNVERIFIED'))
  assert.ok(doc.includes('`request_logs`'))
  const migDir = path.join(root, 'supabase/migrations')
  const files = fs.readdirSync(migDir).filter((f) => f.endsWith('.sql'))
  assert.ok(files.length >= 3)
  for (const f of files) {
    const sql = fs.readFileSync(path.join(migDir, f), 'utf8')
    assert.ok(sql.includes('RECONSTRUCTED'), `${f} marked reconstructed`)
    assert.ok(sql.includes('UNVERIFIED') || sql.includes('VERIFIED-APPLIED'), `${f} states verification status`)
  }
  const rls = fs.readFileSync(path.join(migDir, files.find((f) => f.includes('rls'))), 'utf8')
  assert.ok(rls.includes('user_id = auth.uid()'))
  assert.ok(/on public\.request_logs\s+for insert to authenticated\s+with check \(user_id = auth\.uid\(\)\)/.test(rls))
  assert.ok(/on public\.request_logs\s+for select to authenticated\s+using \(user_id = auth\.uid\(\)\)/.test(rls))
})
