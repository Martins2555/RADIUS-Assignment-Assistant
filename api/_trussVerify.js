// Independent checks on solved truss forces. No AI call, so no added waiting or quota.
// Section forces are worked out again from the loads and reactions on one part only;
// the joint answers are used just to compare at the end.

const EPS = 1e-7
const at = (spec, j) => spec.points[j].map(Number)
const cross = (a, b) => a[0] * b[1] - a[1] * b[0]
const sub = (a, b) => [a[0] - b[0], a[1] - b[1]]

export function externalForces(spec, solved) {
  return [
    ...solved.reactions.map((r) => ({ joint: r.joint, fx: r.axis ? 0 : r.value, fy: r.axis ? r.value : 0, label: `${r.joint}_${r.axis ? 'y' : 'x'}` })),
    ...spec.loads.map(([j, fx, fy]) => ({ joint: j, fx: Number(fx), fy: Number(fy), label: `P_${j}` })),
  ]
}

// The joints reached from `start` without crossing a cut member.
function partFrom(spec, cut, start) {
  const seen = new Set([start])
  for (let grew = true; grew;) {
    grew = false
    spec.members.forEach(([a, b], i) => {
      if (cut.includes(i) || seen.has(a) === seen.has(b)) return
      seen.add(a); seen.add(b); grew = true
    })
  }
  return seen
}

function solveCut(spec, solved, cut, part) {
  const lines = cut.map((i) => {
    const [a, b] = spec.members[i]
    const [from, to] = part.has(a) ? [a, b] : [b, a]
    const d = sub(at(spec, to), at(spec, from))
    const L = Math.hypot(...d)
    return { i, name: a + b, from, to, p: at(spec, from), u: [d[0] / L, d[1] / L] }
  })
  const external = externalForces(spec, solved).filter((f) => part.has(f.joint) && Math.hypot(f.fx, f.fy) > EPS)
  const unknowns = []
  for (let n = 0; n < 3; n++) {
    const me = lines[n]
    const [q, r] = lines.filter((_, k) => k !== n)
    const den = cross(q.u, r.u)
    let eq
    if (Math.abs(den) > EPS) {
      // Moments about the point where the other two cut members meet.
      const t = cross(sub(r.p, q.p), r.u) / den
      const O = [q.p[0] + t * q.u[0], q.p[1] + t * q.u[1]]
      const joint = Object.keys(spec.points).find((j) => Math.hypot(...sub(at(spec, j), O)) < 1e-6)
      eq = { type: 'moment', O, joint, coef: cross(sub(me.p, O), me.u), terms: external.map((f) => ({ ...f, value: cross(sub(at(spec, f.joint), O), [f.fx, f.fy]) })) }
    } else {
      // The other two are parallel: resolve at right angles to them.
      const normal = [-q.u[1], q.u[0]]
      eq = { type: 'force', normal, coef: me.u[0] * normal[0] + me.u[1] * normal[1], terms: external.map((f) => ({ ...f, value: f.fx * normal[0] + f.fy * normal[1] })) }
    }
    if (Math.abs(eq.coef) < EPS) return null // the three lines meet or are parallel
    const force = -eq.terms.reduce((s, term) => s + term.value, 0) / eq.coef
    const joints = solved.members[me.i].force
    unknowns.push({ ...me, ...eq, force, jointForce: joints, agrees: Math.abs(force - joints) <= 1e-6 * Math.max(1, Math.abs(joints)) })
  }
  return { cut, part, lines, external, unknowns }
}

// Up to two real sections (two or more joints each side), chosen to check the most members.
export function sectionAnalysis(spec, solved, max = 2) {
  const joints = Object.keys(spec.points)
  const n = spec.members.length
  if (n > 40) return []
  const found = []
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) for (let k = j + 1; k < n; k++) {
    const cut = [i, j, k]
    const one = partFrom(spec, cut, joints[0])
    const rest = joints.filter((x) => !one.has(x))
    if (one.size < 2 || rest.length < 2) continue
    if (partFrom(spec, cut, rest[0]).size !== rest.length) continue
    if (!cut.every((c) => one.has(spec.members[c][0]) !== one.has(spec.members[c][1]))) continue
    const load = (set) => externalForces(spec, solved).filter((f) => set.has(f.joint) && Math.hypot(f.fx, f.fy) > EPS).length
    const two = new Set(rest)
    const part = load(two) < load(one) ? two : one // the side with less to add up
    const section = solveCut(spec, solved, cut, part)
    if (section) found.push(section)
  }
  const chosen = []
  const covered = new Set()
  while (chosen.length < max) {
    const gain = (s) => s.cut.filter((c) => !covered.has(c)).length
    const best = found.filter((s) => gain(s) > 0).sort((a, b) => gain(b) - gain(a) || a.external.length - b.external.length)[0]
    if (!best) break
    chosen.push(best)
    best.cut.forEach((c) => covered.add(c))
  }
  return chosen
}

// Sum of everything acting on every joint; all should be zero.
export function jointResiduals(spec, solved) {
  const external = externalForces(spec, solved)
  return Object.keys(spec.points).map((joint) => {
    let fx = 0
    let fy = 0
    external.filter((f) => f.joint === joint).forEach((f) => { fx += f.fx; fy += f.fy })
    spec.members.forEach(([a, b], i) => {
      if (a !== joint && b !== joint) return
      const d = sub(at(spec, a === joint ? b : a), at(spec, joint))
      const L = Math.hypot(...d)
      fx += solved.members[i].force * d[0] / L
      fy += solved.members[i].force * d[1] / L
    })
    return { joint, fx, fy, ok: Math.abs(fx) < 1e-6 && Math.abs(fy) < 1e-6 }
  })
}
