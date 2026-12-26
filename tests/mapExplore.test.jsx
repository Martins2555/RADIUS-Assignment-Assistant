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
})

test('map zoom buttons change the rendered viewport after entering Explore', async () => {
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  mounted.push({ root, host })
  const c = { text: '#111827', subtext: '#4b5563', accent: '#16a34a', surfaceAlt: '#fff', border: '#ddd', accentSoft: '#dcfce7' }
  await act(async () => {
    root.render(<DiagramBlock kind="diagram" source={'{"type":"country_map","country":"Nigeria"}'} c={c} print={false} />)
  })
  // Country outline data is a lazy chunk; allow slower CI runners to finish it.
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 1000)) })
  const explore = [...host.querySelectorAll('button')].find((button) => button.textContent === 'Explore')
  expect(explore).toBeTruthy()
  await act(async () => { explore.click() })
  const polygon = host.querySelector('svg polygon')
  const before = polygon?.getAttribute('points')
  expect(before).toBeTruthy()
  const zoomIn = host.querySelector('button[aria-label="Zoom in"]')
  expect(zoomIn).toBeTruthy()
  await act(async () => { zoomIn.click() })
  const after = host.querySelector('svg polygon')?.getAttribute('points')
  expect(after).not.toBe(before)
})
