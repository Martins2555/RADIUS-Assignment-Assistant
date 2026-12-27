// Asks the model every question in questions.json and scores the answers.
// It uses the same model order, thinking level and exact-formula helper as the app,
// with a short instruction instead of the app's full one.
//   GEMINI_API_KEY=... node bench/run.mjs
// Optional: BENCH_MODEL (test one model), BENCH_LIMIT (how many), BENCH_DELAY_MS.
import fs from 'fs'
import { academicModels, academicThinking, isHardAcademic } from '../api/_academicRoute.js'
import { verifiedFacts } from '../api/_mathGuard.js'
import { grade } from './grade.mjs'

const key = process.env.GEMINI_API_KEY
if (!key) { console.error('GEMINI_API_KEY is not set.'); process.exit(1) }
const all = JSON.parse(fs.readFileSync(new URL('./questions.json', import.meta.url)))
const limit = Number(process.env.BENCH_LIMIT) || all.length
// A limited run takes questions evenly from every topic.
const questions = [...all].sort((a, b) => a.id.split('-').at(-1) - b.id.split('-').at(-1)).slice(0, limit)
// Like the app: hard questions use the strong model, the rest the fast one.
const modelFor = (q) => process.env.BENCH_MODEL || (isHardAcademic({ text: q.question }) ? academicModels(process.env)[0] : 'gemini-3.5-flash-lite')
const model = process.env.BENCH_MODEL || 'same choice as the app'
const delay = Number(process.env.BENCH_DELAY_MS ?? 6000)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function ask(q) {
  const keys = Object.keys(q.answers).map((k) => `${k}=<number>`).join('; ')
  const hard = isHardAcademic({ text: q.question })
  const body = JSON.stringify({
    system_instruction: { parts: [{ text: `Solve the student's question correctly, showing brief working. Finish with one final line exactly like this, plain numbers only, no units, at least 4 significant figures: ANSWER: ${keys}\n${verifiedFacts(q.question)}` }] },
    contents: [{ role: 'user', parts: [{ text: q.question }] }],
    generationConfig: { maxOutputTokens: 16384, thinkingConfig: { thinkingLevel: hard ? academicThinking(process.env) : 'low' } },
  })
  for (let tries = 0; tries < 4; tries++) {
    try {
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${modelFor(q)}:generateContent?key=${key}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, signal: AbortSignal.timeout(120000) })
      const data = await res.json().catch(() => null)
      if (res.ok) return { text: (data?.candidates?.[0]?.content?.parts || []).filter((p) => p.text && !p.thought).map((p) => p.text).join('') }
      if (res.status !== 429 && res.status < 500) return { error: `${res.status} ${data?.error?.message || ''}`.slice(0, 200) }
      if (tries === 3) return { error: `${res.status} busy or quota used up` }
    } catch (e) {
      if (tries === 3) return { error: e.message }
    }
    await sleep(20000 * (tries + 1))
  }
}

const results = []
for (const q of questions) {
  const started = Date.now()
  const reply = await ask(q)
  const g = reply.error ? { pass: false, why: reply.error } : grade(reply.text, q.answers)
  results.push({ id: q.id, pass: g.pass, answered: !reply.error, why: g.why, seconds: (Date.now() - started) / 1000, reply: g.pass ? undefined : reply.text })
  console.log(`${g.pass ? 'PASS' : reply.error ? 'NO REPLY' : 'WRONG'} ${q.id} ${g.why}`)
  // Three failed calls in a row (wrong key, no quota) is not worth continuing.
  if (results.length >= 3 && results.slice(-3).every((r) => !r.answered)) break
  await sleep(delay)
}

const answered = results.filter((r) => r.answered)
const passed = answered.filter((r) => r.pass).length
const times = answered.map((r) => r.seconds).sort((a, b) => a - b)
const summary = [
  `Model: ${model}`,
  `Correct: ${passed} of ${answered.length} answered (${answered.length ? ((passed / answered.length) * 100).toFixed(1) : 0}%)`,
  `Not answered (errors or quota): ${results.length - answered.length}`,
  `Not tried: ${questions.length - results.length}`,
  `Typical time to full answer: ${times.length ? times[Math.floor(times.length / 2)].toFixed(1) : '-'} s`,
  '',
  ...results.filter((r) => !r.pass).map((r) => `- ${r.id}: ${r.why}`),
].join('\n')
console.log('\n' + summary)
fs.writeFileSync(new URL('./results.json', import.meta.url), JSON.stringify({ model, date: new Date().toISOString(), results }, null, 1))
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary.replace(/\n/g, '  \n') + '\n')
if (!answered.length) process.exit(1)
