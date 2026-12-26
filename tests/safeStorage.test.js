import { describe, expect, it } from 'vitest'
import { readStoredValue, writeStoredValue, removeStoredValue } from '../src/safeStorage.js'

describe('safeStorage', () => {
  it('reads, writes and removes values when storage works', () => {
    const data = new Map()
    const storage = {
      getItem: (key) => data.has(key) ? data.get(key) : null,
      setItem: (key, value) => data.set(key, String(value)),
      removeItem: (key) => data.delete(key),
    }
    expect(writeStoredValue('theme', 'light', storage)).toBe(true)
    expect(readStoredValue('theme', storage)).toBe('light')
    expect(removeStoredValue('theme', storage)).toBe(true)
    expect(readStoredValue('theme', storage)).toBe(null)
  })

  it('treats blocked or throwing browser storage as an optional cache', () => {
    const blocked = {
      getItem() { throw new DOMException('Storage blocked', 'SecurityError') },
      setItem() { throw new DOMException('Storage blocked', 'SecurityError') },
      removeItem() { throw new DOMException('Storage blocked', 'SecurityError') },
    }
    expect(readStoredValue('theme', blocked)).toBe(null)
    expect(writeStoredValue('theme', 'light', blocked)).toBe(false)
    expect(removeStoredValue('theme', blocked)).toBe(false)
    expect(writeStoredValue('theme', 'light', null)).toBe(false)
  })
})
