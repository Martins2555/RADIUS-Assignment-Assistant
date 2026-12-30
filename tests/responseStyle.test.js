// @vitest-environment node
import { describe, it, expect, vi } from 'vitest'
import { polishResponse, isFillerSentence, PRESENTATION_RULES, LEAN_PRESENTATION_RULES } from '../api/_responseStyle.js'

// ---------------------------------------------------------------- unit tests

describe('polishResponse: confident wording', () => {
  it('drops sentence-initial hedging frames and capitalises', () => {
    expect(polishResponse('I think that the pressure rises with temperature.'))
      .toBe('The pressure rises with temperature.')
    expect(polishResponse('I believe the beam is simply supported.'))
      .toBe('The beam is simply supported.')
    expect(polishResponse('It seems that friction opposes motion.'))
      .toBe('Friction opposes motion.')
  })

  it('drops parenthetical and mid-sentence hedges', () => {
    expect(polishResponse('The result, I think, is 42.')).toBe('The result is 42.')
    expect(polishResponse('It probably works because the seal is new.'))
      .toBe('It works because the seal is new.')
    expect(polishResponse('The molecules move faster, maybe.'))
      .toBe('The molecules move faster.')
    expect(polishResponse('Maybe the answer is 42.')).toBe('The answer is 42.')
  })

  it('does not mangle abbreviations, decimals or genuine limits', () => {
    expect(polishResponse('Useful values, e.g. the density of steel is 7850 kg/m3.'))
      .toBe('Useful values, e.g. the density of steel is 7850 kg/m3.')
    expect(polishResponse('The load is 13.75 kN and the deflection is 2.4 mm.'))
      .toBe('The load is 13.75 kN and the deflection is 2.4 mm.')
    // uncertainty that carries real information is left alone
    expect(polishResponse('The value cannot be confirmed without the missing mass.'))
      .toBe('The value cannot be confirmed without the missing mass.')
  })

  it('strips conversational lead-ins', () => {
    expect(polishResponse('Sure! The mitochondria generates ATP.'))
      .toBe('The mitochondria generates ATP.')
    expect(polishResponse('Here is the explanation:\n\nPhotosynthesis converts light energy.'))
      .toBe('Photosynthesis converts light energy.')
  })
})

describe('polishResponse: clean endings', () => {
  it('removes a whole filler closing paragraph', () => {
    const input = 'The resultant force is 42 kN upward.\n\nI hope this helps! Let me know if you need anything else.'
    expect(polishResponse(input)).toBe('The resultant force is 42 kN upward.')
  })

  it('removes filler sentences after the real final answer', () => {
    const input = 'So the final answer is 60 km/h. Would you like me to explain further?'
    expect(polishResponse(input)).toBe('So the final answer is 60 km/h.')
    const input2 = 'The capital is Paris.\n\nFeel free to ask if you have any questions.'
    expect(polishResponse(input2)).toBe('The capital is Paris.')
  })

  it('keeps real conclusions, summaries and tutor check questions', () => {
    expect(polishResponse('In summary, the reaction is 13.75 kN upward.'))
      .toBe('In summary, the reaction is 13.75 kN upward.')
    expect(polishResponse('The core idea is simple.\n\nWhat is 2 + 2?'))
      .toBe('The core idea is simple.\n\nWhat is 2 + 2?')
  })

  it('honours stripClosings=false (tools that mandate a closing offer line)', () => {
    const input = '## Draft\n\nWater covers most of the Earth surface.\n\nLet me know what you would like changed.'
    expect(polishResponse(input, { stripClosings: false })).toBe(input)
    // ...while the same text with closings enabled loses the offer line
    expect(polishResponse(input)).toBe('## Draft\n\nWater covers most of the Earth surface.')
  })

  it('recognises the filler closings named in the brief', () => {
    for (const s of [
      'I hope this helps.',
      'Let me know if you need anything else.',
      'Would you like me to explain further?',
      'Feel free to ask any questions.',
      'Is there anything else you would like to know?',
    ]) expect(isFillerSentence(s), s).toBe(true)
    expect(isFillerSentence('The final answer is 42 kN.')).toBe(false)
  })
})

