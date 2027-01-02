import { test, expect } from 'vitest'
import { diagramStyle, mix, shade, isDarkPalette } from '../src/diagramStyle.js'
import { renderDiagram } from '../src/diagrams.js'
import { renderGraph } from '../src/graphs.js'
import outlines from '../src/countryOutlines.js'

const LIGHT = { text: '#111827', sub: '#4b5563', accent: '#16a34a', bg: '#ffffff', grid: '#d1d5db' }
const DARK = { text: '#f3f4f6', sub: '#9ca3af', accent: '#4ade80', bg: '#111827', grid: '#374151' }

test('colour helpers mix and shade hex colours, pass through non-hex', () => {
  expect(mix('#000000', '#ffffff', 0.5)).toBe('#808080')
  expect(shade('#16a34a', 1)).toBe('#ffffff')
  expect(shade('#16a34a', -1)).toBe('#000000')
  expect(mix('red', '#ffffff', 0.9)).toBe('#ffffff')
  expect(mix('red', '#ffffff', 0.1)).toBe('red')
})

test('dark palette detection follows background luminance', () => {
  expect(isDarkPalette(LIGHT)).toBe(false)
  expect(isDarkPalette(DARK)).toBe(true)
  expect(diagramStyle(DARK).dark).toBe(true)
})

test('gradient ids are unique across diagrams on one page', () => {
  const a = diagramStyle(LIGHT)
  const b = diagramStyle(LIGHT)
  const ids = (defs) => [...defs.matchAll(/id="([^"]+)"/g)].map((m) => m[1])
  const overlap = ids(a.defs).filter((id) => ids(b.defs).includes(id))
  expect(overlap).toEqual([])
  expect(a.defs).toContain('linearGradient')
  expect(a.defs).toContain('radialGradient')
  expect(a.defs).toContain('feDropShadow')
})

test('representative renderers carry shaded solid forms in both themes', () => {
  const specs = [
    { type: 'plant_cell' },
    { type: 'titration' },
    { type: 'prism', apex: 60, incidence: 45, n: 1.5 },
    { type: 'molecule', formula: 'H2O' },
    { type: 'histogram', bins: [{ label: '0-9', value: 3 }, { label: '10-19', value: 7 }] },
    { type: 'country_map', country: 'Africa', highlight: ['Nigeria'] },
    { type: 'beam', length: 6, supports: [{ at: 0, kind: 'pin' }, { at: 6, kind: 'roller' }], loads: [{ at: 3, force: 10 }] },
  ]
  for (const pal of [LIGHT, DARK]) {
    for (const spec of specs) {
      const out = renderDiagram(spec, pal, { countryOutlines: outlines })
      expect(out.svg, spec.type).toContain('Gradient')
      expect(out.svg, spec.type).not.toContain('NaN')
      expect(out.caption, spec.type).toBeTruthy()
    }
  }
})

test('graph shaded region uses a gradient fill, values unchanged', () => {
  const out = renderGraph({
    title: 'Area', curves: [{ expr: 'x^2', label: 'y = x^2' }],
    shade: [{ curve: 1, from: 0, to: 2, label: 'Area' }],
    xmin: -1, xmax: 3, ymin: 0, ymax: 9,
  }, LIGHT)
  expect(out.svg).toContain('-shade-0')
  expect(out.svg).not.toContain('NaN')
})
