import { describe, it, expect } from 'vitest'
import fs from 'fs'
import { grade } from '../bench/grade.mjs'

const bank = JSON.parse(fs.readFileSync('bench/questions.json'))

describe('accuracy test bank', () => {
  it('has 100 questions with unique ids and usable answers', () => {
    expect(bank).toHaveLength(100)
    expect(new Set(bank.map((q) => q.id)).size).toBe(100)
    for (const q of bank) for (const v of Object.values(q.answers)) expect(Number.isFinite(v)).toBe(true)
  })
  it('marks right, wrong and missing answers', () => {
    expect(grade('work\nANSWER: a=10.02; b=-3', { a: 10, b: -3 }).pass).toBe(true)
    expect(grade('**ANSWER:** a=10.5', { a: 10 }).pass).toBe(false)
    expect(grade('ANSWER: a=10', { a: 10, b: 1 }).pass).toBe(false)
    expect(grade('the value is 10', { a: 10 }).pass).toBe(false)
  })
})
