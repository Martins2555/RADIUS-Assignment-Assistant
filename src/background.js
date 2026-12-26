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
