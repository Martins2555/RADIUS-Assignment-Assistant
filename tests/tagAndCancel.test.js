import { describe, it, expect } from 'vitest'
import katex from 'katex'
import { fixMath } from '../src/textFix.js'
import { auditArithmetic } from '../api/_mathGuard.js'

const blocks = (s) => [...fixMath(s).matchAll(/\$\$\n([\s\S]*?)\n\$\$/g)].map((m) => m[1])

describe('tagged equations', () => {
  it.each([
    '$$-30 - 0.8944F_{AC} = 0 \\tag{C_y}$$',
    '$$\nF_{AB} = 0 \\tag{A_x}\\\\\n27.5 = 0 \\tag{A_y}\n$$',
    '$$a = b = c \\tag{1}$$',
    '$$\\begin{aligned} a &= 1 \\end{aligned} \\tag{D_x}$$',
  ])('draws %s', (s) => {
    for (const b of blocks(s)) expect(() => katex.renderToString(b, { displayMode: true, strict: 'ignore' })).not.toThrow()
  })
})

describe('arithmetic check', () => {
  it('accepts rounding when large terms cancel', () => {
    expect(auditArithmetic('$$-60 - 4(82.44) - 4.438(-87.86) = -60 - 329.76 + 389.8 = 0.04$$')).toEqual([])
  })
  it('still catches a real slip', () => {
    expect(auditArithmetic('$$13.75 \\times 6 = 92.5$$').length).toBe(1)
  })
})
