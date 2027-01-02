// Geographic extents used for schematic region maps. Coordinates are lon/lat;
// outlines within the extent are rendered as context, with requested countries highlighted.
export const MAP_REGIONS = [
  { name: 'World', aliases: ['the world', 'world map', 'global'], bounds: [-180, 180, -60, 85] },
  { name: 'Africa', aliases: ['African continent'], bounds: [-25, 52, -36, 38] },
  { name: 'West Africa', aliases: ['Western Africa'], bounds: [-19, 16, 3, 37] },
  { name: 'Europe', aliases: ['European continent'], bounds: [-12, 45, 34, 72] },
  { name: 'Asia', aliases: ['Asian continent'], bounds: [25, 180, -12, 82] },
  { name: 'North America', aliases: ['North American continent'], bounds: [-170, -10, 5, 85] },
  { name: 'South America', aliases: ['South American continent'], bounds: [-82, -32, -57, 13] },
  { name: 'Oceania', aliases: ['Australia and Oceania'], bounds: [110, 180, -50, 0] },
  { name: 'Antarctica', aliases: ['Antarctic continent'], bounds: [-180, 180, -90, -60] },
]

const key = (s) => String(s || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
export function findMapRegion(value) {
  const k = key(value)
  return MAP_REGIONS.find((r) => [r.name, ...r.aliases].some((n) => key(n) === k)) || null
}
export function countryMatches(country, value) {
  const k = key(value)
  return [country?.name, ...(Array.isArray(country?.aliases) ? country.aliases : [])].some((n) => key(n) === k)
}
export { key as mapNameKey }
