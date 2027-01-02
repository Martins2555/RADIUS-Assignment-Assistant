import { describe, expect, it } from 'vitest'
import { isAllowedImageSrc, isSafeHttpsUrl, markdownUrlTransform } from '../src/urlSafety.js'

const ownImage = 'https://example.supabase.co/storage/v1/object/sign/assignment-images/u/p.png?token=abc'
const ownAvatar = 'https://example.supabase.co/storage/v1/object/public/avatars/u/a.jpg?t=1'

describe('source-chip URLs must be https (L2)', () => {
  it('accepts ordinary https sources', () => {
    expect(isSafeHttpsUrl('https://en.wikipedia.org/wiki/Momentum')).toBe(true)
    expect(isSafeHttpsUrl('https://www.bbc.com/news/article')).toBe(true)
  })

  it('rejects other schemes, credentials, and junk', () => {
    expect(isSafeHttpsUrl('http://example.com/page')).toBe(false)
    expect(isSafeHttpsUrl('javascript:alert(1)')).toBe(false)
    expect(isSafeHttpsUrl('data:text/html,<script>1</script>')).toBe(false)
    expect(isSafeHttpsUrl('https://user:pass@example.com/')).toBe(false)
    expect(isSafeHttpsUrl('//example.com/page')).toBe(false)
    expect(isSafeHttpsUrl('not a url')).toBe(false)
    expect(isSafeHttpsUrl('')).toBe(false)
    expect(isSafeHttpsUrl(null)).toBe(false)
  })
})

describe('markdown images are restricted to own storage (L2)', () => {
  it('allows student attachments, avatars, same-origin and inline images', () => {
    expect(isAllowedImageSrc(ownImage)).toBe(true)
    expect(isAllowedImageSrc(ownAvatar)).toBe(true)
    expect(isAllowedImageSrc('/logo.webp')).toBe(true)
    expect(isAllowedImageSrc('data:image/png;base64,iVBORw0KGgo=')).toBe(true)
    expect(isAllowedImageSrc('blob:https://radius.example/1234')).toBe(true)
  })

  it('blocks external tracking pixels and look-alike hosts', () => {
    expect(isAllowedImageSrc('https://tracker.example/pixel.png')).toBe(false)
    expect(isAllowedImageSrc('https://cdn.example.com/image.png')).toBe(false)
    expect(isAllowedImageSrc('https://example.supabase.co.evil.com/storage/v1/object/sign/x.png')).toBe(false)
    expect(isAllowedImageSrc('https://evilsupabase.co/storage/v1/object/sign/x.png')).toBe(false)
    expect(isAllowedImageSrc('https://example.supabase.co/auth/v1/verify')).toBe(false)
    expect(isAllowedImageSrc('http://example.supabase.co/storage/v1/object/sign/x.png')).toBe(false)
    expect(isAllowedImageSrc('//tracker.example/pixel.png')).toBe(false)
    expect(isAllowedImageSrc('data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=')).toBe(false)
    expect(isAllowedImageSrc('javascript:alert(1)')).toBe(false)
    expect(isAllowedImageSrc('')).toBe(false)
  })
})

describe('markdownUrlTransform', () => {
  it('keeps legit links and drops dangerous ones', () => {
    expect(markdownUrlTransform('https://en.wikipedia.org/wiki/Momentum', 'href')).toBe('https://en.wikipedia.org/wiki/Momentum')
    expect(markdownUrlTransform(ownImage, 'href')).toBe(ownImage)
    expect(markdownUrlTransform('#section', 'href')).toBe('#section')
    expect(markdownUrlTransform('/about', 'href')).toBe('/about')
    expect(markdownUrlTransform('mailto:teacher@school.edu', 'href')).toBe('mailto:teacher@school.edu')
    expect(markdownUrlTransform('javascript:alert(1)', 'href')).toBe('')
    expect(markdownUrlTransform('data:text/html;base64,PHNjcmlwdD4=', 'href')).toBe('')
    expect(markdownUrlTransform('http://phishing.example/login', 'href')).toBe('')
    expect(markdownUrlTransform('//phishing.example/login', 'href')).toBe('')
  })

  it('applies the image allow-list to src', () => {
    expect(markdownUrlTransform(ownImage, 'src')).toBe(ownImage)
    expect(markdownUrlTransform('https://tracker.example/pixel.png', 'src')).toBe('')
    expect(markdownUrlTransform('https://en.wikipedia.org/wiki/Momentum', 'src')).toBe('')
  })
})
