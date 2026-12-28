// Truss guard. The AI only has to read the geometry (it puts it in its "structure"
// drawing). The forces are then solved by code. If the AI's working disagrees, its
// numbers are thrown away and the method of joints is written out from the solver.
// No AI call, so it adds no time and uses no quota.
import { solveTruss } from '../src/diagrams.js'
import { parseLoose } from '../src/jsonLoose.js'
import { drawingBlock } from '../src/drawingExtract.js'
import { sectionAnalysis, jointResiduals } from './_trussVerify.js'

const r2 = (n) => (Math.abs(n) < 0.005 ? '0' : String(Math.round(n * 100) / 100))
const signed = (n) => (Math.abs(n) < 0.005 ? '0' : (n > 0 ? '+' : '') + r2(n))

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

// A joint lying part-way along a member, or two members on top of each other, is not a real truss.
function overlaps(spec) {
  const at = (n) => (spec.points?.[n] || []).map(Number)
  return (spec.members || []).some(([a, b]) => {
    const [p, q] = [at(a), at(b)]
    const d = [q[0] - p[0], q[1] - p[1]]
    const L2 = d[0] * d[0] + d[1] * d[1]
    return L2 > 0 && Object.keys(spec.points).some((n) => {
      if (n === a || n === b) return false
      const v = [at(n)[0] - p[0], at(n)[1] - p[1]]
      const t = (v[0] * d[0] + v[1] * d[1]) / L2
      return t > 0.001 && t < 0.999 && Math.abs(v[0] * d[1] - v[1] * d[0]) / L2 < 0.001
    })
  })
}

// A truss drawing that cannot be right: overlapping members, or no single solution.
function findBrokenTruss(reply) {
  for (const m of String(reply).matchAll(/```diagram[^\n]*\n([\s\S]*?)\n```/g)) {
    try {
      const spec = parseLoose(m[1])
      if (spec?.type !== 'structure' || !(spec.loads || []).length || !(spec.supports || []).length || (spec.members || []).length < 3) continue
      if (overlaps(spec) || !solveTruss(spec)) return { spec, block: m[0] }
    } catch (e) { /* not a drawing we can read */ }
  }
  return null
}

const BROKEN = '**RADIUS could not solve this truss.** The layout the AI drew is not a valid truss (members overlap, or the forces have no single solution), so its figures have been removed rather than shown to you.\n\nYour question does not fix where each joint is. Send the figure, or add the positions and members to your question in this form:\n\n```\nJoints: A(x,y), B(x,y), C(x,y) ...\nMembers: AB, BC, AC ...\n```\n\nYou can also tap Regenerate below the answer for a new attempt.'

const UNCHECKED = '> **Not checked, do not rely on these figures:** the truss drawn below is not one RADIUS can solve (members overlap, or the forces have no single solution). Compare the drawing with your question before using any value.'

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

const escRe = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const closeTo = (got, want) => Math.abs(got - want) <= Math.max(0.06, Math.abs(want) * 0.006)

// Signed values the reply explicitly assigns to one member (e.g. F_DE = -33.54,
// | DE | 33.54 | C |, "force in BC is 22.36 kN tension"). A correct number that
// merely appears somewhere else in the prose does NOT count: that is how a wrong
// working used to pass the old checker.
function memberAssignments(prose, name) {
  const names = [...new Set([name, [...name].reverse().join('')])].map(escRe).join('|')
  const num = '([+-]?\\d[\\d,]*(?:\\.\\d+)?)'
  const pats = [
    new RegExp(`F(?:_\\{?|\\s*)(?:${names})\\}?\\s*=\\s*${num}([^0-9\\n]{0,30})`, 'gi'),
    new RegExp(`\\|\\s*(?:${names})\\s*\\|\\s*${num}\\s*(?:\\|([^|\\n]{0,30}))?`, 'gi'),
    new RegExp(`(?:member\\s+|force\\s+in\\s+|force\\s+for\\s+)?\\b(?:${names})\\b\\s*(?:=|:|is|carries|has(?:\\s+a\\s+force\\s+of)?)\\s*${num}([^0-9\\n]{0,30})`, 'gi'),
    new RegExp(`\\b(?:${names})\\b\\s+${num}\\s*(?:kN|N)?\\s*(tension|compression|T|C)\\b`, 'gi'),
  ]
  const out = []
  for (const re of pats) {
    for (const m of prose.matchAll(re)) {
      let v = Number(m[1].replace(/,/g, ''))
      if (!Number.isFinite(v)) continue
      const tail = m[2] || ''
      const explicitSign = /^[+-]/.test(m[1].trim())
      if (!explicitSign && v > 0 && /compression|\bC\b/.test(tail)) v = -v
      out.push({ value: v, signed: explicitSign || /tension|compression/.test(tail) || /\b[TC]\b/.test(tail) })
    }
  }
  return out
}

