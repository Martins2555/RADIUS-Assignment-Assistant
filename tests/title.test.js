import { test } from 'vitest'
import assert from 'node:assert/strict'
import { quickTitle, cleanTitle, titleIsTrustworthy } from '../api/title.js'

test('quickTitle handles greetings and thanks locally and ignores real questions', () => {
  assert.equal(quickTitle('hi!'), 'Hello')
  assert.equal(quickTitle('Good morning Radius'), 'Hello')
  assert.equal(quickTitle('Hello there!'), 'Hello')
  assert.equal(quickTitle('thank you so much'), 'Thanks')
  assert.equal(quickTitle('What is osmosis?'), '')
  assert.equal(quickTitle(''), '')
  assert.equal(quickTitle('Hi, can you please help me solve a long physics question about pulleys and inclined planes?'), '')
})

test('cleanTitle removes labels, markdown, quotes and trailing punctuation', () => {
  assert.equal(cleanTitle('Title: "Photosynthesis basics."'), 'Photosynthesis basics')
  assert.equal(cleanTitle('\n\n**newton laws of motion**\nSecond line ignored'), 'Newton laws of motion')
  assert.equal(cleanTitle('ab'), '')
  assert.equal(cleanTitle(''), '')
  assert.equal(cleanTitle(null), '')

  const long = cleanTitle('Understanding photosynthesis processes in tropical plants for beginners of biology')
  assert.ok(long.length <= 44 && long.length >= 3)
  assert.doesNotMatch(long, /\s(?:of|the|and|in)$/i)
})

test('titleIsTrustworthy rejects invented numbers and leaked prompt rules', () => {
  assert.equal(titleIsTrustworthy('Derivative of x^3 sin x', 'Differentiate x^3 sin x for me'), true)
  assert.equal(titleIsTrustworthy('Solve 12 + 5', 'Can you solve 12 + 5 for me?'), true)
  assert.equal(titleIsTrustworthy('Question 4 derivatives', 'Differentiate x^3 sin x'), false)
  assert.equal(titleIsTrustworthy('No greeting, simple title', 'Hi how are you'), false)
  assert.equal(titleIsTrustworthy('Must be 2 to 6 words', 'Explain entropy to me'), false)
  assert.equal(titleIsTrustworthy('', 'Explain entropy to me'), false)
})
