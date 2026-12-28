// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { zoomLimits, placeImage } from '../src/background.js'
import { BackgroundEditor } from '../src/backgroundEditor.jsx'

describe('background position maths', () => {
  it('starts centred and filling the screen', () => {
    const p = placeImage(2000, 1000, 400, 800, { zoom: 1, x: 0, y: 0 })
    expect([p.w, p.h, p.left, p.top]).toEqual([1600, 800, -600, 0])
  })
  it('can zoom out to the whole picture, centred', () => {
    const { min } = zoomLimits(2000, 1000, 400, 800)
    const p = placeImage(2000, 1000, 400, 800, { zoom: min, x: 0, y: 0 })
    expect([p.w, p.h, p.left, p.top]).toEqual([400, 200, 0, 300])
  })
  it('cannot be dragged past its edge', () => {
    expect(placeImage(2000, 1000, 400, 800, { zoom: 1, x: 9999, y: 9999 })).toMatchObject({ x: 600, y: 0 })
  })
})

describe('background editor', () => {
  it('shows the controls and can be cancelled', () => {
    URL.createObjectURL = () => 'blob:test'
    URL.revokeObjectURL = () => {}
    const onCancel = vi.fn()
    globalThis.IS_REACT_ACT_ENVIRONMENT = true
    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)
    act(() => root.render(<BackgroundEditor file={new Blob()} c={{ accent: '#000', border: '#000', accentText: '#fff' }} onCancel={onCancel} onSave={() => {}} />))
    expect(host.querySelector('[aria-label="Zoom"]')).toBeTruthy()
    act(() => [...host.querySelectorAll('button')].find((n) => n.textContent === 'Cancel').click())
    expect(onCancel).toHaveBeenCalled()
    act(() => root.unmount())
  })
})
