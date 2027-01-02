// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { isAcademic, isHardAcademic, academicModels, academicThinking, takesThinkingLevel } from '../api/_academicRoute.js'
import { _resetBudgetForTests } from '../api/_providerBudget.js'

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

const calls = []
let replies = {}
let lastBodyJson = ''
globalThis.fetch = vi.fn(async (url, opts) => {
  const u = String(url)
  const gem = u.match(/models\/([^:]+):/)
  const body = JSON.parse(opts.body)
  lastBodyJson = JSON.stringify(body)
  const model = gem ? gem[1] : body.model
  calls.push({ model, level: body.generationConfig?.thinkingConfig?.thinkingLevel, max: body.generationConfig?.maxOutputTokens })
  const status = replies[model] || 200
  const json = status !== 200 ? { error: { message: 'nope' } } : gem
    ? { candidates: [{ content: { parts: [{ text: 'A complete test answer.' }] } }] }
    : { choices: [{ message: { content: 'A complete backup answer.' } }] }
  return { ok: status === 200, status, json: async () => json }
})

process.env.GEMINI_API_KEY = 'k'
process.env.GROQ_API_KEY = 'k'
process.env.VITE_SUPABASE_URL = 'http://x'
process.env.VITE_SUPABASE_ANON_KEY = 'k'
process.env.SUPABASE_SERVICE_ROLE_KEY = 'k'
process.env.SECOND_CHECK = 'off' // the check has its own tests
process.env.GEMINI_MODELS_ORDER = 'gemini-3.5-flash-lite' // what production has
const { default: handler } = await import('../api/generate.js')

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

const TRUSS = 'Determine the force in every member of a truss with span 8 m and loads of 30 kN and 20 kN.'

