// A theme, colour or "enter to send" choice that has not reached the account yet
// (offline, weak network). It stays on the device and is sent again later, so an
// older account value can never overwrite it.
export const SYNCED_PREFS = ['theme_preference', 'accent_color', 'enter_to_send']

const keyFor = (userId) => `radius-user-${userId}-pending-prefs`

export function readPending(userId, storage = globalThis.localStorage) {
  try { return JSON.parse(storage.getItem(keyFor(userId))) || {} } catch (e) { return {} }
}

function writePending(userId, pending, storage) {
  try {
    if (Object.keys(pending).length) storage.setItem(keyFor(userId), JSON.stringify(pending))
    else storage.removeItem(keyFor(userId))
  } catch (e) { /* storage blocked: the save is still attempted */ }
}

// Sends everything still waiting. Returns false if it has to be tried again.
export async function flushPrefs(db, userId, storage = globalThis.localStorage) {
  const sent = readPending(userId, storage)
  if (!Object.keys(sent).length) return true
  try {
    // Supabase reports failures in `error` instead of throwing.
    const { error } = await db.from('profiles').upsert({ user_id: userId, ...sent })
    if (error) return false
  } catch (e) {
    return false
  }
  // Keep anything the student changed again while this was being sent.
  const now = readPending(userId, storage)
  for (const k of Object.keys(sent)) if (now[k] === sent[k]) delete now[k]
  writePending(userId, now, storage)
  return true
}

export function savePref(db, userId, field, value, storage = globalThis.localStorage) {
  writePending(userId, { ...readPending(userId, storage), [field]: value }, storage)
  return flushPrefs(db, userId, storage)
}