describe('polishResponse: protected regions are never rewritten', () => {
  it('leaves code fences byte-for-byte intact', () => {
    const input = '```python\n# I think this maybe works\nx = 1  # probably fine\n```\n\nThe program prints 1.'
    expect(polishResponse(input)).toBe(input)
  })

  it('leaves display maths and tables intact', () => {
    const input = '### Step 1: Given\n\n$$\nR_B = 13.75 \\text{ kN}\n$$\n\nThe reaction is 13.75 kN.'
    expect(polishResponse(input)).toBe(input)
    const table = '| Quantity | Value |\n| --- | --- |\n| Force | 42 kN |\n\nThe force is 42 kN.'
    expect(polishResponse(table)).toBe(table)
  })

  it('leaves study-data JSON and graph blocks intact', () => {
    const study = 'Notes here.\n\n<study_data>\n{"flashcards":[{"q":"I think?","a":"maybe 42"}]}\n</study_data>'
    expect(polishResponse(study)).toBe(study)
    const graph = 'Plotted below.\n\n```graph\n{"type":"graph","title":"y = maybe x"}\n```'
    expect(polishResponse(graph)).toBe(graph)
  })

  it('still removes filler written after a code block', () => {
    const input = '```python\nx = 1\n```\n\nLet me know if you need anything else.'
    expect(polishResponse(input)).toBe('```python\nx = 1\n```')
  })

  it('collapses blank runs in prose but not inside fences', () => {
    const input = 'First paragraph.\n\n\n\nSecond.\n\n```text\nline\n\n\nline\n```'
    const out = polishResponse(input)
    expect(out).toContain('First paragraph.\n\nSecond.')
    expect(out).toContain('line\n\n\nline')
  })

  it('passes through empty and non-string input', () => {
    expect(polishResponse('')).toBe('')
    expect(polishResponse(null)).toBe(null)
  })
})

describe('presentation rules blocks', () => {
  it('full rules require confidence, structure and clean endings', () => {
    expect(PRESENTATION_RULES).toContain('CONFIDENT, DIRECT ANSWERS')
    expect(PRESENTATION_RULES).toContain('I hope this helps')
    expect(PRESENTATION_RULES).toContain('Final Answer')
    expect(PRESENTATION_RULES).toContain('never invent the rest')
  })
  it('lean rules carry the same requirements compactly', () => {
    expect(LEAN_PRESENTATION_RULES).toContain('Answer confidently and directly')
    expect(LEAN_PRESENTATION_RULES).toContain('I hope this helps')
  })
})

// ------------------------------------------------------- handler integration

// A database that says yes to everything, so the real handler can run.
const chain = () => {
  const p = new Proxy(function () {}, {
    get: (_, k) => (k === 'then' ? (ok) => ok({ data: null, error: null }) : () => chain()),
  })
  return p
}
vi.mock('../api/_supabase.js', () => ({
  createServerClient: () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'u1' } }, error: null }) },
    from: () => chain(),
    rpc: async () => ({ data: true, error: null }),
    storage: { from: () => chain() },
  }),
}))

let stubReply = 'A complete test answer.'
let lastPrompt = ''
globalThis.fetch = vi.fn(async (url, opts) => {
  const u = String(url)
  let body = {}
  try { body = JSON.parse(opts.body) } catch { /* search etc. */ }
  lastPrompt = JSON.stringify(body)
  const gem = u.match(/models\/([^:]+):/)
  const json = gem
    ? { candidates: [{ content: { parts: [{ text: stubReply }] } }] }
    : { choices: [{ message: { content: stubReply } }] }
  return { ok: true, status: 200, json: async () => json }
})

process.env.GEMINI_API_KEY = 'k'
process.env.GROQ_API_KEY = 'k'
process.env.VITE_SUPABASE_URL = 'http://x'
process.env.VITE_SUPABASE_ANON_KEY = 'k'
process.env.SUPABASE_SERVICE_ROLE_KEY = 'k'
process.env.SECOND_CHECK = 'off'
process.env.GEMINI_MODELS_ORDER = 'gemini-3.5-flash-lite'
const { default: handler } = await import('../api/generate.js')

async function ask(assignmentText, extra = {}) {
  const res = {
    code: 200, body: null, writableFinished: true,
    on() {}, setHeader() {}, write() {}, end() {},
    status(c) { this.code = c; return this },
    json(b) { this.body = b; return this },
  }
  await handler({ method: 'POST', headers: { authorization: 'Bearer t' }, body: { assignmentText, mode: 'calculative', tool: 'chat', history: [], ...extra } }, res)
  return res
}

const HEDGED_ENDING = '\n\nI hope this helps! Let me know if you need anything else.'