function reactionAssignments(prose, joint, axis) {
  const j = escRe(joint)
  const a = axis ? 'y' : 'x'
  const num = '([+-]?\\d[\\d,]*(?:\\.\\d+)?)'
  const pats = [
    new RegExp(`(?:R(?:_\\{?)?)?\\b${j}(?:_\\{?)?${a}\\}?\\s*=\\s*${num}`, 'gi'),
    new RegExp(`\\|\\s*${j}${a}\\s*\\|\\s*${num}`, 'gi'),
    new RegExp(`\\b${j}${a.toUpperCase()}\\b\\s*=?\\s*${num}`, 'g'),
  ]
  const out = []
  for (const re of pats) for (const m of prose.matchAll(re)) {
    const v = Number(m[1].replace(/,/g, ''))
    if (Number.isFinite(v)) out.push({ value: v, signed: true })
  }
  return out
}

function agrees(reply, solved) {
  const prose = String(reply).replace(/```[\s\S]*?```/g, ' ').replace(/[\u2212\u2013]/g, '-')
  const memberOk = solved.members
    .filter((m) => Math.abs(m.force) > 0.005)
    .every((m) => {
      const got = memberAssignments(prose, m.name)
      return got.length > 0 && got.every((g) => (g.signed ? closeTo(g.value, m.force) : closeTo(Math.abs(g.value), Math.abs(m.force))))
    })
  if (!memberOk) return false
  return solved.reactions
    .filter((r) => Math.abs(r.value) > 0.005)
    .every((r) => {
      const got = reactionAssignments(prose, r.joint, r.axis)
      return got.length > 0 && got.every((g) => closeTo(g.value, r.value))
    })
}

