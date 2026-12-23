import Interpreter from 'js-interpreter'

const MAX_SOURCE_CHARS = 20_000
const MAX_OUTPUT_CHARS = 8_000
const MAX_STEPS = 50_000
const SLICE_STEPS = 800
const TIME_LIMIT_MS = 2_500

/**
 * Run a limited ES5 JavaScript subset in JS-Interpreter. Student code only gets
 * the interpreter's language built-ins and a captured console; it never runs as
 * native JavaScript and receives no browser, network, storage, or app APIs.
 */
export function runJavaScriptSandbox(source) {
  if (typeof source !== 'string' || source.length > MAX_SOURCE_CHARS) {
    return Promise.reject(new Error(`JavaScript is limited to ${MAX_SOURCE_CHARS.toLocaleString()} characters in the safe runner.`))
  }
  return new Promise((resolve, reject) => {
    const lines = []
    let interpreter
    try {
      interpreter = new Interpreter(source, (instance, globalObject) => {
        const consoleObject = instance.createObjectProto(instance.OBJECT_PROTO)
        const write = (kind) => instance.createNativeFunction((...args) => {
          if (lines.length >= 100) return
          let values
          try { values = args.map((value) => String(instance.pseudoToNative(value))) }
          catch { values = args.map(() => '[value]') }
          lines.push(`${kind ? `${kind}: ` : ''}${values.join(' ')}`)
        })
        for (const method of ['log', 'info', 'warn', 'error']) instance.setProperty(consoleObject, method, write(method === 'log' || method === 'info' ? '' : method))
        instance.setProperty(globalObject, 'console', consoleObject)
      })
    } catch (error) {
      reject(new Error(`This runner accepts JavaScript ES5 syntax only. ${error.message || ''}`.trim()))
      return
    }
    const started = Date.now()
    let steps = 0
    const runSlice = () => {
      try {
        for (let count = 0; count < SLICE_STEPS; count++) {
          if (Date.now() - started >= TIME_LIMIT_MS) throw new Error('Stopped at the 2.5-second time limit.')
          if (steps >= MAX_STEPS) throw new Error('Stopped at the 50,000-step safety limit.')
          if (!interpreter.step()) {
            const output = lines.join('\n').slice(0, MAX_OUTPUT_CHARS)
            resolve(output || '(Finished with no console output.)')
            return
          }
          steps++
        }
        setTimeout(runSlice, 0)
      } catch (error) {
        reject(new Error(error?.message || String(error)))
      }
    }
    runSlice()
  })
}

export const CODE_RUNNER_LIMITS = Object.freeze({ maxSourceChars: MAX_SOURCE_CHARS, maxSteps: MAX_STEPS, timeoutMs: TIME_LIMIT_MS })
