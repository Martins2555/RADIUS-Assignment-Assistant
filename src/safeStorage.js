// localStorage can be unavailable or throw (private browsing, disabled storage,
// quota limits, or a browser policy). Preferences are optional; storage failures
// must never take down the app render tree.
export function readStoredValue(key, storage) {
  try {
    const target = storage === undefined ? globalThis.localStorage : storage
    return target?.getItem(String(key)) ?? null
  } catch (error) {
    return null
  }
}

export function writeStoredValue(key, value, storage) {
  try {
    const target = storage === undefined ? globalThis.localStorage : storage
    if (!target || typeof target.setItem !== 'function') return false
    target.setItem(String(key), String(value))
    return true
  } catch (error) {
    return false
  }
}

export function removeStoredValue(key, storage) {
  try {
    const target = storage === undefined ? globalThis.localStorage : storage
    if (!target || typeof target.removeItem !== 'function') return false
    target.removeItem(String(key))
    return true
  } catch (error) {
    return false
  }
}
