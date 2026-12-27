// Builds questions.json. Every expected answer is worked out here in code, never typed by hand.
import fs from 'fs'
const g = 9.81
const out = []
function add(topic, rows, make) {
  rows.forEach((r, i) => {
    const [question, answers] = make(...r)
    out.push({ id: `${topic}-${i + 1}`, topic, params: r, question, answers })
  })
}
const PI = Math.PI

add('truss', [[30, 20], [40, 10], [24, 36], [50, 30], [12, 48]], (P, Q) => {
  const s = 4 / Math.hypot(2, 4)
  const Ey = (P * 4 + Q * 6) / 8, Ay = P + Q - Ey
  return [`A pin-jointed truss has joints A(0,0), B(2,4), C(4,0), D(6,4), E(8,0) in metres and members AB, BC, CD, DE, AC, CE, BD. It has a pin at A and a roller at E. A load of ${P} kN acts downward at C and ${Q} kN downward at D. Find the reaction at A (kN) and the force magnitudes in members DE and BC (kN).`,
    { RA: Ay, DE: Ey / s, BC: Ay / s }]
})
add('beam', [[10, 20, 4, 2], [8, 12, 2, 3], [6, 30, 4, 0], [12, 15, 9, 1.5], [5, 25, 1, 4]], (L, P, a, w) => {
  const RB = (P * a + w * L * L / 2) / L
  return [`A simply supported beam AB of span ${L} m carries a point load of ${P} kN at ${a} m from A${w ? ` and a uniform load of ${w} kN/m over the whole span` : ''}. Find the reactions at A and B in kN.`,
    { RA: P + w * L - RB, RB }]
})
add('cantilever', [[3, 10, 2], [2, 15, 4], [4, 8, 1.5], [2.5, 20, 6], [5, 5, 3]], (L, P, w) => [
  `A cantilever of length ${L} m carries a point load of ${P} kN at the free end and a uniform load of ${w} kN/m over its whole length. Find the shear force (kN) and bending moment magnitude (kNm) at the fixed end.`,
  { V: P + w * L, M: P * L + w * L * L / 2 }])
add('axial', [[50, 500, 2, 200], [120, 800, 3, 200], [30, 300, 1.5, 70], [75, 600, 4, 110], [200, 1500, 2.5, 210]], (F, A, L, E) => [
  `A bar of length ${L} m and cross-sectional area ${A} mm^2 carries an axial tensile load of ${F} kN. E = ${E} GPa. Find the stress (MPa) and elongation (mm).`,
  { stress: F * 1000 / A, elongation: F * 1000 * L * 1000 / (A * E * 1000) }])
add('torsion', [[2, 50], [5, 60], [0.8, 30], [12, 80], [3.5, 45]], (T, d) => [
  `A solid circular shaft of diameter ${d} mm transmits a torque of ${T} kNm. Find the maximum shear stress in MPa.`,
  { tau: 16 * T * 1e6 / (PI * d ** 3) }])
add('bending', [[10, 50, 100], [25, 80, 160], [4, 40, 60], [60, 100, 250], [15, 75, 150]], (M, b, h) => [
  `A rectangular beam section ${b} mm wide and ${h} mm deep carries a bending moment of ${M} kNm about the axis parallel to its width. Find the second moment of area (mm^4) and maximum bending stress (MPa).`,
  { I: b * h ** 3 / 12, sigma: M * 1e6 * (h / 2) / (b * h ** 3 / 12) }])
add('buckling', [[40, 2, 200], [60, 3, 200], [25, 1.2, 70], [80, 5, 210], [50, 4, 110]], (d, L, E) => [
  `A solid circular column of diameter ${d} mm and length ${L} m is pinned at both ends. E = ${E} GPa. Find the Euler critical load in kN.`,
  { Pcr: PI ** 2 * E * 1000 * (PI * d ** 4 / 64) / (L * 1000) ** 2 / 1000 }])
add('projectile', [[20, 30], [35, 45], [50, 60], [12, 15], [28, 75]], (u, a) => {
  const r = a * PI / 180
  return [`A projectile is launched from level ground at ${u} m/s at ${a} degrees above the horizontal. Ignore air resistance and take g = 9.81 m/s^2. Find the range and maximum height in metres.`,
    { range: u * u * Math.sin(2 * r) / g, height: (u * Math.sin(r)) ** 2 / (2 * g) }]
})
add('incline', [[10, 30, 0.2], [5, 45, 0.3], [20, 37, 0.15], [8, 60, 0.5], [15, 25, 0.1]], (m, a, mu) => {
  const r = a * PI / 180
  return [`A ${m} kg block slides down a plane inclined at ${a} degrees with coefficient of kinetic friction ${mu}. Take g = 9.81 m/s^2. Find the acceleration (m/s^2) and the friction force (N).`,
    { a: g * (Math.sin(r) - mu * Math.cos(r)), friction: mu * m * g * Math.cos(r) }]
})
add('gas', [[2, 300, 0.05], [5, 350, 0.1], [0.5, 273, 0.0112], [10, 500, 0.25], [3, 400, 0.02]], (n, T, V) => [
  `${n} mol of an ideal gas is held at ${T} K in a volume of ${V} m^3. Take R = 8.314 J/(mol K). Find the pressure in kPa.`,
  { P: n * 8.314 * T / V / 1000 }])
