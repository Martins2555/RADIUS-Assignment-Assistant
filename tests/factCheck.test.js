import { test } from 'vitest'
import assert from 'node:assert/strict'
import { looksFactual, cleanSearchQuery } from '../api/_factCheck.js'

test('looksFactual flags factual, historical and verification questions', () => {
  assert.equal(looksFactual('Who is the current president of Nigeria?'), true)
  assert.equal(looksFactual('When was the United Nations founded?'), true)
  assert.equal(looksFactual('Tell me about the French Revolution'), true)
  assert.equal(looksFactual('Is it true that Mount Everest is the tallest mountain on Earth?'), true)
  assert.equal(looksFactual('What year did Nigeria gain independence?'), true)
})

test('looksFactual leaves concept explanations, short messages and wording-only tasks alone', () => {
  assert.equal(looksFactual('Explain photosynthesis step by step'), false)
  assert.equal(looksFactual('Who is Bola?'), false) // under 15 characters
  assert.equal(looksFactual(''), false)
  assert.equal(looksFactual('Translate into French: Where was Napoleon in 1812?'), false) // wording-only task
})

test('cleanSearchQuery strips instructions, word limits and filler', () => {
  assert.equal(cleanSearchQuery('Tell me about the Nigerian Civil War in 200 words'), 'the Nigerian Civil War')
  assert.equal(cleanSearchQuery('Please write a short summary about photosynthesis in 50 words'), 'photosynthesis')
  assert.equal(cleanSearchQuery('Explain photosynthesis in 20 to 30 words'), 'photosynthesis')
})

test('cleanSearchQuery falls back to the original when stripping would leave too little', () => {
  assert.equal(cleanSearchQuery('Tell me about C'), 'Tell me about C')
})
