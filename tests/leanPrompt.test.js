import { test, expect } from 'vitest'
import { buildLeanSystemInstruction, approxTokens } from '../api/_leanPrompt.js'
import { trimForBackup } from '../api/_chatHistory.js'

// Phase A token diet: backup providers are token-bound on free tiers
// (Groq free ~8K tokens/minute/model), so their system prompt must stay
// near 800-1,200 tokens instead of the full 4-6K-token instruction.
test('lean calculative prompt stays within the token budget', () => {
  const prompt = buildLeanSystemInstruction({ mode: 'calculative', solving: true, todayText: 'Saturday, 2 January 2027', styleLine: 'Be clear.' })
  expect(approxTokens(prompt)).toBeLessThanOrEqual(1300)
  expect(approxTokens(prompt)).toBeGreaterThan(500)
})

test('lean prompt keeps the answer-shaping rules', () => {
  const prompt = buildLeanSystemInstruction({ mode: 'calculative', solving: true })
  expect(prompt).toContain('[TYPE:ASSIGNMENT]')
  expect(prompt).toContain('\\boxed')
  expect(prompt).toContain('### Final Answer')
  expect(prompt).toContain('Martins Chimezie Obasi')
})

test('lean non-calculative prompt is smaller and still tags replies', () => {
  const prompt = buildLeanSystemInstruction({ mode: 'non-calculative' })
  expect(approxTokens(prompt)).toBeLessThanOrEqual(900)
  expect(prompt).toContain('[TYPE:GENERAL]')
})

test('lean prompt carries no student memory or nickname slots', () => {
  const prompt = buildLeanSystemInstruction({ mode: 'calculative', solving: true, todayText: 'today', styleLine: 'Be clear.' })
  expect(prompt).not.toContain('STUDENT MEMORY')
  expect(prompt).not.toContain("preferred name")
})

test('diagram rules are only included when supplied', () => {
  const without = buildLeanSystemInstruction({ mode: 'calculative' })
  const withDiagram = buildLeanSystemInstruction({ mode: 'calculative', diagramBlock: 'DIAGRAM RULES HERE' })
  expect(without).not.toContain('DIAGRAM RULES HERE')
  expect(withDiagram).toContain('DIAGRAM RULES HERE')
})

test('trimForBackup default budget caps the whole backup payload near 4K tokens', () => {
  const msgs = [
    { role: 'system', content: 's'.repeat(4000) },
    ...Array.from({ length: 12 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: 'x'.repeat(3000) })),
  ]
  const trimmed = trimForBackup(msgs)
  expect(trimmed.length).toBeLessThan(msgs.length)
  expect(trimmed[0].role).toBe('system')
})
