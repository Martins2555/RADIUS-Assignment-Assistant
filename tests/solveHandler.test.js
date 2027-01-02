// @vitest-environment node
import { describe, it, expect, vi } from 'vitest'

const chain = () => new Proxy(function () {}, { get: (_, k) => (k === 'then' ? (ok) => ok({ data: null, error: null }) : () => chain()) })
vi.mock('../api/_supabase.js', () => ({
  createServerClient: () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'u1' } }, error: null }) },
    from: () => chain(), rpc: async () => ({ data: true, error: null }), storage: { from: () => chain() },
  }),
}))
for (const k of ['GEMINI_API_KEY', 'GROQ_API_KEY', 'VITE_SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY']) process.env[k] = 'k'
process.env.SECOND_CHECK = 'on'
process.env.VITE_SUPABASE_URL = 'http://x'
const { default: handler } = await import('../api/generate.js')

const calls = []
let verdict = 'agree'
const gem = (text) => ({ candidates: [{ content: { parts: [{ executableCode: { code: '1+1' } }, { codeExecutionResult: { output: '2' } }, { text }] }, finishReason: 'STOP' }] })
vi.stubGlobal('fetch', vi.fn(async (url, opts) => {
  const body = JSON.parse(opts.body)
  const text = JSON.stringify(body.contents || body.messages || '')
  const kind = text.includes('Compare only the final results') ? 'compare' : text.includes('Solve this question independently') ? 'blind' : text.includes('Two independent solutions') ? 'regen' : 'main'
  const isGemini = String(url).includes('generativelanguage')
  calls.push({ kind, tools: !!body.tools, rules: JSON.stringify(body.system_instruction || '').includes('HOW TO SOLVE'), gemini: isGemini })
  const answer = kind === 'compare' ? `{"verdict":"${verdict}","differences":"DE differs"}` : 'The force in DE is 33.54 kN in compression.'
  if (!isGemini) return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ choices: [{ message: { content: answer } }] }) }
  const json = gem(answer)
  return String(url).includes('streamGenerateContent') ? new Response(`data: ${JSON.stringify(json)}\n\n`) : { ok: true, status: 200, headers: { get: () => null }, json: async () => json }
}))

async function ask(extra = {}) {
  calls.length = 0
  let out = ''
  const res = { writableFinished: true, on() {}, setHeader() {}, write(c) { out += c }, end() {}, status() { return this }, json(b) { out += JSON.stringify(b); return this } }
  await handler({ method: 'POST', headers: { authorization: 'Bearer t' }, body: { assignmentText: 'Truss: span 8 m, loads 30 kN and 20 kN. Find DE.', mode: 'calculative', tool: 'chat', history: [], ...extra } }, res)
  return out
}

describe('solve and check through the real handler', () => {
  for (const stream of [false, true]) {
    it(`runs code, solves twice and keeps the agree verdict internal (stream: ${stream})`, async () => {
      verdict = 'agree'
      const out = await ask({ stream })
      expect(calls.map((c) => c.kind).sort()).toEqual(['blind', 'compare', 'main'])
      // Phase A: blind solve + comparator run off Gemini (independent family).
      expect(calls.find((c) => c.kind === 'blind').gemini).toBe(false)
      expect(calls.find((c) => c.kind === 'compare').gemini).toBe(false)
      expect(calls.find((c) => c.kind === 'main')).toMatchObject({ tools: true, rules: true })
      expect(out).toContain('33.54')
      expect(out).not.toContain('Checked:') // agree verdict is internal metadata, never shown
      expect(out).not.toContain('executableCode')
    })
  }
  it('warns when the two solutions differ', async () => {
    verdict = 'disagree'
    const out = await ask()
    expect(out).toContain('Please verify')
    expect(out).not.toContain('Checked:')
    expect(out).toContain('"result":"**Please verify before using this:**') // warning first in the reply, final answer last
  })
  it('leaves simple chat alone', async () => {
    await ask({ assignmentText: 'tell me a joke', mode: 'non-calculative' })
    expect(calls).toHaveLength(1)
    expect(calls[0]).toMatchObject({ tools: false, rules: false })
  })
})
