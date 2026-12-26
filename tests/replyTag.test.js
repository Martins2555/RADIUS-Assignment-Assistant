import { test } from 'vitest'
import assert from 'node:assert/strict'
import { splitReplyTag, stripReplyTag } from '../src/replyTag.js'
import { splitStudy } from '../src/helpers.js'

test('removes the tag without eating the first word', () => {
  assert.equal(stripReplyTag('[TYPE:ASSIGNMENT] Step 1'), 'Step 1')
  assert.equal(stripReplyTag('[TYPE:ASSIGNTo find R.'), 'To find R.')
  assert.equal(stripReplyTag('[TYPE:ASSIGNMENTThe beam'), 'The beam')
  assert.equal(stripReplyTag('[TYPE:GENERALA beam bends.'), 'A beam bends.')
  assert.equal(stripReplyTag('[TYPE:ASSIGNGMENT Here'), 'Here')
  assert.equal(stripReplyTag('[TYPE:ASSIGN'), '')
  assert.equal(stripReplyTag('No tag here [1].'), 'No tag here [1].')
})

test('still knows what kind of reply it was', () => {
  assert.equal(splitReplyTag('[TYPE:ASSIGNTo find').type, 'assignment')
  assert.equal(splitReplyTag('[TYPE:GENERAL] Hi').type, 'general')
  assert.equal(splitReplyTag('Hi').type, null)
})

test('old saved replies are cleaned when reopened', () => {
  assert.equal(splitStudy('[TYPE:ASSIGNTo find R.').text, 'To find R.')
})
