// Reads the "ANSWER: name=number; ..." line and compares it with the expected values (1% allowed).
export function grade(reply, answers) {
  const lines = String(reply || '').replace(/[*`$]/g, '').split('\n').filter((l) => /^\s*ANSWER\s*:/i.test(l))
  if (!lines.length) return { pass: false, why: 'no ANSWER line' }
  const got = {}
  for (const part of lines.at(-1).replace(/^\s*ANSWER\s*:/i, '').split(';')) {
    const m = part.match(/^\s*([A-Za-z0-9_]+)\s*=\s*(-?\d+(?:\.\d+)?(?:e[-+]?\d+)?)\s*$/i)
    if (m) got[m[1]] = Number(m[2])
  }
  for (const [name, want] of Object.entries(answers)) {
    if (!(name in got)) return { pass: false, why: `${name} missing` }
    if (Math.abs(got[name] - want) > Math.max(0.005, Math.abs(want) * 0.01)) return { pass: false, why: `${name}: got ${got[name]}, expected ${+want.toPrecision(6)}` }
  }
  return { pass: true, why: '' }
}
