import { test, expect } from 'vitest'
import {
  PRESENTATION_RULES, PRESENTATION_RULES_NONCALC,
  LEAN_PRESENTATION_RULES, LEAN_PRESENTATION_RULES_NONCALC,
  presentationRulesFor, leanPresentationRulesFor,
} from '../api/_responseStyle.js'
import { buildLeanSystemInstruction } from '../api/_leanPrompt.js'
import { renderDiagram, inferType } from '../src/diagrams.js'

process.env.VITE_SUPABASE_URL ||= 'https://example.supabase.co'
process.env.VITE_SUPABASE_ANON_KEY ||= 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJyb2xlIjoiYW5vbiJ9.test'
const { diagramRulesFor } = await import('../api/generate.js')

const palette = { text: '#111827', sub: '#4b5563', accent: '#16a34a', bg: '#fff', grid: '#d1d5db' }

// Issue 1 (2027-01-02): non-calculative answers must not use calculative scaffolding.
test('non-calculative presentation rules ban Given/Solution/Final Answer scaffolding', () => {
  for (const rules of [PRESENTATION_RULES_NONCALC, LEAN_PRESENTATION_RULES_NONCALC]) {
    expect(rules).toMatch(/no "Given"/)
    expect(rules).toMatch(/no "Final Answer"/)
    expect(rules).toMatch(/simple definition/)
    expect(rules).not.toContain('boxed results once')
  }
  expect(PRESENTATION_RULES_NONCALC).toContain('match the form to the question')
})

test('calculative presentation format is unchanged and still selected for calculative/verify', () => {
  expect(presentationRulesFor({ mode: 'calculative' })).toBe(PRESENTATION_RULES)
  expect(presentationRulesFor({ mode: 'non-calculative', tool: 'verify' })).toBe(PRESENTATION_RULES)
  expect(presentationRulesFor({ mode: 'non-calculative' })).toBe(PRESENTATION_RULES_NONCALC)
  expect(leanPresentationRulesFor({ mode: 'calculative' })).toBe(LEAN_PRESENTATION_RULES)
  expect(leanPresentationRulesFor({ mode: 'non-calculative', solving: true })).toBe(LEAN_PRESENTATION_RULES)
  expect(leanPresentationRulesFor({ mode: 'non-calculative' })).toBe(LEAN_PRESENTATION_RULES_NONCALC)
  expect(PRESENTATION_RULES).toContain('### Final Answer')
})

test('lean backup prompt respects mode: non-calculative has no calculative layout', () => {
  const noncalc = buildLeanSystemInstruction({ mode: 'non-calculative' })
  expect(noncalc).toContain('NEVER use calculative scaffolding')
  expect(noncalc).not.toContain('Headings must be academic (Given, Solution, Final Answer)')
  expect(noncalc).not.toContain('For a worked calculation use this layout')
  const calc = buildLeanSystemInstruction({ mode: 'calculative', solving: true })
  expect(calc).toContain('For a worked calculation use this layout')
  expect(calc).toContain('### Final Answer')
})

// Issue 2 (2027-01-02): incline diagram geometry is computed, not model-drawn.
test('incline diagram: single right triangle, true angle, block flat on slope, real labels only', () => {
  const { svg } = renderDiagram({ type: 'incline', angle: 30, mass: 2, mu: 0.2 }, palette)
  const poly = svg.match(/<polygon points="([\d.,\s]+)"/)[1].trim().split(/\s+/).map((q) => q.split(',').map(Number))
  expect(poly).toHaveLength(3)
  const [[ax, ay], [bx, by], [tx, ty]] = poly
  expect(by).toBe(ay) // horizontal base
  expect(tx).toBe(bx) // vertical side above base end: right angle
  expect((ay - ty) / (bx - ax)).toBeCloseTo(Math.tan(Math.PI / 6), 2) // slope really is 30 degrees
  expect(svg).toContain('θ = 30°')
  expect(svg).toContain('2 kg')
  expect(svg).toContain('μ = 0.2')
  expect(svg).not.toContain('?') // no invented dimension
  // Block rotated to the slope angle, centred half its height off the slope line.
  const rect = svg.match(/<rect x="([\d.]+)" y="([\d.]+)" width="64" height="40"[^>]*transform="rotate\((-?[\d.]+) ([\d.]+) ([\d.]+)\)"/)
  expect(Number(rect[3])).toBe(-30)
  const cx = Number(rect[4]); const cy = Number(rect[5])
  const dist = Math.abs((ty - ay) * cx - (tx - ax) * cy + tx * ay - ty * ax) / Math.hypot(ty - ay, tx - ax)
  expect(dist).toBeCloseTo(20, 0) // half block height: base sits exactly on slope
})

test('incline diagram omits labels for values not given', () => {
  const { svg } = renderDiagram({ type: 'incline', angle: 45 }, palette)
  expect(svg).toContain('θ = 45°')
  expect(svg).not.toContain('kg')
  expect(svg).not.toContain('μ')
})

test('incline questions route to the deterministic incline recipe, not sketch', () => {
  const q = 'A 2 kg block slides down a 30 degree incline with friction coefficient 0.2. Find its acceleration.'
  const rules = diagramRulesFor(q)
  expect(rules).toContain('"type":"incline"')
  expect(rules).toContain('NEVER draw an incline with "sketch"')
  expect(inferType({ angle: 30, mass: 2, mu: 0.2 })).toBe('incline')
})
