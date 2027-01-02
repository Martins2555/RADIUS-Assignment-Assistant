// @vitest-environment node
// Phase C M6: code-execution coverage for short tricky calculative work.
// Before M6, code_execution needed solving && thinking above low, and
// solving needed a hard/long question, so "Evaluate sin 37°" never got it.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { isTrickyCalculative, classifyTier } from '../api/_routing.js'
import { auditArithmetic } from '../api/_mathGuard.js'
import { _resetBudgetForTests } from '../api/_providerBudget.js'

// Shape table: [category, question]. Every shape must classify tricky in
// calculative mode; the counts are asserted so coverage stays countable.
const TRICKY_SHAPES = [
  ['calculus', 'Integrate x^2 dx'],
  ['calculus', 'Evaluate the integral of sin x'],
  ['calculus', 'Differentiate y = 3x^2 + 2x'],
  ['calculus', 'Find dy/dx when y = x^3'],
  ['calculus', "Find f'(2) for f(x) = x^2"],
  ['trig', 'Evaluate sin 37°'],
  ['trig', 'Find cos(52°)'],
  ['trig', 'Calculate tan 28 degrees'],
  ['trig', 'Use the sine rule with sides 5 and 7'],
  ['trig', 'Solve sin x = 0.5'],
  ['logs-exp', 'Evaluate ln 5'],
  ['logs-exp', 'Find log_2 32'],
  ['logs-exp', 'Solve e^x = 7'],
  ['logs-exp', 'Calculate exp(1.5)'],
  ['logs-exp', 'A population shows exponential growth from 500 at 3% per year'],
  ['roots', 'Simplify sqrt(50)'],
  ['roots', 'Evaluate √18'],
  ['roots', 'Find the cube root of 27'],
  ['roots', String.raw`Simplify \sqrt{72}`],
  ['fractions', 'Calculate 3/4 + 5/6'],
  ['fractions', String.raw`Evaluate \frac{7}{8} - \frac{1}{4}`],
  ['fractions', 'Simplify 18/24'],
  ['fractions', 'Work out 2 1/3 × 3'],
  ['fractions', 'Find 3/5 of 240'],
  ['unit-conversion', 'Convert 72 km/h to m/s'],
  ['unit-conversion', 'Express 5 km in m'],
  ['unit-conversion', 'Convert 180 degrees to radians'],
  ['unit-conversion', 'Change 2.5 kg into g'],
  ['multi-step', 'Calculate the force, then find the acceleration'],
  ['multi-step', 'Solve x^2 + 5x + 6 = 0'],
  ['multi-step', 'Solve the simultaneous equations x + y = 5 and x - y = 1'],
  ['multi-step', 'Find compound interest on 5000 at 4% for 3 years'],
  ['multi-step', 'Evaluate (12.5 + 3.75) × 4 - 9'],
  ['multi-step', 'Calculate 2^-3'],
]

// [question, mode] pairs that must stay routine.
const ROUTINE_SHAPES = [
  ['What is osmosis?', 'non-calculative'],
  ['Explain what sin means', 'calculative'],
  ['Differentiate between speed and velocity', 'calculative'],
  ['What is a square root?', 'calculative'],
  ['What is an integral?', 'calculative'],
  ['Explain the log table', 'calculative'],
  ['Solve 5x + 3 = 18', 'calculative'],
  ['What is 15% of 240?', 'calculative'],
  ['A car travels 120 km in 2 hours. Find its speed.', 'calculative'],
  ['Double 37', 'calculative'],
  ['Explain sin 37 degrees', 'non-calculative'],
  ['Write an essay about exponential growth', 'non-calculative'],
  ['Thanks', 'calculative'],
]

describe('isTrickyCalculative shape table', () => {
  it('covers every tricky shape, counted by category', () => {
    const counts = {}
    for (const [category, text] of TRICKY_SHAPES) {
      expect(isTrickyCalculative({ text, mode: 'calculative', tool: 'chat' }), text).toBe(true)
      counts[category] = (counts[category] || 0) + 1
    }
    expect(counts).toEqual({
      calculus: 5, trig: 5, 'logs-exp': 5, roots: 4, fractions: 5, 'unit-conversion': 4, 'multi-step': 6,
    })
    expect(TRICKY_SHAPES).toHaveLength(34)
  })
  it('leaves routine and definition questions alone', () => {
    for (const [text, mode] of ROUTINE_SHAPES) {
      expect(isTrickyCalculative({ text, mode, tool: 'chat' }), text).toBe(false)
    }
    expect(ROUTINE_SHAPES).toHaveLength(13)
  })
  it('verify tool counts even without calculative mode', () => {
    expect(isTrickyCalculative({ text: 'Check: sin 30° = 0.6', mode: 'non-calculative', tool: 'verify' })).toBe(true)
  })
})

