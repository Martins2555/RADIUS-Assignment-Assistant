import { test, expect, vi, afterEach } from 'vitest'
import { DIAGRAM_REGISTRY, DIAGRAM_TYPES, selectDiagramRecipes, aliasFor } from '../src/diagramRegistry.js'
import { inferType, renderDiagram } from '../src/diagrams.js'
import { normalizeSpec, finalizeDrawings, checkSpec } from '../src/drawingExtract.js'

process.env.VITE_SUPABASE_URL ||= 'https://example.supabase.co'
process.env.VITE_SUPABASE_ANON_KEY ||= 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJyb2xlIjoiYW5vbiJ9.test'
const { diagramRulesFor, aiDrawingSpec } = await import('../api/generate.js')

const palette = { text: '#111827', sub: '#4b5563', accent: '#16a34a', bg: '#fff', grid: '#d1d5db' }
const recipeNumbers = (prompt) => [...prompt.matchAll(/^(\d+)\. /gm)].map((m) => Number(m[1]))

test('registry covers every diagram type exactly once, with unique recipes', () => {
  const ids = DIAGRAM_REGISTRY.map((e) => e.id)
  expect(new Set(ids).size).toBe(ids.length)
  for (const type of DIAGRAM_TYPES) expect(ids).toContain(type)
  const recipes = DIAGRAM_REGISTRY.map((e) => e.recipe).filter((r) => r != null)
  expect(new Set(recipes).size).toBe(recipes.length)
  for (const entry of DIAGRAM_REGISTRY) {
    expect(entry.render, entry.id).toBeTruthy()
    expect(entry.schema, entry.id).toBeTruthy()
  }
})

test('SFD/BMD questions get recipe 13 (never sent before), not the network recipe', () => {
  const prompt = diagramRulesFor('Draw the shear force and bending moment diagrams for a simply supported beam with a UDL')
  const nums = recipeNumbers(prompt)
  expect(nums).toContain(13)
  expect(nums).not.toContain(11)
})

test('beam and truss questions no longer pull the network recipe', () => {
  expect(recipeNumbers(diagramRulesFor('Draw a beam with a pin and roller support and a point load'))).toContain(3)
  expect(recipeNumbers(diagramRulesFor('Draw a beam with a pin and roller support and a point load'))).not.toContain(11)
  const truss = recipeNumbers(diagramRulesFor('Draw the truss and find the member forces'))
  expect(truss).toContain(20)
  expect(truss).not.toContain(11)
  // The network recipe still arrives for actual network/concept questions.
  expect(recipeNumbers(diagramRulesFor('Draw a computer architecture diagram with CPU and memory'))).toContain(11)
})

test('sketch and svg last-resort recipes are always included, topic recipes capped at 3', () => {
  const prompts = [
    'Draw a circuit with a battery and resistor',
    'Draw the shear force diagram, the truss, the circuit, the lens ray diagram and the wave',
  ]
  for (const q of prompts) {
    const nums = recipeNumbers(diagramRulesFor(q))
    expect(nums, q).toContain(9)
    expect(nums, q).toContain(19)
    expect(nums.filter((n) => n !== 9 && n !== 19).length, q).toBeLessThanOrEqual(3)
  }
  // A leaf cross-section has a fixed template (Phase 2), so the sketch/SVG
  // last-resort recipes are withheld, like supply/demand and geometry.
  expect(selectDiagramRecipes('Draw a labelled diagram of a leaf').recipeIds).toEqual([34])
})

test('aliases normalise to canonical types, pinning kind where the name implies it', () => {
  expect(normalizeSpec({ type: 'Shear Force Diagram' }).type).toBe('sfd')
  expect(normalizeSpec({ type: 'truss' }).type).toBe('structure')
  expect(normalizeSpec({ type: 'longitudinal-wave' })).toMatchObject({ type: 'wave', kind: 'longitudinal' })
  expect(normalizeSpec({ type: 'convex mirror' })).toMatchObject({ type: 'mirror', kind: 'convex' })
  expect(normalizeSpec({ type: 'atwood machine' })).toMatchObject({ type: 'pulley', kind: 'atwood' })
  expect(normalizeSpec({ type: 'map', country: 'Nigeria' }).type).toBe('country_map')
  expect(aliasFor('nonsense_type')).toBeNull()
})