function stressData(question, unit) {
  const toN = unit === 'kN' ? 1000 : unit === 'N' ? 1 : 0
  const only = (re) => {
    const found = [...new Set([...String(question).matchAll(re)].map((m) => Number(m[1].replace(/,/g, ''))))]
    return found.length === 1 && found[0] > 0 ? found[0] : null
  }
  const area = only(/(\d[\d,]*(?:\.\d+)?)\s*(?:\\,|\\text\{)?\s*mm\s*(?:\u00B2|\^\{?2\}?|2\b)/gi)
  if (!toN || !area || !/stress/i.test(question)) return null
  const value = '(\\d+(?:\\.\\d+)?)\\s*(?:\\\\,|\\\\text\\{)?\\s*(?:MPa|N\\s*\\/\\s*mm)'
  const named = (word) => only(new RegExp(`${word}(?:(?!tensile|compressive|MPa)[^;\\n]){0,40}?${value}`, 'gi'))
  let tension = named('tensile')
  let compression = named('compressive')
  // One unnamed allowable stress applies to both senses.
  if (!/tensile|compressive/i.test(question) && /allow|permiss|exceed|maximum|limit|safe/i.test(question)) tension = compression = only(new RegExp(value, 'gi'))
  return { area, toN, tension, compression }
}

const kind = (f) => (Math.abs(f) < 0.005 ? 'zero force' : f > 0 ? 'tension' : 'compression')

function table(spec, solved, stress, unit) {
  const head = stress ? `| Member | Force (${unit}) | T / C | Stress (MPa) |\n|---|---|---|---|` : `| Member | Force (${unit}) | T / C |\n|---|---|---|`
  return [head, ...solved.members.map((m) => `| ${m.name} | ${signed(m.force)} | ${Math.abs(m.force) < 0.005 ? '0' : m.force > 0 ? 'T' : 'C'} |${stress ? ` ${r2(Math.abs(m.force) * stress.toN / stress.area)} |` : ''}`)].join('\n')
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

// The cut-off part with everything acting on it: its members, loads, reactions and the cut forces.
function sectionDrawing(spec, section, unit) {
  const { part, lines, external } = section
  const points = Object.fromEntries(Object.entries(spec.points).filter(([n]) => part.has(n)))
  return drawingBlock({
    type: 'structure',
    title: `Section: joints ${[...part].join(', ')}`,
    points,
    extent: Object.values(spec.points),
    members: spec.members.filter(([a, b], i) => part.has(a) && part.has(b) && !section.cut.includes(i)).map(([a, b]) => [a, b]),
    loads: external.map((f) => [f.joint, f.fx, f.fy, `${f.label.startsWith('P_') ? '' : `${f.label.replace('_', '')} = `}${r2(Math.hypot(f.fx, f.fy))} ${unit}`]),
    cuts: lines.map((l) => [l.from, ...spec.points[l.to].map(Number), `F_${l.name}`]),
    unit,
    lengthUnit: spec.lengthUnit,
  })
}

const sumText = (values) => values.filter((v) => Math.abs(v) > 0.005).map((v, k) => `${v < 0 ? '-' : k ? '+' : ''} ${r2(Math.abs(v))}`).join(' ')

function sectionStep(spec, section, unit) {
  const names = section.lines.map((l) => l.name)
  const equations = section.unknowns.map((u) => {
    const where = u.type === 'moment' ? `\\sum M_{${u.joint || `(${r2(u.O[0])},\\,${r2(u.O[1])})`}} = 0` : '\\sum F_{\\perp} = 0'
    const known = sumText(u.terms.map((t) => t.value))
    const coef = `${u.coef < 0 ? '-' : known ? '+' : ''} ${r2(Math.abs(u.coef))}\\,F_{${u.name}}`
    return `$$${where}: \\quad ${known} ${coef} = 0$$\n\n$$F_{${u.name}} = ${signed(u.force)}\\ \\text{${unit}} \\quad (\\text{joints: } ${signed(u.jointForce)})$$`
  })
  const verdict = section.unknowns.every((u) => u.agrees)
    ? `The section gives the same ${names.join(', ')} as the joint method.`
    : '**The section does not agree with the joint method. Do not rely on these forces.**'
  return `Cut ${names.join(', ')} and keep joints ${[...section.part].join(', ')}. Each cut force is drawn as tension. Anticlockwise moments are positive, and only the forces on this part are used.${sectionDrawing(spec, section, unit)}${equations.join('\n\n')}\n\n${verdict}`
}

const zero = (v) => (Math.abs(v) < 0.0005 ? '0.000' : v.toFixed(3))

function residualStep(spec, solved, used, unit) {
  const rows = jointResiduals(spec, solved)
  const table = [`| Joint | Sum Fx (${unit}) | Sum Fy (${unit}) | Role |`, '|---|---|---|---|',
    ...rows.map((r) => `| ${r.joint} | ${zero(r.fx)} | ${zero(r.fy)} | ${used.has(r.joint) ? 'used to solve' : 'independent check'} |`)].join('\n')
  const bad = rows.filter((r) => !r.ok).map((r) => r.joint)
  return `${table}\n\n${bad.length ? `**Joints ${bad.join(', ')} do not balance. Do not rely on these forces.**` : 'Every joint balances.'}`
}

// Tensile and compressive limits are judged separately: one never proves the other.
function stressVerdict(solved, stress) {
  const value = (m) => Math.abs(m.force) * stress.toN / stress.area
  const judge = (sense, limit, word) => {
    const list = solved.members.filter((m) => (sense > 0 ? m.force > 0.005 : m.force < -0.005))
    if (!list.length) return `**${word}:** no member is in ${word.toLowerCase()}.`
    if (!limit) return `**${word}:** safety cannot be judged, because no ${word === 'Tension' ? 'tensile' : 'compressive'} limit is given.`
    const over = list.filter((m) => value(m) > limit).map((m) => m.name)
    return `**${word}:** ${over.length ? `${over.join(', ')} exceed${over.length > 1 ? '' : 's'} the ${limit} MPa limit.` : `all members are within the ${limit} MPa limit.`}`
  }
  const lines = [judge(1, stress.tension, 'Tension'), judge(-1, stress.compression, 'Compression')]
  if (solved.members.some((m) => m.force < -0.005)) lines.push('Buckling of the compression members is not checked (it needs their section shape or second moment of area).')
  return lines.join('\n\n')
}

function highest(solved, stress) {
  const line = (title, list) => {
    if (!list.length) return `**${title}:** none.`
    const top = Math.max(...list.map((m) => Math.abs(m.force)))
    const names = list.filter((m) => Math.abs(Math.abs(m.force) - top) < 1e-6)
    return `**${title}:** ${r2(top * stress.toN / stress.area)} MPa in ${names.map((m) => m.name).join(', ')} (${kind(names[0].force)}).`
  }
  return [line('Highest absolute stress', solved.members), line('Highest tensile stress', solved.members.filter((m) => m.force > 0.005))].join('\n\n')
}

function freeBody(spec, solved, unit) {
  const reactions = solved.reactions.filter((r) => Math.abs(r.value) > 0.005)
    .map((r) => [r.joint, r.axis ? 0 : r.value, r.axis ? r.value : 0, `${r.joint}${r.axis ? 'y' : 'x'} ${r2(Math.abs(r.value))} ${unit}`])
  const { supports, solve, ...rest } = spec
  return drawingBlock({ ...rest, title: 'Free-body diagram', loads: [...spec.loads, ...reactions] })
}

function solution(spec, solved, question) {
  const unit = String(spec.unit || 'kN')
  const stress = stressData(question, unit)
  const points = Object.entries(spec.points).map(([n, p]) => `${n}(${p[0]}, ${p[1]})`).join(', ')
  const supports = spec.supports.map(([n, k]) => `${k === 'pin' ? 'pin' : 'roller'} at ${n}`).join(', ')
  const loads = spec.loads.map(([n, fx, fy]) => `${n}: ${[Number(fx) ? `${r2(Math.abs(fx))} ${unit} ${fx > 0 ? 'right' : 'left'}` : '', Number(fy) ? `${r2(Math.abs(fy))} ${unit} ${fy > 0 ? 'up' : 'down'}` : ''].filter(Boolean).join(', ')}`).join('; ')
  const reactions = solved.reactions.map((r) => `${r.joint}_${r.axis ? 'y' : 'x'} = ${r2(r.value)}\\ \\text{${unit}}`).join(', \\quad ')
  const worked = working(spec, solved)
  const steps = worked.map((s, i) => `## Step ${i + 3}: Joint ${s.j}\n\n${s.text}`)
  let n = steps.length + 3
  const parts = [
    `## Step 1: Truss as read from your question\n\nJoints: ${points}${spec.lengthUnit ? ` ${spec.lengthUnit}` : ''}. Supports: ${supports}. Loads: ${loads}. Check these against your question.${drawingBlock({ ...spec, solve: true })}`,
    `## Step 2: Support reactions (whole truss)\n\n$$\\sum F_x = 0, \\quad \\sum F_y = 0, \\quad \\sum M = 0$$\n\n$$${reactions}$$${freeBody(spec, solved, unit)}`,
    'Every member is first assumed to be in tension, so a negative value means compression.',
    ...steps,
    `## Step ${n++}: Member forces\n\n${table(spec, solved, stress, unit)}`,
  ]
  const sections = sectionAnalysis(spec, solved)
  for (const section of sections) parts.push(`## Step ${n++}: Method of sections check\n\n${sectionStep(spec, section, unit)}`)
  const checked = new Set(sections.flatMap((x) => x.lines.map((l) => l.name)))
  const others = solved.members.filter((m) => !checked.has(m.name)).map((m) => m.name)
  if (others.length) parts.push(sections.length ? `Not cut by these sections: ${others.join(', ')}. The joint balance below checks ${others.length > 1 ? 'them' : 'it'}.` : 'No three-member cut splits this truss usefully, so it is checked by joint balance below.')
  parts.push(`## Step ${n++}: Balance of every joint\n\n${residualStep(spec, solved, new Set(worked.map((w) => w.j)), unit)}`)
  const top = solved.members.reduce((a, b) => (Math.abs(b.force) > Math.abs(a.force) ? b : a))
  if (stress) {
    parts.push(`## Step ${n}: Highest stress and safety\n\n$$\\sigma = \\frac{|F|}{A} = \\frac{${r2(Math.abs(top.force) * stress.toN)}}{${stress.area}}$$\n\n${highest(solved, stress)}\n\n${stressVerdict(solved, stress)}`)
  } else {
    parts.push(`$$\\boxed{F_{max} = ${r2(Math.abs(top.force))}\\ \\text{${unit} in ${top.name} (${kind(top.force)})}}$$`)
  }
  return parts.join('\n\n')
}

// Does the question itself say where the joints are or how they connect?
function layoutGiven(question) {
  const q = String(question)
  if (/\(\s*-?\d+(?:\.\d+)?\s*,\s*-?\d+(?:\.\d+)?\s*\)/.test(q)) return true
  if (new Set(q.match(/\b(?!UK\b)[A-H]{2}\b/g) || []).size >= 3) return true
  return /\u00B0|\bdegrees?\b|equilateral|isosceles|\bpanels?\b|directly (?:above|below|over|under)|midpoint|mid-span|\bfrom (?:joint |point )?[A-H]\b|figure|diagram (?:shows|below|above)/i.test(q.replace(/draw[^.\n]*diagram/gi, ''))
}

const ASSUMED = '> **Assumed layout:** your question does not say where each joint is or which joints are connected, so there is no single correct answer. The layout below is one possible choice, and a different one gives different forces. Send the figure, or the joint positions and member names, to get the answer for your truss.'

// Returns null when there is nothing to check, else { text, fixed }.
export function checkTruss(reply, question, { typed = true } = {}) {
  if (!/\btruss/i.test(`${question}\n${reply}`)) return null
  const broken = /indeterminate/i.test(question) ? null : findBrokenTruss(reply)
  if (broken) {
    if (typed && !loadsMatch(broken.spec, question)) return null
    // Layout invented by the AI: its working is worthless. Otherwise keep it, clearly flagged.
    if (typed && !layoutGiven(question)) return { fixed: true, text: BROKEN }
    return { fixed: false, kept: true, text: `${UNCHECKED}\n\n${reply}` }
  }
  const found = findTruss(reply)
  if (!found) return null
  const { spec, solved, block } = found
  if (!(spec.supports || []).length || (typed && !loadsMatch(spec, question))) return null
  const warn = (text) => (typed && !layoutGiven(question) ? `${ASSUMED}\n\n${text}` : text)
  // If the question itself does not fix the layout, the invented layout is part of
  // the answer: always use the code-written solution, which lists the exact joints,
  // supports and loads it solved, instead of keeping AI prose around a guessed truss.
  // A sections question always gets the code-written working: the AI's cut check is not tested.
  if (warn(reply) === reply && !/method of sections/i.test(question) && agrees(reply, solved)) {
    return { fixed: false, text: reply.replace(block, () => drawingBlock({ ...spec, solve: true }).trim()) }
  }
  // Wrong working is removed completely, never left under the right answer.
  return { fixed: true, text: warn(solution(spec, solved, question)) }
}
