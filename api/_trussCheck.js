// Truss guard. The AI only has to read the geometry (it puts it in its "structure"
// drawing). The forces are then solved by code. If the AI's working disagrees, its
// numbers are thrown away and the method of joints is written out from the solver.
// No AI call, so it adds no time and uses no quota.
import { solveTruss } from '../src/diagrams.js'
import { parseLoose } from '../src/jsonLoose.js'
import { drawingBlock } from '../src/drawingExtract.js'

const r2 = (n) => (Math.abs(n) < 0.005 ? '0' : String(Math.round(n * 100) / 100))
const signed = (n) => (Math.abs(n) < 0.005 ? '0' : (n > 0 ? '+' : '') + r2(n))
const OTHER_PARTS = /deflect|displacement|virtual work|buckl|method of sections|diameter|influence line|choose|select a|redesign/i

function findTruss(reply) {
  for (const m of String(reply).matchAll(/```diagram[^\n]*\n([\s\S]*?)\n```/g)) {
    try {
      const spec = parseLoose(m[1])
      if (spec?.type !== 'structure' || !(spec.loads || []).length) continue
      const solved = solveTruss(spec)
      if (solved) return { spec, solved, block: m[0] }
    } catch (e) { /* not a drawing we can read */ }
  }
  return null
}

// Every load in the drawing must be a number the student actually typed. This stops a
// misread drawing from replacing an answer.
function loadsMatch(spec, question) {
  const nums = (String(question).match(/\d+(?:\.\d+)?/g) || []).map(Number)
  const has = (v) => nums.some((n) => Math.abs(n - v) < 0.01 * v + 1e-9)
  return spec.loads.every(([, fx, fy]) => {
    const x = Math.abs(Number(fx)); const y = Math.abs(Number(fy))
    return (!x && !y) || has(Math.hypot(x, y)) || ((!x || has(x)) && (!y || has(y)))
  })
}

function agrees(reply, solved) {
  const prose = String(reply).replace(/```[\s\S]*?```/g, ' ')
  const nums = (prose.match(/\d+(?:\.\d+)?/g) || []).map(Number)
  return [...solved.members.map((m) => m.force), ...solved.reactions.map((r) => r.value)]
    .filter((v) => Math.abs(v) > 0.005)
    .every((v) => nums.some((n) => Math.abs(n - Math.abs(v)) <= Math.abs(v) * 0.005 + 0.006))
}