add('carnot', [[600, 300, 1000], [800, 350, 500], [450, 290, 1200], [1200, 400, 750], [500, 280, 900]], (Th, Tc, Q) => [
  `A Carnot engine operates between ${Th} K and ${Tc} K and receives ${Q} kJ of heat. Find the thermal efficiency in percent, the work output (kJ) and the heat rejected (kJ).`,
  { efficiency: (1 - Tc / Th) * 100, W: Q * (1 - Tc / Th), Qc: Q * Tc / Th }])
add('bernoulli', [[100, 50, 2, 300], [80, 40, 1.5, 250], [150, 75, 1, 200], [60, 30, 1.2, 180], [200, 120, 2.5, 400]], (D1, D2, v1, P1) => {
  const v2 = v1 * (D1 / D2) ** 2
  return [`Water (density 1000 kg/m^3) flows steadily through a horizontal pipe that narrows from ${D1} mm to ${D2} mm diameter. Upstream the velocity is ${v1} m/s and the pressure is ${P1} kPa. Neglect losses. Find the downstream velocity (m/s) and pressure (kPa).`,
    { v2, P2: P1 + 1000 * (v1 * v1 - v2 * v2) / 2 / 1000 }]
})
add('reynolds', [[1000, 2, 0.05, 0.001], [850, 1.5, 0.1, 0.01], [1.2, 10, 0.3, 0.000018], [1260, 0.5, 0.04, 1.4], [998, 0.8, 0.025, 0.001]], (rho, v, D, mu) => [
  `A fluid of density ${rho} kg/m^3 and dynamic viscosity ${mu} Pa s flows at ${v} m/s in a pipe of diameter ${D} m. Find the Reynolds number.`,
  { Re: rho * v * D / mu }])
add('circuit', [[12, 2, 6, 3], [24, 4, 12, 4], [9, 1, 10, 15], [36, 5, 20, 30], [48, 8, 24, 8]], (V, R1, R2, R3) => {
  const Rp = R2 * R3 / (R2 + R3), I = V / (R1 + Rp)
  return [`A ${V} V battery supplies a ${R1} ohm resistor in series with a parallel pair of ${R2} ohm and ${R3} ohm resistors. Find the total current (A) and the current in the ${R2} ohm resistor (A).`,
    { I, I2: I * Rp / R2 }]
})
add('integral', [[3, 2, 1, 0, 2], [1, -4, 3, 1, 3], [6, 0, -2, -1, 2], [2, 5, 0, 0, 4], [4, -1, 7, 2, 5]], (a, b, c, lo, hi) => {
  const F = (x) => a * x ** 3 / 3 + b * x * x / 2 + c * x
  return [`Evaluate the definite integral of (${a}x^2 + ${b}x + ${c}) dx from x = ${lo} to x = ${hi}.`.replace(/\+ -/g, "- "), { value: F(hi) - F(lo) }]
})
add('derivative', [[2, 1, 1], [3, 2, 0.5], [2, -1, 2], [4, 0.5, 1.5], [1, 3, 1]], (n, k, x) => [
  `Let f(x) = x^${n} e^(${k}x). Find f'(x) evaluated at x = ${x}.`,
  { value: Math.exp(k * x) * (n * x ** (n - 1) + k * x ** n) }])
add('quadratic', [[1, -5, 6], [2, -7, 3], [1, 2, -15], [3, -10, -8], [4, -4, -3]], (a, b, c) => {
  const d = Math.sqrt(b * b - 4 * a * c)
  return [`Solve ${a}x^2 + (${b})x + (${c}) = 0. Give the smaller and the larger root.`, { small: (-b - d) / (2 * a), large: (-b + d) / (2 * a) }]
})
add('simultaneous', [[2, 1, -1], [3, -2, 4], [-1, 5, 2], [4, 0, -3], [1.5, 2.5, 3]], (x, y, z) => [
  `Solve the system: 2x + y - z = ${2 * x + y - z}; -3x - y + 2z = ${-3 * x - y + 2 * z}; -2x + y + 2z = ${-2 * x + y + 2 * z}.`,
  { x, y, z }])
add('statistics', [[[4, 8, 6, 5, 3, 7]], [[12, 15, 11, 19, 13]], [[2.5, 3.5, 4, 5, 10]], [[45, 50, 55, 60, 65, 70, 90]], [[101, 98, 103, 97, 101, 100, 99, 105]]], (d) => {
  const m = d.reduce((s, v) => s + v, 0) / d.length
  return [`Find the mean and the sample standard deviation of the data: ${d.join(', ')}.`,
    { mean: m, sd: Math.sqrt(d.reduce((s, v) => s + (v - m) ** 2, 0) / (d.length - 1)) }]
})
add('lens', [[10, 30], [15, 45], [20, 50], [12, 18], [8, 40]], (f, u) => {
  const v = 1 / (1 / f - 1 / u)
  return [`An object is ${u} cm from a thin converging lens of focal length ${f} cm. Find the image distance (cm) and the magnitude of the magnification.`, { v, m: v / u }]
})

fs.writeFileSync(new URL('./questions.json', import.meta.url), JSON.stringify(out, null, 1) + '\n')
console.log(out.length, 'questions written')
