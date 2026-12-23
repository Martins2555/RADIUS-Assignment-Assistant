import { createRequire } from 'node:module'
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { feature } from 'topojson-client'
import { allRegionCountries } from 'react-svg-worldmap-regions'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const sourceDir = join(root, 'node_modules/react-svg-worldmap-regions/dist/regions')
const outputDir = join(root, 'public/admin1')
const require = createRequire(import.meta.url)
await mkdir(outputDir, { recursive: true })
const files = (await readdir(sourceDir)).filter((file) => /^[A-Z]{2}\.cjs$/.test(file))
const countries = {}
for (const file of files) {
  const code = file.slice(0, 2)
  const { topology } = require(join(sourceDir, file))
  const collection = feature(topology, topology.objects.regions)
  if (!collection.features?.length) continue
  countries[code] = { name: allRegionCountries[code]?.name || code, count: collection.features.length }
  await writeFile(join(outputDir, `${code}.json`), JSON.stringify(collection))
}
await writeFile(join(outputDir, 'index.json'), JSON.stringify(countries))
console.log(`Prepared Natural Earth admin-1 data for ${Object.keys(countries).length} countries.`)