describe('routing through the real handler', () => {
  beforeEach(() => { replies = {}; _resetBudgetForTests() })
  it('hard maths goes to the strongest model with high thinking', async () => {
    const res = await ask(TRUSS)
    expect(res.code).toBe(200)
    expect(calls[0]).toMatchObject({ model: 'gemini-3.8-flash', level: 'medium', max: 16384 })
  })
  it('simple questions take the fast route, in both modes', async () => {
    for (const [q, mode] of [['What is 15% of 240?', 'calculative'], ['Solve 5x + 3 = 18', 'calculative'], ['A car travels 120 km in 2 hours. Find its speed.', 'calculative'], ['What is osmosis?', 'non-calculative']]) {
      await ask(q, { mode })
      expect(calls[0].model).not.toBe('gemini-helium')
      expect(calls[0].level).not.toBe('high')
      expect(calls[0].level).not.toBe('medium')
    }
  })
  it('simple chat takes tier 1, not the strongest Groq model', async () => {
    // Routing v2: routine chat goes to the Flash-Lite pool first; the old
    // fast lane burned gpt-oss-120b (100/day free) on the easiest questions.
    await ask('tell me a joke', { mode: 'non-calculative' })
    expect(calls[0].model).toBe('gemini-3.5-flash-lite')
  })
  it('a busy strong model hands over to the next Gemini, not to a small one', async () => {
    replies = { 'gemini-3.8-flash': 429 }
    const res = await ask(TRUSS)
    expect(res.code).toBe(200)
    expect(calls.map((c) => c.model).slice(0, 2)).toEqual(['gemini-3.8-flash', 'gemini-helium'])
    await ask(TRUSS)
    // Provider budget: the 429 cools that pool, so the next request starts
    // with the next strong model instead of wasting its wait on a known 429.
    expect(calls[0].model).toBe('gemini-helium')
  })
  it('an unavailable model is skipped', async () => {
    replies = { 'gemini-3.8-flash': 404 }
    await ask(TRUSS)
    expect(calls.map((c) => c.model)).toEqual(['gemini-3.8-flash', 'gemini-helium'])
  })
  it('a model that rejects the thinking level is retried at low', async () => {
    replies = { 'gemini-3.8-flash': 400 }
    await ask(TRUSS)
    expect(calls.slice(0, 2)).toMatchObject([{ level: 'medium' }, { level: 'low' }])
  })

  // ODE gate (bug report 2026-12-29): the deterministic engine must fire on
  // the phrasings students actually type, replacing the AI's arithmetic.
  const LATEX_ODE = '$$\\frac{dy}{dt}=y-t^2+1,\\qquad y(0)=0.5$$ on $0\\le t\\le 2$. Use Euler, Heun and RK4 with h=0.5 and discuss convergence.'
  it('a LaTeX-phrased ODE question is answered by the deterministic solver, not the model', async () => {
    const res = await ask(LATEX_ODE)
    expect(res.code).toBe(200)
    expect(res.body.result).toContain('5.30160523') // verified RK4 final
    expect(res.body.result).toContain('3.77539063') // verified Heun step 3
    expect(res.body.result).toContain('Error reduction ratio')
    expect(res.body.result).not.toContain('A complete test answer')
  })
  it('an ODE question the solver cannot read carries an unverified-working warning', async () => {
    const res = await ask('Using RK4, solve dy/dt = y - t^2 + 1 with y(0) = 0.5 up to t = 2')
    expect(res.code).toBe(200)
    expect(res.body.result).toMatch(/A complete (test|backup) answer/)
    expect(res.body.result).toContain('Please verify every numerical step')
    expect(res.body.result).toContain('NOT been verified by code')
  })
  it('a follow-up naming only the method reuses the equation from the previous turn', async () => {
    const res = await ask('Please show me the RK4 steps for that same problem again and list every stage value', {
      history: [
        { role: 'user', content: LATEX_ODE },
        { role: 'assistant', content: 'An earlier answer with its own numbers.' },
      ],
    })
    expect(res.code).toBe(200)
    expect(res.body.result).toContain('5.30160523')
    expect(res.body.result).not.toContain('A complete test answer')
  })
  it('a new typed equation is solved itself, never replaced by the previous turn\'s equation (trial 13)', async () => {
    const res = await ask("y''+3y'+2y=5e^{-t}, y(0)=1, y'(0)=0, 0 <= t <= 1, RK4, h=0.1", {
      history: [
        { role: 'user', content: "y'' + 4y = 8cos(2t), y(0)=0, y'(0)=0, 0 <= t <= 1, RK4, h=0.1" },
        { role: 'assistant', content: 'An earlier answer.' },
      ],
    })
    expect(res.code).toBe(200)
    expect(res.body.result).toContain('1.27710002') // new equation's exact y(1)
    expect(res.body.result).not.toContain('1.81859485') // previous equation's exact y(1)
  })
  it('an unparseable NEW equation gets the unverified banner, not the previous turn\'s verified solution', async () => {
    // No interval given, so the parsers decline the new equation. The old
    // history-retry could silently solve the previous problem instead.
    const res = await ask("y''+3y'+2y=5e^{-t}, y(0)=1, y'(0)=0, RK4, h=0.1", {
      history: [
        { role: 'user', content: "y'' + 4y = 8cos(2t), y(0)=0, y'(0)=0, 0 <= t <= 1, RK4, h=0.1" },
        { role: 'assistant', content: 'An earlier answer.' },
      ],
    })
    expect(res.code).toBe(200)
    expect(res.body.result.startsWith('**Please verify every numerical step')).toBe(true)
    expect(res.body.result).not.toContain('1.81859485')
    expect(res.body.result).not.toContain('First iteration in full')
  })
  it('conversation isolation: old then new equation — the new problem completely replaces the old (scenario A)', async () => {
    const OLD_Q = "y''+4y=8cos(2t), y(0)=0, y'(0)=0, 0 <= t <= 1, RK4, h=0.1"
    const NEW_Q = "y''+3y'+2y=5e^{-t}, y(0)=1, y'(0)=0, 0 <= t <= 1, RK4, h=0.1"
    const first = await ask(OLD_Q)
    expect(first.body.result).toContain('1.81859485')
    expect(first.body.result).not.toContain('Problem ID')
    const second = await ask(NEW_Q, {
      history: [
        { role: 'user', content: OLD_Q },
        { role: 'assistant', content: first.body.result },
      ],
    })
    expect(second.body.result).toContain('1.27710002')
    expect(second.body.result).not.toContain('1.81859485')
    expect(second.body.result).not.toContain('Problem ID')
    expect(second.body.result.startsWith('## Given')).toBe(true)
  })
  it('fresh conversation solves the new equation directly; the internal ID is never shown (scenario B)', async () => {
    const NEW_Q = "y''+3y'+2y=5e^{-t}, y(0)=1, y'(0)=0, 0 <= t <= 1, RK4, h=0.1"
    const fresh = await ask(NEW_Q)
    expect(fresh.body.result).toContain('1.27710002')
    expect(fresh.body.result).toContain('0.02095606')
    expect(fresh.body.result).not.toContain('Problem ID')
    // Same extracted problem => same ID, regardless of conversation history.
    const withHistory = await ask(NEW_Q, {
      history: [
        { role: 'user', content: "y''+4y=8cos(2t), y(0)=0, y'(0)=0, 0 <= t <= 1, RK4, h=0.1" },
        { role: 'assistant', content: 'earlier answer' },
      ],
    })
    expect(withHistory.body.result).not.toContain('Problem ID')
    expect(withHistory.body.result).toContain('1.27710002')
  })
  it('two problems in one typed text: the LATEST candidate is solved, never the earlier one', async () => {
    const both = "y''+4y=8cos(2t), y(0)=0, y'(0)=0, 0 <= t <= 1, RK4, h=0.1\ny''+3y'+2y=5e^{-t}, y(0)=1, y'(0)=0, 0 <= t <= 1, RK4, h=0.1"
    const res = await ask(both)
    expect(res.code).toBe(200)
    expect(res.body.result).toContain('1.27710002')
    expect(res.body.result).not.toContain('1.81859485')
  })
  it('method-less new equation (no RK4 named) still solves by the deterministic engine', async () => {
    const res = await ask("y''+3y'+2y=5e^{-t}, y(0)=1, y'(0)=0, 0 <= t <= 1, h=0.1")
    expect(res.code).toBe(200)
    expect(res.body.result).toContain('1.27710002')
    expect(res.body.result.startsWith('**Please verify every numerical step')).toBe(false)
  })
  it('coupled and second-order questions are answered by the deterministic system solver', async () => {
    const coupled = await ask('dy/dt = z, dz/dt = -y, y(0)=1, z(0)=0, 0 <= t <= 2, Euler, Heun, RK4, h=0.25')
    expect(coupled.code).toBe(200)
    expect(coupled.body.result).toContain('-0.41608335') // verified RK4 y(2) ~ cos(2)
    expect(coupled.body.result).not.toContain('A complete test answer')
    const second = await ask("y'' = -y, y(0)=0, y'(0)=1, 0 <= t <= 2, RK4, h=0.25")
    expect(second.code).toBe(200)
    expect(second.body.result).toContain('0.90931168') // verified RK4 y(2) ~ sin(2)
    expect(second.body.result).toContain('## Conversion to a First-Order System')
    expect(second.body.result).not.toContain('A complete test answer')
    // Standard-form second-order equation from the critical bug report:
    // must be solved deterministically, with the resonance exact values.
    const report = await ask("y'' + 4y = 8cos(2t), y(0)=0, y'(0)=0, 0 <= t <= 1, Euler, Heun, RK4, h=0.1")
    expect(report.code).toBe(200)
    expect(report.body.result).toContain('1.81859485')
    expect(report.body.result).toContain('1.81853972')
    expect(report.body.result).not.toContain('2.62770')
    expect(report.body.result).not.toContain('A complete test answer')
  })

  it('an unparseable ODE question is labelled unverified from the first line, never as verified', async () => {
    // Nonlinear in y'' — the deterministic parsers deliberately decline, so
    // the AI answers; the reply must open with the unverified banner BEFORE
    // any AI text that might claim the working was checked.
    const res = await ask("y''^2 + y = t, y(0)=0, y'(0)=0, 0 <= t <= 1, RK4, h=0.1")
    expect(res.code).toBe(200)
    const text = res.body.result
    expect(text.startsWith('**Please verify every numerical step')).toBe(true)
    expect(text).toContain('NOT been verified by code')
    expect(text).toMatch(/A complete (test|backup) answer/) // AI text still present, below the banner
    expect(text.indexOf('NOT been verified')).toBeLessThan(text.search(/A complete (test|backup) answer/))
  })

  it('the prompt forbids verification claims only when the ODE parser declines', async () => {
    // Parseable (LaTeX second-order): solved by code, so no such instruction.
    await ask(String.raw`y''+4y=8\cos(2t), y(0)=0, y'(0)=0, h=0.1, RK4, 0 <= t <= 1`)
    expect(lastBodyJson).not.toContain('UNVERIFIED model arithmetic')
    // Unparseable (nonlinear in y''): the model is told up front never to
    // claim verification, so its text cannot contradict the banner.
    await ask("y''^2 + y = t, y(0)=0, y'(0)=0, 0 <= t <= 1, RK4, h=0.1")
    expect(lastBodyJson).toContain('UNVERIFIED model arithmetic')
    expect(lastBodyJson).toContain('NEVER state or imply that it was verified')
  })
})

