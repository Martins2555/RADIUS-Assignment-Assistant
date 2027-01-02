import { test } from 'vitest'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { splitStudy, stripFallbackNotes } from '../src/helpers.js'
import { renderDiagram } from '../src/diagrams.js'

const palette = { bg: '#fff', text: '#111', sub: '#555', accent: '#0a0', grid: '#ddd' }

test('stored fallback footer/banner are stripped on display, answer kept', () => {
  const footer = 'Answer text.\n\n_Answered by a backup model while the main one is busy. Please verify the key results before using them._'
  assert.equal(splitStudy(footer).text, 'Answer text.')
  const banner = '**Please verify:** the stronger models were busy, so a backup model answered this. Check the working before you use it.\n\n---\n\nAnswer text.'
  assert.equal(splitStudy(banner).text, 'Answer text.')
  // Ordinary mentions are untouched.
  assert.equal(stripFallbackNotes('A backup model is a spare.'), 'A backup model is a spare.')
})

test('server no longer appends a fallback note but still logs fallback:yes', () => {
  const gen = readFileSync(new URL('../api/generate.js', import.meta.url), 'utf8')
  assert.ok(!gen.includes('Answered by a backup model'))
  assert.ok(!gen.includes('a backup model answered this'))
  assert.ok(gen.includes("trail.push('fallback:yes')"))
})

test('projectile labels show exact computed values (v0=40, 35deg, g=9.81)', () => {
  // True values: H = 26.83 m, R = 153.3 m, T = 4.677 s.
  const { svg } = renderDiagram({ type: 'projectile', v0: 40, angle: 35, g: 9.81 }, palette)
  assert.ok(svg.includes('H = 26.83 m'), svg)
  assert.ok(svg.includes('Range R = 153.3 m'))
  assert.ok(svg.includes('Time of flight T = 4.677 s'))
  assert.ok(!svg.includes('H = 26.8 m'))
})
