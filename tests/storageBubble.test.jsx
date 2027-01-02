// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MessageBubble } from '../src/chat.jsx'
import { resolveStorageRefs, clearSignedUrlCache } from '../src/storageRefs.js'

const noop = () => {}

describe('attachment display (H3)', () => {
  it('shows a label first, then the freshly signed image; other files stay labels', async () => {
    clearSignedUrlCache()
    globalThis.IS_REACT_ACT_ENVIRONMENT = true
    const createSignedUrls = vi.fn(async (paths, ttl) => ({
      data: paths.map((p) => ({ signedUrl: `https://example.supabase.co/storage/v1/object/sign/assignment-images/${p}?token=fresh-${ttl}` })),
      error: null,
    }))
    const supabase = { storage: { from: () => ({ createSignedUrls }) } }
    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)
    const content = '![assignment image](radius-file:u1/a.png) ![assignment image](radius-file:u2/b.png) Solve this'
    await act(async () => {
      root.render(
        <MessageBubble
          id="m1"
          role="user"
          content={content}
          theme="light"
          onLongPress={noop}
          onCopy={noop}
          onFeedback={noop}
          onShare={noop}
          onExportPdf={noop}
          onReply={noop}
          onResolveStorageRefs={(text) => resolveStorageRefs(text, { supabase, userId: 'u1', supabaseUrl: 'https://example.supabase.co' })}
        />
      )
    })
    const imgs = host.querySelectorAll('img')
    expect(imgs).toHaveLength(1)
    expect(imgs[0].getAttribute('src')).toContain('u1/a.png?token=fresh-3600')
    expect(host.textContent).toContain('Solve this')
    expect(host.innerHTML).not.toContain('u2/')
    expect(host.innerHTML).not.toContain('radius-file:')
    expect(createSignedUrls.mock.calls[0][0]).toEqual(['u1/a.png'])
    await act(async () => root.unmount())
    host.remove()
    clearSignedUrlCache()
  })
})