describe('routing rules', () => {
  it('greetings and thanks are not academic', () => {
    for (const text of ['Hello', 'how are you', 'thank you so much', 'ok', 'good morning radius']) {
      expect(isAcademic({ text, mode: 'calculative' })).toBe(false)
    }
  })
  it('files and study tools are academic', () => {
    expect(isAcademic({ text: '', hasFiles: true })).toBe(true)
    expect(isAcademic({ text: 'go', tool: 'pastq' })).toBe(true)
  })
  it('maths typed in non-calculative mode is academic', () => {
    expect(isAcademic({ text: '5x + 3 = 18', mode: 'non-calculative' })).toBe(true)
  })
  it('settings can change the models and thinking', () => {
    expect(academicModels({ ACADEMIC_MODELS_ORDER: 'a, b' })).toEqual(['a', 'b'])
    expect(academicModels({ ACADEMIC_MODELS_ORDER: ' , ' })[0]).toBe('gemini-3.8-flash')
    expect(academicThinking({ THINK_HARD: 'low' })).toBe('low')
    expect(takesThinkingLevel('gemini-helium')).toBe(true)
    expect(isHardAcademic({ text: 'What is osmosis?' })).toBe(false)
  })
})

describe('streaming: time allowed to think', () => {
  async function stream(delayFor) {
    _resetBudgetForTests()
    vi.useFakeTimers()
    const original = globalThis.fetch
    const tried = []
    globalThis.fetch = vi.fn((url, opts) => {
      const model = String(url).match(/models\/([^:]+):/)?.[1] || 'backup'
      tried.push(model)
      return new Promise((resolve, reject) => {
        const t = setTimeout(() => resolve(new Response(`data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text: 'A complete test answer. '.repeat(10) }] }, finishReason: 'STOP' }] })}\n\n`)), delayFor(model))
        opts.signal?.addEventListener('abort', () => { clearTimeout(t); reject(Object.assign(new Error('aborted'), { name: 'AbortError' })) })
      })
    })
    const run = ask(TRUSS, { stream: true })
    await vi.advanceTimersByTimeAsync(55000)
    await run
    globalThis.fetch = original
    vi.useRealTimers()
    return tried
  }
  it('waits 9 seconds for the strong model on a hard question', async () => {
    expect(await stream(() => 9000)).toEqual(['gemini-3.8-flash'])
  })
  it('hands over after the primary wait of silence', async () => {
    expect((await stream((m) => (m === 'gemini-3.8-flash' ? 40000 : 2000))).slice(0, 2)).toEqual(['gemini-3.8-flash', 'gemini-helium'])
  })
})

