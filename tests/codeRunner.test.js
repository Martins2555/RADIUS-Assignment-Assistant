import { expect, test } from 'vitest'
import { CODE_RUNNER_LIMITS, runJavaScriptSandbox } from '../src/codeRunner.js'

test('safe JavaScript runner captures output without browser, app, or network APIs', async () => {
  const output = await runJavaScriptSandbox('var total = 2 + 3; console.log("sum", total); console.log(typeof document, typeof fetch, typeof process);')
  expect(output).toBe('sum 5\nundefined undefined undefined')
})

test('safe JavaScript runner enforces ES5 syntax and a finite execution budget', async () => {
  await expect(runJavaScriptSandbox('const total = 2;')).rejects.toThrow(/ES5 syntax/i)
  await expect(runJavaScriptSandbox('while (true) {}')).rejects.toThrow(/safety limit/)
  await expect(runJavaScriptSandbox('x'.repeat(CODE_RUNNER_LIMITS.maxSourceChars + 1))).rejects.toThrow(/limited to/)
})
