// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { isAcademic, isHardAcademic, academicModels, academicThinking, takesThinkingLevel } from '../api/_academicRoute.js'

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
globalThis.fetch = vi.fn(async (url, opts) => {
  const u = String(url)
  const gem = u.match(/models\/([^:]+):/)
  const body = JSON.parse(opts.body)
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
  beforeEach(() => { replies = {} })
  it('hard maths goes to the strongest model with high thinking', async () => {
    const res = await ask(TRUSS)
    expect(res.code).toBe(200)
    expect(calls[0]).toMatchObject({ model: 'gemini-helium', level: 'high', max: 16384 })
  })
  it('a short study question without numbers is still academic', async () => {
    await ask('What is osmosis?', { mode: 'non-calculative' })
    expect(calls[0]).toMatchObject({ model: 'gemini-helium', level: 'medium' })
  })
  it('simple chat keeps the fast lane', async () => {
    await ask('tell me a joke', { mode: 'non-calculative' })
    expect(calls[0].model).toBe('openai/gpt-oss-120b')
  })
  it('a busy strong model hands over to the next Gemini, not to a small one', async () => {
    replies = { 'gemini-helium': 429 }
    const res = await ask(TRUSS)
    expect(res.code).toBe(200)
    expect(calls.map((c) => c.model).slice(0, 2)).toEqual(['gemini-helium', 'gemini-3.8-flash'])
    await ask(TRUSS)
    expect(calls[0].model).toBe('gemini-helium') // no cooldown carried into the next request
  })
  it('an unavailable model is skipped', async () => {
    replies = { 'gemini-helium': 404, 'gemini-3.8-flash': 404 }
    await ask(TRUSS)
    expect(calls.map((c) => c.model)).toEqual(['gemini-helium', 'gemini-3.8-flash', 'gemini-3.7-flash'])
  })
  it('a model that rejects the thinking level is retried at low', async () => {
    replies = { 'gemini-helium': 400 }
    await ask(TRUSS)
    expect(calls.slice(0, 2)).toMatchObject([{ level: 'high' }, { level: 'low' }])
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
    expect(academicModels({ ACADEMIC_MODELS_ORDER: ' , ' })[0]).toBe('gemini-helium')
    expect(academicThinking(true, { THINK_HARD: 'low' })).toBe('low')
    expect(takesThinkingLevel('gemini-helium')).toBe(true)
    expect(isHardAcademic({ text: 'What is osmosis?' })).toBe(false)
  })
})

describe('streaming: time allowed to think', () => {
  async function stream(delayFor) {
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
  it('waits 20 seconds for the strong model on a hard question', async () => {
    expect(await stream(() => 20000)).toEqual(['gemini-helium'])
  })
  it('hands over when the strong model stays silent too long', async () => {
    expect((await stream((m) => (m === 'gemini-helium' ? 40000 : 2000))).slice(0, 2)).toEqual(['gemini-helium', 'gemini-3.8-flash'])
  })
})
