// @vitest-environment jsdom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, test } from 'vitest'
import { DiagramBlock } from '../src/DiagramBlock.jsx'

const mounted = []
afterEach(() => {
  mounted.splice(0).forEach(({ root, host }) => {
    act(() => root.unmount())
    host.remove()
  })
  document.body.style.overflow = ''
})

const palette = { text: '#111827', subtext: '#4b5563', accent: '#16a34a', surfaceAlt: '#fff', border: '#ddd', accentSoft: '#dcfce7', bg: '#fff' }

async function renderNigeriaMap() {
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  mounted.push({ root, host })
  await act(async () => {
    root.render(<DiagramBlock kind="diagram" source={'{"type":"country_map","country":"Nigeria"}'} c={palette} print={false} />)
  })
  // Country outline data is a lazy chunk; allow slower CI runners to finish it.
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 1000)) })
  return host
}

test('Explore opens a full-screen overlay; zoom buttons change the viewport; Esc closes', async () => {
  const host = await renderNigeriaMap()
  const explore = [...host.querySelectorAll('button')].find((button) => button.textContent === 'Explore')
  expect(explore).toBeTruthy()
  await act(async () => { explore.click() })

  const dialog = document.querySelector('[role="dialog"][aria-label="Explore map full screen"]')
  expect(dialog).toBeTruthy()
  expect(dialog.style.position).toBe('fixed')
  expect(document.body.style.overflow).toBe('hidden')
  const close = dialog.querySelector('button[aria-label="Close full-screen map"]')
  expect(close).toBeTruthy()
  expect(dialog.textContent).toContain('Download')

  const before = dialog.querySelector('svg path')?.getAttribute('d')
  expect(before).toBeTruthy()
  const zoomIn = dialog.querySelector('button[aria-label="Zoom in"]')
  expect(zoomIn).toBeTruthy()
  await act(async () => { zoomIn.click() })
  const after = dialog.querySelector('svg path')?.getAttribute('d')
  expect(after).not.toBe(before)

  await act(async () => {
    document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  })
  expect(document.querySelector('[role="dialog"]')).toBeNull()
  expect(document.body.style.overflow).toBe('')
})

test('dragging uses a CSS transform during the gesture and commits once on release', async () => {
  const host = await renderNigeriaMap()
  const explore = [...host.querySelectorAll('button')].find((button) => button.textContent === 'Explore')
  await act(async () => { explore.click() })
  const dialog = document.querySelector('[role="dialog"]')
  const mapArea = dialog.children[1]
  // jsdom has no layout; give the map area a real size for gesture maths.
  mapArea.getBoundingClientRect = () => ({ left: 0, top: 0, width: 380, height: 300, right: 380, bottom: 300 })
  const inner = mapArea.firstElementChild
  const allPaths = () => [...dialog.querySelectorAll('svg path')].map((n) => n.getAttribute('d')).join('|')
  const before = allPaths()

  const pointer = (type, x, y) => {
    const e = new window.MouseEvent(type, { bubbles: true, clientX: x, clientY: y })
    Object.defineProperty(e, 'pointerId', { value: 1 })
    return e
  }
  await act(async () => { mapArea.dispatchEvent(pointer('pointerdown', 190, 150)) })
  await act(async () => { mapArea.dispatchEvent(pointer('pointermove', 230, 170)); await new Promise((r) => setTimeout(r, 60)) })
  // Mid-gesture: transform only, the SVG itself is not re-rendered.
  expect(inner.style.transform).toContain('translate(40px, 20px)')
  expect(allPaths()).toBe(before)

  await act(async () => { mapArea.dispatchEvent(pointer('pointerup', 230, 170)) })
  // On release the pan commits to a real map view (crisp re-render).
  expect(allPaths()).not.toBe(before)

  const close = dialog.querySelector('button[aria-label="Close full-screen map"]')
  await act(async () => { close.click() })
  expect(document.querySelector('[role="dialog"]')).toBeNull()
})