// What happened on 27 December: the strong models answered 503 and the backup never got a fair turn.
describe('when Google is busy', () => {
  async function outage(gemini, groqDelay) {
    _resetBudgetForTests()
    vi.useFakeTimers()
    const original = globalThis.fetch
    const tried = []
    globalThis.fetch = vi.fn((url, opts) => {
      const model = String(url).match(/models\/([^:]+):/)?.[1] || 'backup'
      tried.push(model)
      const sse = (o) => new Response(`data: ${JSON.stringify(o)}\n\n`)
      return new Promise((resolve, reject) => {
        let t
        opts.signal?.addEventListener('abort', () => { clearTimeout(t); reject(Object.assign(new Error('This operation was aborted'), { name: 'AbortError' })) })
        const behaviour = model === 'backup' ? 'ok' : gemini(model)
        if (behaviour === 'silent') return
        if (behaviour === 503) return resolve(new Response('{"error":{"message":"busy"}}', { status: 503 }))
        t = setTimeout(() => resolve(sse({ choices: [{ delta: { content: 'A complete backup answer. '.repeat(10) }, finish_reason: 'stop' }] })), groqDelay)
      })
    })
    let out = ''
    const res = { writableFinished: true, on() {}, setHeader() {}, write(c) { out += c }, end() {}, status() { return this }, json(b) { out += JSON.stringify(b); return this } }
    const started = Date.now()
    let firstWordAt = null
    res.write = (c) => { out += c; if (firstWordAt === null && c.includes('backup answer')) firstWordAt = Date.now() - started }
    const run = handler({ method: 'POST', headers: { authorization: 'Bearer t' }, body: { assignmentText: TRUSS, mode: 'calculative', tool: 'chat', history: [], stream: true } }, res)
    await vi.advanceTimersByTimeAsync(55000)
    await run
    globalThis.fetch = original
    vi.useRealTimers()
    return { tried, out, firstWordAt }
  }
  for (const [name, behaviour] of [['all busy', () => 503], ['all silent', () => 'silent'], ['mixed', (m) => (m === 'gemini-helium' ? 'silent' : 503)]]) {
    it(`still answers from the backup without announcing it (${name})`, async () => {
      const { tried, out, firstWordAt } = await outage(behaviour, 3000)
      // Fair Gemini waits (14s primary + 5s + 5s) come first; the backup must
      // still be reached well inside the deadline when every Gemini is silent.
      expect(firstWordAt).toBeLessThanOrEqual(30000)
      expect(tried).toContain('backup')
      expect(out).toContain('A complete backup answer')
      expect(out).not.toContain('Please verify')
      expect(out).not.toContain('backup model')
    })
  }
})
  it('trial-15 shaped long challenge (with reference values) is solved by the deterministic engine', async () => {
    const text = [
      'Solve the following second-order non-homogeneous ordinary differential equation using the classical fourth-order Runge-Kutta method (RK4).',
      '', 'Given', '', '[', "y''+3y'+2y=5e^{-t}", ']', '',
      'Initial conditions:', '', '[', String.raw`y(0)=1,\qquad y'(0)=0`, ']', '',
      'Integration interval:', '', '[', String.raw`0\leq t\leq1`, ']', '',
      'Step size:', '', '[', 'h=0.1', ']', '',
      'At (t=1), the exact reference values are:', '',
      '[', 'y(1)=1.2771000153', ']', '', '[', "y'(1)=0.0209560576", ']',
    ].join('\n')
    const res = await ask(text)
    expect(res.code).toBe(200)
    expect(res.body.result.startsWith('**Please verify every numerical step')).toBe(false)
    expect(res.body.result).toContain('1.27710002')
    expect(res.body.result).toContain('1.27710575')
    expect(res.body.result).toContain('First iteration in full')
    expect(res.body.result).not.toMatch(/Problem ID/)
    expect(res.body.result.startsWith('## Given')).toBe(true)
  })
describe('trial 16 exact minimal input through the real handler', () => {
  it('bracketed LaTeX form with t\\leq1 is solved deterministically, no unverified banner', async () => {
    const text = String.raw`[

y''+3y'+2y=5e^{-t}

]

[

y(0)=1,\quad y'(0)=0

]

[

0\leq t\leq1,\quad h=0.1

]`
    const res = await ask(text)
    expect(res.code).toBe(200)
    expect(res.body.result.startsWith('**Please verify every numerical step')).toBe(false)
    expect(res.body.result).toContain('1.01283562')
    expect(res.body.result).toContain('0.23642171')
    expect(res.body.result).toContain('1.27710575')
    expect(res.body.result).toContain('First iteration in full')
    expect(res.body.result).not.toContain('Problem ID')
    expect(res.body.result.trimEnd().endsWith("y'(1) = 0.02094290 (Runge–Kutta 4 (RK4), h = 0.1)")).toBe(true)
  })
})
