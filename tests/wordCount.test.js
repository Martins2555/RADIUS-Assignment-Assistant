import { test } from 'vitest'
import assert from 'node:assert/strict'
import { detectWordRule, countWords, wordsOk, wordRuleLine, fixWordCount } from '../api/_wordCount.js'

test('detectWordRule recognises ranges, caps, minimums, approximations and exact counts', () => {
  assert.deepEqual(detectWordRule('Write between 100 and 150 words'), { min: 100, max: 150, label: 'between 100 and 150 words' })
  assert.deepEqual(detectWordRule('Give me 100-150 words on friction'), { min: 100, max: 150, label: 'between 100 and 150 words' })
  assert.deepEqual(detectWordRule('Answer in 100 to 150 words'), { min: 100, max: 150, label: 'between 100 and 150 words' })
  assert.deepEqual(detectWordRule('No more than 80 words please'), { min: 1, max: 80, label: 'at most 80 words' })
  assert.deepEqual(detectWordRule('At least 120 words on friction'), { min: 120, max: null, label: 'at least 120 words' })
  assert.deepEqual(detectWordRule('About 100 words please'), { min: 92, max: 108, label: 'about 100 words (between 92 and 108)' })
  assert.deepEqual(detectWordRule('Summarise in 50 words'), { min: 50, max: 50, label: 'exactly 50 words' })
  assert.deepEqual(detectWordRule('A 100-word essay on osmosis'), { min: 100, max: 100, label: 'exactly 100 words' })
})

test('detectWordRule ignores non-requests, extreme values and long pasted essays', () => {
  assert.equal(detectWordRule('Explain Newton second law of motion'), null)
  assert.equal(detectWordRule('Write 1 word'), null)
  assert.equal(detectWordRule('Write 9999 words'), null)
  assert.equal(detectWordRule(''), null)
  assert.equal(detectWordRule('word '.repeat(320) + 'in 50 words'), null)
  // When replying to an earlier message, only the new words after the quote bracket are read.
  assert.deepEqual(detectWordRule('[The student is replying to this earlier message of their own: "essay"]\nNow do it in 40 words').min, 40)
})

test('countWords counts visible words like a word processor and skips markup/code/comments', () => {
  const md = '## Title\n\n- First point\n- Second **bold** point [1]\n\n```js\nconst secret = 12345;\n```\n<!-- hidden -->'
  assert.equal(countWords(md), 6)
  assert.equal(countWords('Energy is $E = mc^2$'), 3)
  assert.equal(countWords(''), 0)
  assert.equal(countWords(null), 0)
})

test('wordsOk and wordRuleLine handle single-sided and two-sided rules', () => {
  assert.equal(wordsOk(20, null), true)
  assert.equal(wordsOk(4, { min: 5, max: 10 }), false)
  assert.equal(wordsOk(5, { min: 5, max: 10 }), true)
  assert.equal(wordsOk(10, { min: 5, max: 10 }), true)
  assert.equal(wordsOk(11, { min: 5, max: 10 }), false)
  assert.equal(wordsOk(500, { min: 5, max: null }), true)
  assert.equal(wordRuleLine(null), '')
  assert.ok(wordRuleLine({ min: 50, max: 50, label: 'exactly 50 words' }).includes('exactly 50 words'))
})

test('fixWordCount leaves good-length replies alone and skips code/math replies', async () => {
  let calls = 0
  const ask = async () => { calls += 1; return '' }
  const okRule = { min: 3, max: 5, label: '3 to 5 words' }
  const good = await fixWordCount({ text: 'One two three four', rule: okRule, question: 'q', ask })
  assert.deepEqual(good, { text: 'One two three four', count: 4, ok: true, tries: 0 })

  const mathReply = 'Answer is\n\n$$ x = 1 $$\n\nand here are five more words extra trailing here.'
  const skipped = await fixWordCount({ text: mathReply, rule: { min: 1, max: 2, label: 'at most 2 words' }, question: 'q', ask })
  assert.equal(skipped.skipped, true)
  assert.equal(skipped.tries, 0)
  assert.equal(skipped.text, mathReply)
  assert.equal(calls, 0)
})

test('fixWordCount rewrites off-length prose and keeps hidden comment markers intact', async () => {
  const prompts = []
  const ask = async (prompt) => {
    prompts.push(prompt)
    return '"One two three four five"'
  }
  const rule = { min: 5, max: 5, label: 'exactly 5 words' }
  const res = await fixWordCount({ text: 'Too short\n\n<!--hidden-meta-->', rule, question: 'Write in 5 words', ask })
  assert.equal(res.ok, true)
  assert.equal(res.count, 5)
  assert.equal(res.tries, 1)
  assert.ok(res.text.endsWith('<!--hidden-meta-->'))
  assert.ok(prompts[0].includes('UNDER by 3 words'))
})

test('fixWordCount reports failure cleanly when the rewriter fails or time runs out', async () => {
  const rule = { min: 5, max: 5, label: 'exactly 5 words' }
  const broken = await fixWordCount({ text: 'Too short', rule, question: 'q', ask: async () => { throw new Error('provider down') } })
  assert.equal(broken.ok, false)
  assert.equal(broken.tries, 1)
  assert.equal(broken.text, 'Too short')

  const noTime = await fixWordCount({ text: 'Too short', rule, question: 'q', ask: async () => 'One two three four five', timeLeft: () => 0 })
  assert.equal(noTime.ok, false)
  assert.equal(noTime.tries, 0)
})