describe('tier bump for tricky calculative', () => {
  it('bumps tier 1 to tier 2, never to tier 3', () => {
    // One number: tier 1 before M6, tier 2 now.
    expect(classifyTier({ mode: 'calculative', tool: 'chat', text: 'Evaluate sin 37°' })).toBe(2)
    expect(classifyTier({ mode: 'calculative', tool: 'chat', text: 'Integrate x^2 dx' })).toBe(2)
    expect(classifyTier({ mode: 'calculative', tool: 'chat', text: 'Evaluate ln 5' })).toBe(2)
  })
  it('routine, light, self and non-calculative work is unchanged', () => {
    expect(classifyTier({ mode: 'calculative', tool: 'chat', text: 'Double 37' })).toBe(1)
    expect(classifyTier({ mode: 'non-calculative', tool: 'chat', text: 'Explain sin 37 degrees' })).toBe(1)
    expect(classifyTier({ mode: 'calculative', tool: 'chat', text: 'Evaluate sin 37°', lightMsg: true })).toBe(1)
    expect(classifyTier({ mode: 'calculative', tool: 'chat', text: 'Evaluate sin 37°', selfMsg: true })).toBe(1)
    // Reserve tier still comes only from its existing routes.
    expect(classifyTier({ mode: 'calculative', tool: 'verify', text: 'Check sin 30° = 0.6' })).toBe(3)
    expect(classifyTier({ mode: 'calculative', tool: 'chat', text: 'Evaluate sin 37°', hasPdf: true })).toBe(3)
  })
})

describe('auditArithmetic: trig, logs and exp segments', () => {
  const correct = [
    String.raw`$$\sin 30^\circ = 0.5$$`,
    String.raw`$$\cos(60^\circ) = 0.5$$`,
    String.raw`$$\tan 45^\circ = 1$$`,
    String.raw`$$2\sin 30^\circ = 1$$`,
    String.raw`$$\sin^2 30^\circ + \cos^2 30^\circ = 1$$`,
    String.raw`$$\sin(30^\circ + 15^\circ) \approx 0.707$$`,
    String.raw`$$\sin 37^\circ \approx 0.60$$`,
    String.raw`$$\sin 30 degrees = 0.5$$`,
    String.raw`$$\ln e = 1$$`,
    String.raw`$$\ln(10) \approx 2.303$$`,
    String.raw`$$\ln(10) = 2.30$$`,
    String.raw`$$\log 1000 = 3$$`,
    String.raw`$$\log_2 8 = 3$$`,
    String.raw`$$\log_{2}(32) = 5$$`,
    String.raw`$$log2(8) = 3$$`,
    String.raw`$$\log 10^3 = 3$$`,
    String.raw`$$\ln e^2 = 2$$`,
    String.raw`$$\exp(1) \approx 2.718$$`,
    String.raw`$$e^2 \approx 7.389$$`,
    String.raw`$$e^{-1} \approx 0.368$$`,
    String.raw`$$e^{\ln 5} = 5$$`,
    String.raw`$$\frac{\ln 100}{\ln 10} = 2$$`,
    String.raw`$$\sin 30^\circ \times 10 \text{ m} = 5 \text{ m}$$`,
  ]
  it('passes correct trig/log/exp working', () => {
    for (const line of correct) expect(auditArithmetic(line), line).toEqual([])
  })
  const wrong = [
    String.raw`$$\sin 30^\circ = 0.6$$`,
    String.raw`$$\cos(60^\circ) = 0.6$$`,
    String.raw`$$\tan 45^\circ = 1.2$$`,
    String.raw`$$\ln(10) \approx 2.5$$`,
    String.raw`$$\log_2 8 = 4$$`,
    String.raw`$$\log 1000 = 2$$`,
    String.raw`$$e^2 \approx 7.0$$`,
    String.raw`$$\exp(1) = 2.5$$`,
  ]
  it('flags wrong trig/log/exp working', () => {
    for (const line of wrong) expect(auditArithmetic(line), line).toHaveLength(1)
    expect(auditArithmetic(String.raw`$$\sin 30^\circ = 0.6$$`)[0].line).toContain('sin(30°)')
  })
  const unaudited = [
    String.raw`$$\sin 30 = 0.5$$`, // no degree mark: radians would be a guess
    String.raw`$$\sin^{-1}(0.5) = 30^\circ$$`, // inverse trig stays unaudited
    String.raw`$$\ln x = 2$$`, // symbolic
    String.raw`$$e^x = 5$$`, // symbolic exponent
    String.raw`$$\tan 90^\circ = 100$$`, // undefined, not a slip to report
    String.raw`$$\sin 30^\circ \times 10 \text{ m} = 500 \text{ cm}$$`, // unit change: existing skip
    String.raw`$$30^\circ = 0.524$$`, // bare angle conversion stays unaudited
  ]
  it('leaves ambiguous or symbolic segments unaudited', () => {
    for (const line of unaudited) expect(auditArithmetic(line), line).toEqual([])
  })
})

