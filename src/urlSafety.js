// URL allow-lists for model-supplied markdown (audit L2).
//
// A model reply is untrusted content: an arbitrary https: image in it would
// load automatically (tracking pixel / IP + read-time leak), and a stored
// source-chip URL was rendered without any scheme check. So:
//   * markdown images may only come from RADIUS's own Supabase storage
//     (student attachments / avatars), same-origin paths, or inline
//     data:/blob: images the app itself produced. Diagrams and graphs are
//     unaffected — they render as inline SVG components, not <img>.
//   * markdown links and source chips must be https: (plus same-origin,
//     in-page anchors, and mailto:/tel: for links), never javascript:,
//     data:text/html, http:, or credential-bearing URLs.

export function isSafeHttpsUrl(value) {
  try {
    const url = new URL(String(value || ''))
    return url.protocol === 'https:' && Boolean(url.hostname) && !url.username && !url.password
  } catch (e) {
    return false
  }
}

function isSameOriginPath(value) {
  return (value.startsWith('/') && !value.startsWith('//')) || /^\.\.?\//.test(value)
}

export function isAllowedImageSrc(value) {
  const src = String(value || '').trim()
  if (!src) return false
  if (isSameOriginPath(src)) return true
  // Inline images the app produced itself (previews). SVG data URIs are
  // excluded: they are not produced anywhere and can carry script when
  // opened directly.
  if (/^data:image\/(png|jpe?g|gif|webp);/i.test(src)) return true
  if (src.startsWith('blob:')) return true
  try {
    const url = new URL(src)
    const ownStorageHost = url.hostname === 'supabase.co' || url.hostname.endsWith('.supabase.co')
    return (
      url.protocol === 'https:' &&
      ownStorageHost &&
      url.pathname.startsWith('/storage/v1/object/') &&
      !url.username &&
      !url.password
    )
  } catch (e) {
    return false
  }
}

// react-markdown urlTransform: return '' to drop a URL. Replaces the
// library default, so it must reject dangerous schemes itself.
export function markdownUrlTransform(url, key) {
  const value = String(url || '')
  if (key === 'src') return isAllowedImageSrc(value) ? value : ''
  if (value.startsWith('#') || isSameOriginPath(value)) return value
  if (/^mailto:[^@\s]+@[^@\s]+$/i.test(value)) return value
  if (/^tel:\+?[0-9\s-]+$/i.test(value)) return value
  return isSafeHttpsUrl(value) ? value : ''
}
