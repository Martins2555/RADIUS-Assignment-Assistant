import { test } from 'vitest'
import assert from 'node:assert/strict'
import { parseChanges, applyChanges } from '../api/memory.js'

test('parseChanges pulls the JSON object out of chatty model output', () => {
  const raw = 'Sure! Here is the JSON:\n```json\n{"add":["Studying 300L", "Prefers concise steps"],"remove":[2]}\n```\nDone.'
  assert.deepEqual(parseChanges(raw), { add: ['Studying 300L', 'Prefers concise steps'], remove: [2] })
})

test('parseChanges drops private long numbers, tidies strings, caps adds and filters bad removes', () => {
  const raw = JSON.stringify({
    add: [
      '  Loves\n   step-by-step   maths ',
      'Call me on 08012345678',
      '',
      42,
      'fourth',
      'fifth',
      'sixth',
      'long one ' + 'x'.repeat(200),
    ],
    remove: ['2', 3, 1.5, 'abc', 0],
  })
  const out = parseChanges(raw)
  assert.equal(out.add.length, 5)
  assert.deepEqual(out.add.slice(0, 4), ['Loves step-by-step maths', 'fourth', 'fifth', 'sixth'])
  assert.equal(out.add[4].length, 150)
  assert.deepEqual(out.remove, [2, 3, 0]) // non-integers dropped; 0 is an integer (applyChanges never matches note 0)
})

test('parseChanges returns empty changes for bad JSON or wrong field types', () => {
  assert.deepEqual(parseChanges('No braces at all'), { add: [], remove: [] })
  assert.deepEqual(parseChanges('{"add":"Likes maths","remove":2}'), { add: [], remove: [] })
  assert.deepEqual(parseChanges(null), { add: [], remove: [] })
})

test('applyChanges removes by 1-based index, dedupes case-insensitively and caps at 30 notes', () => {
  const notes = ['Maths student', 'Likes diagrams', 'Writes essays']
  const copy = [...notes]
  const next = applyChanges(notes, { add: ['likes diagrams', 'New goal'], remove: [3] })
  assert.deepEqual(next, ['Maths student', 'Likes diagrams', 'New goal'])
  assert.deepEqual(notes, copy) // input not mutated

  const many = Array.from({ length: 28 }, (_, i) => `Note ${i + 1}`)
  const capped = applyChanges(many, { add: Array.from({ length: 10 }, (_, i) => `Extra ${i}`), remove: [] })
  assert.equal(capped.length, 30)
  assert.equal(capped[0], 'Note 1') // preserve existing notes and accept only up to the plan cap

  const freeCapped = applyChanges(['one', 'two', 'three', 'four'], { add: ['five', 'six'], remove: [] }, 5)
  assert.deepEqual(freeCapped, ['one', 'two', 'three', 'four', 'five'])
  const legacyLong = Array.from({ length: 8 }, (_, i) => `Legacy ${i + 1}`)
  assert.deepEqual(applyChanges(legacyLong, { add: ['new note'], remove: [] }, 5), legacyLong)
})
