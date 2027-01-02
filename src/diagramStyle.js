// Shared visual style for every diagram renderer: theme-aware gradients,
// soft shadows and sphere shading derived from the palette the app passes
// in (text / sub / accent / bg / grid), so diagrams look solid and
// sophisticated in both light and dark themes and in exported images,
// without any renderer hard-coding colours.
//
// Geometry stays exact: shading is only ever a fill/gradient/shadow on
// shapes whose coordinates are computed as before. Charts, maps, graphs
// and SFD/BMD keep flat, readable data encoding (gradients there are
// subtle and never change what a value means); cells, apparatus, prisms,
// molecules and blocks get the fuller solid/3D-ish treatment.

let styleSequence = 0

export function parseHex(colour) {
  const s = String(colour || '').trim()
  const short = /^#([0-9a-f]{3})$/i.exec(s)
  if (short) return short[1].split('').map((ch) => parseInt(ch + ch, 16))
  const long = /^#([0-9a-f]{6})$/i.exec(s)
  if (long) return [0, 2, 4].map((i) => parseInt(long[1].slice(i, i + 2), 16))
  return null
}

const toHex = (rgb) => '#' + rgb.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('')

// Mix two colours: t=0 gives a, t=1 gives b. Non-hex colours pass through.
export function mix(a, b, t) {
  const ca = parseHex(a)
  const cb = parseHex(b)
  if (!ca || !cb) return t < 0.5 ? a : b
  return toHex(ca.map((v, i) => v + (cb[i] - v) * t))
}

// amt > 0 lightens towards white, amt < 0 darkens towards black.
export function shade(colour, amt) {
  return amt >= 0 ? mix(colour, '#ffffff', amt) : mix(colour, '#000000', -amt)
}

export function luminance(colour) {
  const rgb = parseHex(colour)
  if (!rgb) return 1
  const [r, g, b] = rgb.map((v) => {
    const c = v / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

export const isDarkPalette = (p) => luminance(p?.bg) < 0.35

// One call per rendered diagram: returns the <defs> to insert once plus
// url(#...) fills and a soft-shadow filter reference. Ids are unique per
// diagram so several diagrams on one page never clash.
export function diagramStyle(p) {
  const id = `radius-style-${++styleSequence}`
  const dark = isDarkPalette(p)
  const accent = p.accent
  const accentLight = shade(accent, dark ? 0.32 : 0.42)
  const accentDark = shade(accent, dark ? -0.18 : -0.28)
  const neutralLight = mix(p.sub, p.bg, dark ? 0.25 : 0.55)
  const neutralDark = shade(p.sub, dark ? 0.12 : -0.22)
  const glassLight = mix(p.bg, accent, dark ? 0.16 : 0.1)
  const glassDark = mix(p.bg, accent, dark ? 0.42 : 0.3)
  const waterLight = mix(accent, '#38bdf8', 0.45)
  const waterDark = mix(accent, '#0369a1', 0.4)
  const defs = '<defs>'
    + `<linearGradient id="${id}-accent" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${accentLight}"/><stop offset="0.55" stop-color="${accent}"/><stop offset="1" stop-color="${accentDark}"/></linearGradient>`
    + `<linearGradient id="${id}-accent-soft" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${mix(accent, p.bg, dark ? 0.45 : 0.72)}"/><stop offset="1" stop-color="${mix(accent, p.bg, dark ? 0.68 : 0.88)}"/></linearGradient>`
    + `<linearGradient id="${id}-neutral" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${neutralLight}"/><stop offset="1" stop-color="${neutralDark}"/></linearGradient>`
    + `<linearGradient id="${id}-glass" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${glassLight}" stop-opacity="0.92"/><stop offset="0.5" stop-color="${glassDark}" stop-opacity="0.55"/><stop offset="1" stop-color="${glassLight}" stop-opacity="0.85"/></linearGradient>`
    + `<linearGradient id="${id}-water" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${waterLight}" stop-opacity="0.55"/><stop offset="1" stop-color="${waterDark}" stop-opacity="0.75"/></linearGradient>`
    + `<radialGradient id="${id}-sphere" cx="0.35" cy="0.3" r="0.85"><stop offset="0" stop-color="#ffffff" stop-opacity="0.95"/><stop offset="0.35" stop-color="${accentLight}"/><stop offset="0.78" stop-color="${accent}"/><stop offset="1" stop-color="${accentDark}"/></radialGradient>`
    + `<radialGradient id="${id}-sphere-neutral" cx="0.35" cy="0.3" r="0.85"><stop offset="0" stop-color="#ffffff" stop-opacity="0.9"/><stop offset="0.4" stop-color="${neutralLight}"/><stop offset="1" stop-color="${neutralDark}"/></radialGradient>`
    + `<linearGradient id="${id}-ocean" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${mix(p.bg, '#38bdf8', dark ? 0.22 : 0.16)}"/><stop offset="1" stop-color="${mix(p.bg, '#0369a1', dark ? 0.3 : 0.22)}"/></linearGradient>`
    + `<linearGradient id="${id}-land" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${mix(p.sub, p.bg, dark ? 0.35 : 0.78)}"/><stop offset="1" stop-color="${mix(p.sub, p.bg, dark ? 0.55 : 0.9)}"/></linearGradient>`
    + `<filter id="${id}-shadow" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="0" dy="2" stdDeviation="2.2" flood-color="#000000" flood-opacity="${dark ? 0.5 : 0.28}"/></filter>`
    + `<filter id="${id}-shadow-sm" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="0" dy="1.2" stdDeviation="1.2" flood-color="#000000" flood-opacity="${dark ? 0.45 : 0.24}"/></filter>`
    + '</defs>'
  return {
    defs,
    dark,
    accent: `url(#${id}-accent)`,
    accentSoft: `url(#${id}-accent-soft)`,
    neutral: `url(#${id}-neutral)`,
    glass: `url(#${id}-glass)`,
    water: `url(#${id}-water)`,
    sphere: `url(#${id}-sphere)`,
    sphereNeutral: `url(#${id}-sphere-neutral)`,
    ocean: `url(#${id}-ocean)`,
    land: `url(#${id}-land)`,
    shadow: `url(#${id}-shadow)`,
    shadowSm: `url(#${id}-shadow-sm)`,
    // A radial sphere gradient in an arbitrary base colour (atoms etc.).
    sphereFor: (base) => {
      const sid = `${id}-sphere-${Math.abs([...String(base)].reduce((s, ch) => s * 31 + ch.charCodeAt(0), 7)) % 100000}`
      return {
        def: `<defs><radialGradient id="${sid}" cx="0.35" cy="0.3" r="0.85"><stop offset="0" stop-color="#ffffff" stop-opacity="0.95"/><stop offset="0.35" stop-color="${shade(base, 0.38)}"/><stop offset="0.78" stop-color="${base}"/><stop offset="1" stop-color="${shade(base, -0.3)}"/></radialGradient></defs>`,
        fill: `url(#${sid})`,
      }
    },
  }
}