// Through the real handler, with only Gemini configured. Tier 2 order puts
// Flash-Lite before Flash, so lite is made unavailable (404, which does not
// cool the whole Gemini family the way a 429/503 does) where Flash must
// serve: that is the production shape too (strong backups first, Flash late,
// code execution only when Flash actually answers).
const chain = () => new Proxy(function () {}, { get: (_, k) => (k === 'then' ? (ok) => ok({ data: null, error: null }) : () => chain()) })
vi.mock('../api/_supabase.js', () => ({
  createServerClient: () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'u1' } }, error: null }) },
    from: () => chain(), rpc: async () => ({ data: true, error: null }), storage: { from: () => chain() },
  }),
}))
vi.mock('../api/_plan.js', () => ({ resolvePlan: async () => ({ plan: 'plus' }) })) // verify is a Plus tool
for (const k of ['GROQ_API_KEY', 'MISTRAL_API_KEY', 'OPENROUTER_API_KEY', 'CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_ACCOUNT_ID', 'ROUTING_V2', 'THINK_HARD', 'GEMINI_MODELS_ORDER', 'ACADEMIC_MODELS_ORDER']) delete process.env[k]
process.env.GEMINI_API_KEY = 'k'
process.env.VITE_SUPABASE_URL = 'http://x'
process.env.VITE_SUPABASE_ANON_KEY = 'k'
process.env.SUPABASE_SERVICE_ROLE_KEY = 'k'
process.env.SECOND_CHECK = 'off'
const { default: handler } = await import('../api/generate.js')

const calls = []
let replies = {}
globalThis.fetch = vi.fn(async (url, opts) => {
  const model = String(url).match(/models\/([^:]+):/)?.[1] || 'backup'
  const body = JSON.parse(opts.body)
  calls.push({ model, level: body.generationConfig?.thinkingConfig?.thinkingLevel, tools: !!body.tools })
  const queue = replies[model] || []
  const status = queue.length ? queue.shift() : 200
  const json = status !== 200
    ? { error: { message: 'nope' } }
    : { candidates: [{ content: { parts: [{ text: 'A complete test answer.' }] }, finishReason: 'STOP' }] }
  return { ok: status === 200, status, headers: { get: () => null }, json: async () => json }
})

async function ask(assignmentText, extra = {}) {
  calls.length = 0
  const res = {
    code: 200, body: null, writableFinished: true,
    on() {}, setHeader() {}, write() {}, end() {},
    status(c) { this.code = c; return this },
    json(b) { this.body = b; return this },
  }
  await handler({ method: 'POST', headers: { authorization: 'Bearer t' }, body: { assignmentText, mode: 'calculative', tool: 'chat', history: [], ...extra } }, res)
  return res
}

describe('code execution through the real handler', () => {
  beforeEach(() => { replies = {}; _resetBudgetForTests() })

  it('short tricky calculative gets code_execution on the low body when Flash serves, same call', async () => {
    replies = { 'gemini-3.5-flash-lite': [404] }
    const res = await ask('Evaluate sin 37°')
    expect(res.code).toBe(200)
    // Lite (tier 2, before Flash) keeps the plain low body; Flash gets the
    // tool at thinking low. No extra call beyond the normal chain.
    expect(calls).toEqual([
      { model: 'gemini-3.5-flash-lite', level: 'low', tools: false },
      { model: 'gemini-3.8-flash', level: 'low', tools: true },
    ])
  })

  it('a 400 tool refusal retries the same Flash model on the plain low body', async () => {
    replies = { 'gemini-3.5-flash-lite': [404], 'gemini-3.8-flash': [400] }
    const res = await ask('Evaluate ln 5')
    expect(res.code).toBe(200)
    expect(calls).toEqual([
      { model: 'gemini-3.5-flash-lite', level: 'low', tools: false },
      { model: 'gemini-3.8-flash', level: 'low', tools: true },
      { model: 'gemini-3.8-flash', level: 'low', tools: false },
    ])
  })

  it('tricky verify keeps its longer thinking and gains code execution', async () => {
    const res = await ask('Check this working: sin 30° = 0.6', { tool: 'verify' })
    expect(res.code).toBe(200)
    expect(calls[0]).toEqual({ model: 'gemini-3.8-flash', level: 'medium', tools: true })
  })

  it('routine and non-calculative questions keep plain bodies', async () => {
    await ask('Double 37')
    expect(calls).toEqual([{ model: 'gemini-3.5-flash-lite', level: 'low', tools: false }])
    await ask('Explain sin 37 degrees', { mode: 'non-calculative' })
    expect(calls).toEqual([{ model: 'gemini-3.5-flash-lite', level: 'low', tools: false }])
  })
})
