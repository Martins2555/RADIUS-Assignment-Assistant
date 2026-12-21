import { test } from 'vitest'
import assert from 'node:assert/strict'
import { checkGraph, reconcileValues, requiredPlots, placePlots } from '../src/graphCheck.js'

test('checkGraph accepts a drawable curve without problems and does not mutate input', () => {
  const spec = { title: 'Quadratic', curves: [{ expr: 'x^2', label: 'Parabola' }] }
  const snapshot = JSON.parse(JSON.stringify(spec))
  const out = checkGraph(spec, { question: 'Plot y = x^2' })
  assert.deepEqual(out.problems, [])
  assert.equal(typeof out.caption, 'string')
  assert.ok(out.caption.includes('Parabola'))
  assert.notEqual(out.spec, spec)
  assert.deepEqual(spec, snapshot)
})

test('checkGraph reports unrenderable specs instead of throwing', () => {
  assert.deepEqual(checkGraph({}).problems, ['Nothing to plot.'])
  const bad = checkGraph({ curves: [{ expr: 'notafunction(', label: 'Broken' }] })
  assert.ok(bad.problems.length > 0)
  const badPair = checkGraph({ series: [{ name: 'T', points: [['x', 'y'], 'bad'] }] })
  assert.ok(badPair.problems.some((p) => p.includes('T') || p.includes('points')))
})

test('checkGraph flags missing expected items but not ones drawn or labelled', () => {
  const out = checkGraph({
    title: 'Parabola',
    curves: [{ expr: 'x^2', label: 'Parabola' }],
    expect: ['parabola', 'tangent line at peak'],
  })
  assert.ok(out.problems.some((p) => p.includes('tangent line at peak')))
  assert.ok(!out.problems.some((p) => p.startsWith('"parabola"')))
})

test('checkGraph starts axes at zero when asked and data is non-negative', () => {
  const spec = { series: [{ name: 'Sales', points: [[1, 20], [2, 35], [3, 50]] }], xmin: -2, ymin: -5 }
  const out = checkGraph(spec, { question: 'Start both axes at zero' })
  assert.equal(out.spec.xmin, 0)
  assert.equal(out.spec.ymin, 0)
  assert.ok(out.fixes.includes('Started the x-axis at zero.'))
  assert.ok(out.fixes.includes('Started the y-axis at zero.'))
  // Original spec is untouched.
  assert.equal(spec.xmin, -2)
})

test('checkGraph snaps anchored labels onto real data points', () => {
  const out = checkGraph({
    series: [{ name: 'Data', points: [[1, 2], [2, 9], [3, 4]] }],
    points: [{ series: 'Data', at: 'max', label: 'Peak {y}' }],
  })
  assert.deepEqual(out.spec.points, [{ x: 2, y: 9, label: 'Peak {y}' }])
  assert.deepEqual(out.problems, [])
})

test('reconcileValues fixes near-miss text numbers from labelled points, never inside code blocks', () => {
  const spec = {
    xlabel: 'Extension (mm)',
    ylabel: 'Force (kN)',
    series: [{ name: 'Force', points: [[1, 10], [2, 42], [3, 15]] }],
    points: [{ series: 'Force', at: 'max', label: 'Peak load {y} kN' }],
  }
  const text = 'The peak load reached 39.6 kN in the test.\nIn summary, peak load was 30 kN overall.\n```\nPeak load 39.6 kN\n```'
  const out = reconcileValues(text, [spec])
  assert.equal(out.text, 'The peak load reached 42.0 kN in the test.\nIn summary, peak load was 30 kN overall.\n```\nPeak load 39.6 kN\n```')
  assert.deepEqual(out.changes, ['Peak load: 39.6 -> 42.0'])

  // A line that opens by naming the quantity gets the wider "states it" tolerance.
  const statesOut = reconcileValues('Peak load: 30 kN', [spec])
  assert.equal(statesOut.text, 'Peak load: 42 kN')
})

test('reconcileValues derives UTS from stress-strain data and leaves true stress at UTS alone', () => {
  const spec = {
    xlabel: 'Strain',
    ylabel: 'Stress (MPa)',
    series: [{ name: 'Engineering stress', points: [[0, 0], [0.01, 300], [0.1, 420], [0.2, 380]] }],
  }
  const out = reconcileValues('The ultimate tensile strength is 410 MPa. True stress at UTS is 500 MPa.', [spec])
  assert.equal(out.text, 'The ultimate tensile strength is 420 MPa. True stress at UTS is 500 MPa.')
  assert.deepEqual(out.changes, ['UTS: 410 -> 420'])

  // Text with no graph readings comes straight back unchanged.
  assert.deepEqual(reconcileValues('Plain text', [{ curves: [{ expr: 'x' }] }]), { text: 'Plain text', changes: [] })
})

test('requiredPlots and placePlots put one graph block under each Plot heading', () => {
  assert.deepEqual(requiredPlots('Plot A and plot b below'), ['A', 'B'])
  assert.deepEqual(requiredPlots('Plot A only'), [])

  const specs = [{ curves: [{ expr: 'x' }] }, { curves: [{ expr: 'x^2' }] }]
  const text = '## Plot A\nFirst curve.\n\n## Plot B\nSecond curve.'
  const placed = placePlots(text, specs, ['A', 'B'])
  assert.equal((placed.match(/```graph\n/g) || []).length, 2)
  const aIdx = placed.indexOf('Plot A')
  const firstBlock = placed.indexOf('```graph')
  const bIdx = placed.indexOf('Plot B')
  const secondBlock = placed.indexOf('```graph', firstBlock + 1)
  assert.ok(aIdx >= 0 && aIdx < firstBlock && firstBlock < bIdx && bIdx < secondBlock)

  // Existing graph fences are replaced, and specs without a heading are appended at the end.
  const withOld = placePlots('Plot A\n```graph\n{"old":true}\n```\nNo B heading.', [specs[0], { title: 'Extra', curves: [{ expr: 'x+1' }] }], ['A', 'B'])
  assert.ok(!withOld.includes('"old":true'))
  assert.equal((withOld.match(/```graph\n/g) || []).length, 2)
})