function stressData(question, unit) {
  const toN = unit === 'kN' ? 1000 : unit === 'N' ? 1 : 0
  const only = (re) => {
    const found = [...new Set([...String(question).matchAll(re)].map((m) => Number(m[1].replace(/,/g, ''))))]
    return found.length === 1 && found[0] > 0 ? found[0] : null
  }
  const area = only(/(\d[\d,]*(?:\.\d+)?)\s*(?:\\,|\\text\{)?\s*mm\s*(?:\u00B2|\^\{?2\}?|2\b)/gi)
  if (!toN || !area || !/stress/i.test(question)) return null
  const limit = /allow|permiss|exceed|maximum|limit|safe/i.test(question) ? only(/(\d+(?:\.\d+)?)\s*(?:\\,|\\text\{)?\s*(?:MPa|N\s*\/\s*mm)/gi) : null
  return { area, limit, toN }
}

const kind = (f) => (Math.abs(f) < 0.005 ? 'zero force' : f > 0 ? 'tension' : 'compression')

function table(spec, solved, stress, unit) {
  const head = stress ? `| Member | Force (${unit}) | Type | Stress (MPa) |\n|---|---|---|---|` : `| Member | Force (${unit}) | Type |\n|---|---|---|`
  return [head, ...solved.members.map((m) => `| ${m.name} | ${signed(m.force)} | ${kind(m.force)} |${stress ? ` ${r2(Math.abs(m.force) * stress.toN / stress.area)} |` : ''}`)].join('\n')
}

// Method of joints, written joint by joint in the order each becomes solvable.
function working(spec, solved) {
  const at = (n) => spec.points[n].map(Number)
  const unknown = new Set(spec.members.map((_, i) => i))
  const joints = new Set(Object.keys(spec.points))
  const out = []
  while (unknown.size && joints.size) {
    const open = (j) => spec.members.map((m, i) => (unknown.has(i) && (m[0] === j || m[1] === j) ? i : -1)).filter((i) => i >= 0)
    const list = [...joints].filter((j) => open(j).length).sort((a, b) => open(a).length - open(b).length)
    if (!list.length) break
    const j = list[0]
    joints.delete(j)
    const eq = [0, 1].map((axis) => {
      const terms = []
      spec.members.forEach(([a, b], i) => {
        if (a !== j && b !== j) return
        const other = a === j ? b : a
        const d = [at(other)[0] - at(j)[0], at(other)[1] - at(j)[1]]
        const c = d[axis] / Math.hypot(d[0], d[1])
        if (Math.abs(c) < 1e-9) return
        terms.push([c, `F_{${a}${b}}`])
      })
      let text = terms.map(([c, name], k) => `${c < 0 ? '-' : k ? '+' : ''}${Math.abs(Math.abs(c) - 1) < 1e-9 ? '' : ` ${Math.abs(c).toFixed(4)}\\,`}${name}`).join(' ')
      const known = solved.reactions.filter((r) => r.joint === j && r.axis === axis).reduce((s, r) => s + r.value, 0)
        + spec.loads.filter((l) => l[0] === j).reduce((s, l) => s + Number(l[axis + 1]), 0)
      if (Math.abs(known) > 1e-9) text += ` ${known < 0 ? '-' : text ? '+' : ''} ${r2(Math.abs(known))}`
      return text.trim()
    })
    const found = open(j)
    found.forEach((i) => unknown.delete(i))
    const lines = eq.map((e, axis) => (e ? `$$\\sum F_${axis ? 'y' : 'x'}: \\quad ${e} = 0$$` : '')).filter(Boolean)
    const results = found.map((i) => `F_{${spec.members[i].join('')}} = ${signed(solved.members[i].force)}`).join(', \\quad ')
    out.push({ j, text: `${lines.join('\n\n')}\n\n$$${results}$$${found.length > 2 ? '\n\n_These are solved together with the neighbouring joint equations._' : ''}` })
  }
  return out
}

function solution(spec, solved, question) {
  const unit = String(spec.unit || 'kN')
  const stress = stressData(question, unit)
  const points = Object.entries(spec.points).map(([n, p]) => `${n}(${p[0]}, ${p[1]})`).join(', ')
  const supports = spec.supports.map(([n, k]) => `${k === 'pin' ? 'pin' : 'roller'} at ${n}`).join(', ')
  const loads = spec.loads.map(([n, fx, fy]) => `${n}: ${[Number(fx) ? `${r2(Math.abs(fx))} ${unit} ${fx > 0 ? 'right' : 'left'}` : '', Number(fy) ? `${r2(Math.abs(fy))} ${unit} ${fy > 0 ? 'up' : 'down'}` : ''].filter(Boolean).join(', ')}`).join('; ')
  const reactions = solved.reactions.map((r) => `${r.joint}_${r.axis ? 'y' : 'x'} = ${r2(r.value)}\\ \\text{${unit}}`).join(', \\quad ')
  const steps = working(spec, solved).map((s, i) => `## Step ${i + 3}: Joint ${s.j}\n\n${s.text}`)
  let n = steps.length + 3
  const parts = [
    `## Step 1: Truss as read from your question\n\nJoints: ${points}${spec.lengthUnit ? ` ${spec.lengthUnit}` : ''}. Supports: ${supports}. Loads: ${loads}. Check these against your question.${drawingBlock({ ...spec, solve: true })}`,
    `## Step 2: Support reactions (whole truss)\n\n$$\\sum F_x = 0, \\quad \\sum F_y = 0, \\quad \\sum M = 0$$\n\n$$${reactions}$$`,
    'Every member is first assumed to be in tension, so a negative value means compression.',
    ...steps,
    `## Step ${n++}: Member forces\n\n${table(spec, solved, stress, unit)}`,
  ]
  const top = solved.members.reduce((a, b) => (Math.abs(b.force) > Math.abs(a.force) ? b : a))
  if (stress) {
    const s = Math.abs(top.force) * stress.toN / stress.area
    const over = stress.limit ? solved.members.filter((m) => Math.abs(m.force) * stress.toN / stress.area > stress.limit).map((m) => m.name) : null
    const verdict = over ? (over.length ? ` Members over ${stress.limit} MPa: ${over.join(', ')}.` : ` No member exceeds ${stress.limit} MPa.`) : ''
    parts.push(`## Step ${n}: Highest stress\n\n$$\\sigma = \\frac{|F|}{A} = \\frac{${r2(Math.abs(top.force) * stress.toN)}}{${stress.area}}$$\n\n$$\\boxed{\\sigma_{max} = ${r2(s)}\\ \\text{MPa in ${top.name} (${kind(top.force)})}}$$\n\n${verdict}`)
  } else {
    parts.push(`$$\\boxed{F_{max} = ${r2(Math.abs(top.force))}\\ \\text{${unit} in ${top.name} (${kind(top.force)})}}$$`)
  }
  return parts.join('\n\n')
}

// Returns null when there is nothing to check, else { text, fixed }.
export function checkTruss(reply, question, { typed = true } = {}) {
  if (!/\btruss/i.test(`${question}\n${reply}`)) return null
  const found = findTruss(reply)
  if (!found) return null
  const { spec, solved, block } = found
  if (!(spec.supports || []).length || (typed && !loadsMatch(spec, question))) return null
  if (agrees(reply, solved)) {
    return { fixed: false, text: reply.replace(block, () => drawingBlock({ ...spec, solve: true }).trim()) }
  }
  if (OTHER_PARTS.test(question)) {
    const unit = String(spec.unit || 'kN')
    const warning = `> **Calculator check:** some figures in the working below are wrong. Use these exact values:\n\n${table(spec, solved, stressData(question, unit), unit)}`
    return { fixed: true, text: `${warning}\n\n${reply.replace(block, () => drawingBlock({ ...spec, solve: true }).trim())}` }
  }
  return { fixed: true, text: solution(spec, solved, question) }
}
