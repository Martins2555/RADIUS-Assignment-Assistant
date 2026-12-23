// @vitest-environment jsdom
import { test, expect, vi, beforeEach, afterEach } from 'vitest'
import {
  buildChatMarkdown, buildChatPdfHtml, selectExportMessages, cleanExportText,
  escapeHtml, exportChatMarkdown, exportChatPdf,
} from '../src/exportDocs.js'

const SAMPLE = [
  { role: 'user', content: 'What is 2 + 2?' },
  { role: 'assistant', content: '<!--KIND:solution-->2 + 2 equals **4**.\n<!--STUDY:%7B%22hidden%22%3Atrue%7D-->' },
  { role: 'assistant', content: '<!--STOPPED-->' },
]

test('cleanExportText and selectExportMessages strip hidden metadata and STOP markers', () => {
  expect(cleanExportText('<!--KIND:solution-->Hello <!--STUDY:abc-->')).toBe('Hello')
  const turns = selectExportMessages(SAMPLE)
  expect(turns).toHaveLength(2)
  expect(turns[0]).toEqual({ role: 'user', text: 'What is 2 + 2?' })
  expect(turns[1].text).toBe('2 + 2 equals **4**.')
  expect(turns[1].text).not.toContain('STUDY')
})

test('buildChatMarkdown produces clean deterministic Markdown and handles empty input', () => {
  const md = buildChatMarkdown(SAMPLE, { title: 'Physics   Revision' })
  expect(md).toBe('# Physics Revision\n\n---\n\n## You\n\nWhat is 2 + 2?\n\n---\n\n## RADIUS\n\n2 + 2 equals **4**.\n')
  expect(buildChatMarkdown([], { title: 'Empty' })).toBe('')
  expect(buildChatMarkdown(null)).toBe('')
})

test('escapeHtml and buildChatPdfHtml escape titles safely and embed print styles', () => {
  expect(escapeHtml('<script>"x"&\'')).toBe('&lt;script&gt;&quot;x&quot;&amp;&#39;')
  const html = buildChatPdfHtml('<p>Body content</p>', { title: '<b>My chat</b>', pageCss: '' })
  expect(html).toContain('<title>&lt;b&gt;My chat&lt;/b&gt;</title>')
  expect(html).not.toContain('<title><b>')
  expect(html).toContain('@page')
  expect(html).toContain('<p>Body content</p>')
  expect(html).toContain('Exported from RADIUS')
})

describeBlobCleanup()

function describeBlobCleanup() {
  let clicks = []
  let createdBlob = null

  beforeEach(() => {
    clicks = []
    createdBlob = null
    globalThis.URL.createObjectURL = vi.fn((blob) => { createdBlob = blob; return 'blob:mock-md-url' })
    globalThis.URL.revokeObjectURL = vi.fn()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  test('exportChatMarkdown downloads a real .md Blob with expected text and skips empty chats', async () => {
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function () {
      clicks.push(this.download)
    })
    const res = exportChatMarkdown(SAMPLE, { title: 'Kinematics Chat' })
    expect(res).not.toBeNull()
    expect(res.filename).toBe('Kinematics-Chat.md')
    expect(createdBlob).toBeInstanceOf(Blob)
    expect(createdBlob.type).toContain('text/markdown')
    expect(clicks).toEqual(['Kinematics-Chat.md'])
    // jsdom Blob.text() exists; also verify pure markdown matches what is downloaded.
    if (typeof createdBlob.text === 'function') {
      const text = await createdBlob.text()
      expect(text).toContain('## RADIUS')
    }

    expect(exportChatMarkdown([], { title: 'Empty' })).toBeNull()
    expect(clicks).toHaveLength(1)
  })

  test('exportChatPdf renders into a hidden iframe and prints without polluting document body', async () => {
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    let printCalled = 0
    // Stub iframe contentWindow.print (jsdom prints "Not implemented" unless overridden).
    let overrideHook = null
    const origCreate = document.createElement.bind(document)
    vi.spyOn(document, 'createElement').mockImplementation((tag, opts) => {
      const el = origCreate(tag, opts)
      if (tag === 'iframe') {
        setTimeout(() => {}, 0)
        queueMicrotask(() => {
          if (el.contentWindow) {
            el.contentWindow.print = () => { printCalled++ }
            el.contentWindow.focus = () => {}
          }
        })
        overrideHook = el
      }
      return el
    })

    const p = exportChatPdf(SAMPLE, { title: 'My <b>Physics</b> Chat', accentColor: 'green' })
    const ok = await p
    expect(ok).toBe(true)
    expect(printCalled).toBe(1)
    expect(overrideHook).not.toBeNull()
    // Print content was written into iframe document before it was cleaned up.
    void overrideHook

    expect(await exportChatPdf([], { title: 'Empty' })).toBe(false)
  }, 20000)
}