describe('handler: confidence and endings across question types', () => {
  it('general knowledge: direct statement, no hedge, ends at the answer', async () => {
    stubReply = '[TYPE:GENERAL]\nI think that the capital of France is Paris.' + HEDGED_ENDING
    const res = await ask('What is the capital of France?', { mode: 'non-calculative' })
    expect(res.code).toBe(200)
    expect(res.body.result).toContain('The capital of France is Paris.')
    expect(res.body.result).not.toContain('I think')
    expect(res.body.result).not.toContain('I hope this helps')
    expect(res.body.result.trimEnd().endsWith('capital of France is Paris.')).toBe(true)
  })

  it('educational explanation: lead-in gone, concept intact', async () => {
    stubReply = '[TYPE:ASSIGNMENT]\nSure! Photosynthesis is probably the process by which plants convert light energy into chemical energy.' + HEDGED_ENDING
    const res = await ask('Explain photosynthesis', { mode: 'non-calculative' })
    expect(res.code).toBe(200)
    expect(res.body.result).toContain('Photosynthesis is the process by which plants convert light energy')
    expect(res.body.result).not.toContain('Sure!')
    expect(res.body.result).not.toContain('probably')
    expect(res.body.result).not.toContain('Let me know')
  })

  it('mathematics: working and boxed answer preserved, filler removed', async () => {
    stubReply = '[TYPE:ASSIGNMENT]\n### Step 1: Rearrange\n\n$$5x = 15$$\n\n### Step 2: Solve\n\n$$x = 3$$\n\n### Final Answer\n\n$$\\boxed{x = 3}$$' + HEDGED_ENDING
    const res = await ask('Solve 5x + 3 = 18')
    expect(res.code).toBe(200)
    expect(res.body.result).toContain('\\boxed{x = 3}')
    expect(res.body.result).toContain('### Final Answer')
    expect(res.body.result).not.toContain('I hope this helps')
  })

  it('mechanical engineering: display maths untouched, hedge removed', async () => {
    stubReply = '[TYPE:ASSIGNMENT]\n### Step 1: Reactions\n\nI think the reaction at B is half the load.\n\n$$\nR_B = 13.75 \\text{ kN}\n$$\n\n### Final Answer\n\n$$\\boxed{R_B = 13.75 \\text{ kN}}$$' + HEDGED_ENDING
    const res = await ask('A simply supported beam of span 5.5 m carries a 25 kN point load at midspan. Find the reactions at the supports.')
    expect(res.code).toBe(200)
    expect(res.body.result).toContain('R_B = 13.75 \\text{ kN}')
    expect(res.body.result).toContain('The reaction at B is half the load.')
    expect(res.body.result).not.toContain('I think')
    expect(res.body.result).not.toContain('Let me know')
  })

  it('numerical calculation: numbers unchanged, ending clean', async () => {
    stubReply = '[TYPE:ASSIGNMENT]\n### Step 1: Speed\n\n$$v = \\frac{120}{2} = 60 \\text{ km/h}$$\n\n### Final Answer\n\n$$\\boxed{v = 60 \\text{ km/h}}$$' + HEDGED_ENDING
    const res = await ask('A car travels 120 km in 2 hours. Find its speed.')
    expect(res.code).toBe(200)
    expect(res.body.result).toContain('60 \\text{ km/h}')
    expect(res.body.result).not.toContain('I hope this helps')
  })

  it('conceptual/technical: reasoning kept, hedging frames removed', async () => {
    stubReply = '[TYPE:ASSIGNMENT]\nI believe that pressure rises with temperature because the molecules move faster, maybe giving more collisions per second.' + HEDGED_ENDING
    const res = await ask('Why does gas pressure increase with temperature?', { mode: 'non-calculative' })
    expect(res.code).toBe(200)
    expect(res.body.result).toContain('Pressure rises with temperature because the molecules move faster, giving more collisions per second.')
    expect(res.body.result).not.toContain('I believe')
    expect(res.body.result).not.toContain('maybe')
  })

  it('the generation prompt carries the presentation rules', async () => {
    stubReply = '[TYPE:ASSIGNMENT]\nA complete test answer.'
    // a substantial calculative question takes the full instruction path
    await ask('Determine the force in every member of a truss with span 8 m and loads of 30 kN and 20 kN.')
    expect(lastPrompt).toMatch(/CONFIDENT, DIRECT ANSWERS|Answer confidently and directly/)
    expect(lastPrompt).toContain('I hope this helps')
  })

  it('writer tool keeps its mandated closing offer line', async () => {
    stubReply = '[TYPE:ASSIGNMENT]\n## Draft\n\nWater covers most of the Earth surface.\n\nLet me know what you would like changed.'
    const res = await ask('Write a short essay on oceans', { tool: 'writer', mode: 'non-calculative' })
    expect(res.code).toBe(200)
    expect(res.body.result).toContain('Let me know what you would like changed.')
  })

  it('deterministic ODE answers are untouched by the polish', async () => {
    stubReply = '[TYPE:ASSIGNMENT]\nI think the answer is 5.3.' + HEDGED_ENDING
    const res = await ask('$$\\frac{dy}{dt}=y-t^2+1,\\qquad y(0)=0.5$$ on $0\\le t\\le 2$. Use RK4 with h=0.5 and discuss convergence.')
    expect(res.code).toBe(200)
    expect(res.body.result).toContain('5.30161') // verified RK4 final from the solver
    expect(res.body.result).toContain('computed by code') // solver verification line intact
    expect(res.body.result).not.toContain('I think the answer is 5.3')
    expect(res.body.result).not.toContain('I hope this helps')
  })
})