test('type inference from spec shape is unchanged for existing types', () => {
  expect(inferType({ curves: [] })).toBe('graph')
  expect(inferType({ points: {}, members: [] })).toBe('structure')
  expect(inferType({ parts: [] })).toBe('circuit')
  expect(inferType({ supports: [] })).toBe('beam')
  expect(inferType({ forces: [] })).toBe('fbd')
  expect(inferType({ angle: 30, mu: 0.2 })).toBe('incline')
  expect(inferType({ f: 10, u: 25 })).toBe('lens')
  expect(inferType({ v0: 20, angle: 45 })).toBe('projectile')
  expect(inferType({ m1: 2, m2: 3 })).toBe('pulley')
  expect(inferType({ nodes: [] })).toBe('flow')
  expect(inferType({ items: [] })).toBe('sketch')
  expect(inferType({ h: 1, k: 1, l: 1 })).toBe('miller_plane')
  expect(inferType({ type: 'beam', supports: [] })).toBe('beam')
})

test('finalizeDrawings reports diagram events for the trail log', () => {
  const model = finalizeDrawings('Here:\n\n```diagram\n{"type":"incline","angle":30,"mass":2}\n```', { question: 'draw the incline', tool: 'chat' })
  expect(model.events).toEqual([{ type: 'incline', source: 'model' }])

  const fallback = finalizeDrawings('The acceleration is 1.5 m/s^2.', { question: 'A 2 kg block slides on a 30 degree incline. Draw it.', tool: 'chat', diagramExpected: true })
  expect(fallback.events).toContainEqual({ type: 'incline', source: 'fallback' })

  const dropped = finalizeDrawings('Here:\n\n```diagram\n{"type":"miller_plane","h":1}\n```', { question: 'draw the plane', tool: 'chat' })
  expect(dropped.drawn).toBe(0)
  expect(dropped.events).toContainEqual({ type: 'miller_plane', source: 'dropped' })
})

test('quality gate rejects a spec that renders non-finite geometry', () => {
  // A beam with a non-numeric length must not reach the student as NaN SVG.
  expect(() => checkSpec({ type: 'beam', length: 'wide', supports: [{ kind: 'pin', at: 0 }], loads: [] })).toThrow()
  const out = renderDiagram({ type: 'beam', length: 6, supports: [{ kind: 'pin', at: 0 }, { kind: 'roller', at: 6 }], loads: [] }, palette)
  expect(out.svg).not.toMatch(/NaN|Infinity/)
})

afterEach(() => { vi.unstubAllGlobals(); delete process.env.GROQ_API_KEY })

test('drawing retry uses the tier-1 Groq 20b pool, never Gemini', async () => {
  process.env.GROQ_API_KEY = 'test-key'
  const calls = []
  vi.stubGlobal('fetch', async (url, opts) => {
    calls.push({ url, body: JSON.parse(opts.body) })
    return {
      ok: true,
      json: async () => ({ choices: [{ message: { content: '{"type":"incline","angle":30,"mass":2}' } }] }),
    }
  })
  const spec = await aiDrawingSpec({ question: 'draw the incline', reply: 'A 2 kg block on a 30 degree incline.' })
  expect(spec).toMatchObject({ type: 'incline', angle: 30 })
  expect(calls).toHaveLength(1)
  expect(calls[0].url).toContain('api.groq.com')
  expect(calls[0].url).not.toContain('googleapis')
  expect(calls[0].body.model).toContain('20b')
})

test('drawing retry returns null (no Gemini fallback) when no tier-1 pool is configured', async () => {
  delete process.env.GROQ_API_KEY
  delete process.env.CLOUDFLARE_ACCOUNT_ID
  delete process.env.CLOUDFLARE_API_TOKEN
  const fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
  expect(await aiDrawingSpec({ question: 'draw it', reply: 'text' })).toBeNull()
  expect(fetchMock).not.toHaveBeenCalled()
})
