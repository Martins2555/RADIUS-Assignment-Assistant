// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { layoutPages } from '../src/pdfShare.js'

const para = (value) => ({ type: 'paragraph', children: [{ type: 'text', value }] })
const list = (items) => ({
  type: 'list', ordered: false, start: 1,
  children: items.map((v) => ({ type: 'listItem', children: [para(v)] })),
})

let page = 0
let texts = []
const ctx = {
  fillRect() { page++ }, // one full-page white fill per canvas = one page
  fillText(text, x, y) { texts.push({ text, x, y, page }) },
  strokeRect() {}, drawImage() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {},
  measureText(t) { return { width: String(t).length * 10 } },
}
const fakeCanvas = () => ({ width: 0, height: 0, getContext: () => ctx })

beforeEach(() => {
  page = 0
  texts = []
  vi.spyOn(document, 'createElement').mockImplementation((tag, ...rest) =>
    tag === 'canvas' ? fakeCanvas() : Document.prototype.createElement.call(document, tag, ...rest))
})

describe('PDF page layout', () => {
  it('draws no bullet for an empty list item', async () => {
    await layoutPages({ type: 'root', children: [list(['', 'Real point'])] }, { pictures: [], mathImage: async () => null })
    expect(texts.filter((t) => t.text === '\u2022')).toHaveLength(1)
    expect(texts.some((t) => t.text === 'Real')).toBe(true)
  })

  it('keeps a bullet with its text instead of stranding it at a page bottom', async () => {
    // ~39 wrapped lines fill the first page almost exactly.
    const filler = para('word '.repeat(20 * 39).trim())
    await layoutPages({ type: 'root', children: [filler, list(['Last point'])] }, { pictures: [], mathImage: async () => null })
    const bullet = texts.find((t) => t.text === '\u2022')
    const point = texts.find((t) => t.text === 'Last')
    expect(bullet).toBeTruthy()
    expect(point).toBeTruthy()
    expect(bullet.page).toBe(point.page)
    expect(bullet.page).toBeGreaterThan(0)
  })
})
