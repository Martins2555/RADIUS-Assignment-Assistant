const keyFor = (userId) => `radius-background:${String(userId || 'guest')}`
const MAX_FILE_BYTES = 12 * 1024 * 1024
const MAX_DATA_CHARS = 1_600_000

export function getLocalBackground(userId) {
  try { return localStorage.getItem(keyFor(userId)) || '' } catch { return '' }
}

export function clearLocalBackground(userId) {
  try { localStorage.removeItem(keyFor(userId)); return true } catch { return false }
}

export async function saveLocalBackground(userId, file) {
  if (!file || !String(file.type || '').startsWith('image/')) throw new Error('Choose an image file.')
  if (file.size > MAX_FILE_BYTES) throw new Error('Choose an image smaller than 12 MB.')
  if (typeof createImageBitmap !== 'function') throw new Error('This browser cannot prepare a local background image.')
  const bitmap = await createImageBitmap(file)
  try {
    const ratio = Math.min(1, 1440 / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(bitmap.width * ratio))
    canvas.height = Math.max(1, Math.round(bitmap.height * ratio))
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    const data = canvas.toDataURL('image/jpeg', 0.72)
    if (data.length > MAX_DATA_CHARS) throw new Error('That image is too large to save in this browser. Choose a smaller image.')
    localStorage.setItem(keyFor(userId), data)
    return data
  } catch (error) {
    if (error?.name === 'QuotaExceededError') throw new Error('Device storage is full. Remove another saved image and try again.')
    throw error
  } finally { bitmap.close?.() }
}

// ---- Position and zoom maths for the editor ---------------------------------
// zoom 1 fills the frame; the lowest zoom shows the whole picture.
export const MAX_ZOOM = 4
export function zoomLimits(iw, ih, fw, fh) {
  const cover = Math.max(fw / iw, fh / ih)
  return { cover, min: Math.min(fw / iw, fh / ih) / cover, max: MAX_ZOOM }
}
// Where the picture sits in the frame. x and y are the shift from the centre; they
// are limited so a large picture keeps covering and a small one stays inside.
export function placeImage(iw, ih, fw, fh, { zoom, x, y }) {
  const { cover, min, max } = zoomLimits(iw, ih, fw, fh)
  const z = Math.min(max, Math.max(min, zoom))
  const w = iw * cover * z
  const h = ih * cover * z
  const clamp = (v, limit) => Math.min(limit, Math.max(-limit, v))
  const cx = clamp(x, Math.abs(w - fw) / 2)
  const cy = clamp(y, Math.abs(h - fh) / 2)
  return { zoom: z, x: cx, y: cy, w, h, left: (fw - w) / 2 + cx, top: (fh - h) / 2 + cy }
}
