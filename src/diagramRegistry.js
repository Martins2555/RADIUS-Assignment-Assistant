// Diagram registry: the single source of truth for every drawing type.
//
// One entry per type carries everything the rest of the app needs to know:
//   id       canonical "type" value in the model's JSON spec
//   recipe   number of its recipe in the DIAGRAM_RULES catalogue
//            (api/generate.js), or null for the graph block / free SVG
//   aliases  other type names the model uses, mapped to the canonical id;
//            an alias may also pin a "kind" (e.g. longitudinal_wave)
//   trigger  question wording that should pull this recipe into the prompt
//   priority recipe-selection order: specific topics before generic ones, so
//            the cap in selectDiagramRecipes keeps the most relevant recipes
//   infer    recognises a spec with no "type" key from its shape
//   schema   one-line summary of the spec shape (docs/tests; the full recipe
//            text the model sees lives in api/generate.js)
//   fallback true when code can work the drawing out exactly from the
//            question/answer words (see autoDraw in drawingExtract.js)
//   render   name of the renderer in src/diagrams.js (or 'graph'/'svg')
//
// Adding a type = one entry here + a renderer + a numbered recipe. Recipe
// slicing (diagramRulesFor), type inference (inferType), alias normalisation
// (normalizeSpec) and the fallback order (autoDraw) all derive from this list,
// so they can no longer drift apart (the old hand-written regex chain sent
// the network recipe for beams/trusses and never sent the SFD/BMD recipe).

const has = (o, ...keys) => keys.some((k) => o[k] !== undefined)

export const DIAGRAM_REGISTRY = [
  {
    id: 'sfd', recipe: 13, priority: 10, render: 'sfd',
    aliases: ['bmd', 'sfd_bmd', 'sfd_and_bmd', 'shear_moment', 'shear_and_moment', 'shear_force', 'shear_force_diagram', 'bending_moment', 'bending_moment_diagram', 'shear_force_and_bending_moment'],
    trigger: /\b(shear\s*force|bending\s*moment|sfd|bmd)\b/i,
    schema: '{length, unit, forceUnit, supports:[{kind,at,label}], loads:[{kind,at|from,to,value,dir}]}',
  },
  {
    id: 'structure', recipe: 20, priority: 20, render: 'structure',
    aliases: ['truss', 'truss_diagram', 'frame', 'structure_diagram'],
    trigger: /\b(truss|frame|linkage)\b/i,
    infer: (o) => !!(o.points && o.members),
    schema: '{title, points:{A:[x,y]}, members:[[A,B]], supports:[[A,kind]], loads:[[joint,fx,fy,label]], solve}',
  },
  {
    id: 'beam', recipe: 3, priority: 30, render: 'beam',
    aliases: ['beam_diagram', 'loaded_beam', 'simply_supported_beam', 'cantilever', 'cantilever_beam'],
    trigger: /\b(beam|cantilever|support\s*reactions?|udl)\b/i,
    infer: (o) => has(o, 'supports', 'loads'),
    schema: '{length, unit, supports:[{kind,at,label}], loads:[{kind,at|from,to,label,dir}]}',
  },
  {
    id: 'miller_plane', recipe: 1, priority: 40, render: 'miller', fallback: true,
    aliases: ['miller', 'miller_planes', 'miller_indices', 'crystal_plane', 'crystal', 'unit_cell', 'plane', 'lattice_plane'],
    trigger: /\b(miller|crystal|lattice|unit\s*cell)\b/i,
    infer: (o) => has(o, 'h') && has(o, 'k') && has(o, 'l'),
    schema: '{h, k, l} Miller indices, whole numbers -6..6',
  },
  {
    id: 'fbd', recipe: 2, priority: 50, render: 'fbd', alsoRecipes: [21],
    aliases: ['free_body', 'free_body_diagram', 'force_diagram', 'forces'],
    trigger: /\b(free[\s-]?body|fbd|force\s*diagram|forces?\s+on)\b/i,
    infer: (o) => Array.isArray(o.forces),
    schema: '{object, incline, forces:[{label, angle, mag}]}',
  },
  {
    id: 'incline', recipe: 21, priority: 55, render: 'incline', fallback: true, alsoRecipes: [2],
    aliases: ['inclined_plane'],
    trigger: /\b(inclined?\s*plane|incline|slope|ramp|friction|sliding|slides?\s+down)\b/i,
    infer: (o) => 'mu' in o && has(o, 'angle', 'theta', 'incline') && !('m1' in o),
    schema: '{angle, mass, mu} — only numbers the student gave',
  },
  {
    id: 'circuit', recipe: 4, priority: 60, render: 'circuit',
    aliases: ['circuit_diagram', 'electric_circuit'],
    trigger: /\b(circuit|resistors?|capacitors?|inductors?|voltage|current|ohm|battery)\b/i,
    infer: (o) => has(o, 'parts', 'components', 'source'),
    schema: '{layout, source:{kind,label}, parts:[{kind,label}|{parallel:[...]}]}',
  },
  {
    id: 'lens', recipe: 5, priority: 70, render: 'lens',
    aliases: ['lens_diagram', 'ray_diagram', 'thin_lens', 'convex_lens', 'concave_lens'],
    trigger: /\b(lens|optics|focal|ray\s*diagram)\b/i,
    infer: (o) => 'f' in o && 'u' in o,
    schema: '{f, u, unit, h?}',
  },
  {
    id: 'mirror', recipe: 8, priority: 75, render: 'mirror',
    aliases: [{ name: 'concave_mirror', kind: 'concave' }, { name: 'convex_mirror', kind: 'convex' }, 'spherical_mirror', 'mirror_diagram', 'mirror_ray_diagram'],
    trigger: /\b(mirror|ray\s*diagram)\b/i,
    schema: '{kind: concave|convex, f, u, h, unit}',
  },
  {
    id: 'wave', recipe: 6, priority: 80, render: 'wave',
    aliases: ['waves', 'wave_diagram', { name: 'transverse_wave', kind: 'transverse' }, { name: 'longitudinal_wave', kind: 'longitudinal' }, { name: 'standing_wave', kind: 'standing' }, 'sine_wave', 'parts_of_a_wave', 'wave_parts'],
    trigger: /\b(waves?|wavelength|amplitude|crest|trough|standing\s*wave)\b/i,
    infer: (o) => has(o, 'wavelength', 'amplitude', 'loops') || (o.cycles !== undefined && o.kind !== undefined),
    schema: '{kind: transverse|longitudinal|standing, amplitude, wavelength, unit, cycles, loops, show, title}',
  },
  {
    id: 'projectile', recipe: 7, priority: 90, render: 'projectile',
    aliases: ['projectile_motion', 'trajectory', 'projectile_path'],
    trigger: /\b(projectile|trajectory|launch\s*angle)\b/i,
    infer: (o) => 'v0' in o && 'angle' in o,
    schema: '{v0, angle, h0, g, unit}',
  },
  {
    id: 'stress_strain', recipe: 14, priority: 100, render: 'stressStrain',
    aliases: ['stressstrain', 'stress_strain_curve'],
    trigger: /\b(stress[\s-]?strain|yield\s*point|ultimate\s*tensile|elastic\s*limit)\b/i,
    schema: '{kind: ductile|brittle|proof, title, unit, proportional, elastic, upper_yield, lower_yield, uts, fracture, proof}',
  },
  {
    id: 'mohr', recipe: 15, priority: 110, render: 'mohr',
    aliases: ['mohr_circle', 'mohrs_circle'],
    trigger: /\b(mohr|principal\s*stress|maximum\s*shear)\b/i,
    schema: '{sx, sy, txy, unit}',
  },
  {
    id: 'pv', recipe: 16, priority: 120, render: 'pvCycle',
    aliases: ['pv_cycle', 'pv_diagram', 'engine_cycle', 'thermodynamic_cycle'],
    trigger: /\b(otto|diesel|carnot|brayton|p[\s-]?v\s*(cycle|diagram))\b/i,
    schema: '{cycle: otto|diesel|brayton|carnot, r, rc, gamma, th, tl}',
  },
  {
    id: 'sn', recipe: 17, priority: 130, render: 'snCurve',
    aliases: ['s_n', 'fatigue', 'sn_curve', 's_n_curve'],
    trigger: /\b(fatigue|s[\s-]?n\s*curve|endurance\s*limit)\b/i,
    schema: '{material: steel|aluminium, su, se, sf, unit}',
  },
  {
    id: 'pulley', recipe: 18, priority: 140, render: 'pulley',
    aliases: ['pulleys', 'pulley_system', 'pulley_diagram', { name: 'atwood', kind: 'atwood' }, { name: 'atwood_machine', kind: 'atwood' }, { name: 'block_and_tackle', kind: 'tackle' }, { name: 'tackle', kind: 'tackle' }, 'pulley_and_mass', 'pulley_incline', 'pulley_table'],
    trigger: /\b(pulley|atwood|block\s*and\s*tackle|tension\s*system)\b/i,
    infer: (o) => 'm1' in o && 'm2' in o,
    schema: '{kind: atwood|table|incline|tackle, m1, m2, angle, mu, n, load, effort, efficiency, g}',
  },
  {
    id: 'flow', recipe: 10, priority: 150, render: 'flow',
    aliases: ['flowchart', 'flow_chart', 'process_flow', 'algorithm', 'flow_diagram'],
    trigger: /\b(flow\s*chart|algorithm\s*diagram)\b/i,
    infer: (o) => Array.isArray(o.nodes),
    schema: '{title, nodes:[{text,kind}], edges:[{from,to,label}]} (1-based)',
  },
  {
    id: 'country_map', recipe: 12, priority: 160, render: 'countryMap', fallback: true, forcePreset: true,
    aliases: ['map', 'choropleth', 'choropleth_map', 'state_map', 'nigeria_map', 'world_map'],
    // Verb forms count (highlighting/shading/locating/labelling/mapping),
    // but only with a map/state/country context so "highlight the key
    // points" never pulls the map recipe or withholds sketch.
    trigger: /\b(choropleth\w*|country\s*map|world\s*map|outline\s*map|map\s+of|map\s+showing|states?\s+of\s+nigeria|nigerian\s+states?)\b|\b(highlight\w*|shade\w*|shading|locate\w*|locating|label\w*|mark\w*|mapping)\b[^.?!]{0,60}\b(on\s+(a\s+|the\s+)?map|map\s+of|\w+\s+states?|states?\s+of\s+nigeria|nigeria)\b|\bmap\s+(out\s+)?(nigeria|africa|europe|asia|the\s+world)\b|\b(historical\s+map|trade\s+routes?|migration\s+routes?|slave\s+trade\s+routes?)\b[^.?!]{0,60}\b(map|route|africa|europe|asia|nigeria|world)\b|\b(map|showing|tracing|drawing)\b[^.?!]{0,50}\b(trade|migration|invasion|empire|kingdom)\b[^.?!]{0,30}\b(routes?|map|extent|territory)\b/i,
    schema: '{country, title, locations:[{name,lon,lat}|{name,state}], highlight:[country], states, highlightStates:[state], labels, values:{region:value}, unit, valueLabel, overlay:{routes:[{label,points:[[lon,lat]]}], regions:[{label,polygon:[[lon,lat]]}], arrows:[{label,from:[lon,lat],to:[lon,lat]}]}}',
  },
  {
    id: 'network', recipe: 11, priority: 170, render: 'networkDiagram',
    aliases: ['concept_map', 'block_diagram', 'mind_map', 'network_diagram'],
    trigger: /\b(computer\s*architecture|computer\s*network|network\s*topology|cpu|microprocessor|microcontroller|concept\s*map|mind\s*map|entity\s*relationship|database\s*schema)\b/i,
    schema: '{title, nodes:[{id,label,kind,x,y}], edges:[{from,to,label}]}',
  },
  {
    id: 'punnett', recipe: 27, priority: 180, render: 'punnett', fallback: true,
    aliases: ['punnett_square', 'genetic_cross', 'monohybrid_cross', 'dihybrid_cross'],
    trigger: /\b(punnett|genetic\s*cross|monohybrid|dihybrid|inheritance\s*cross)\b/i,
    infer: (o) => has(o, 'parents', 'parent1', 'parent2'),
    schema: '{title, parents:["Aa","aa"], trait} — genotypes and ratios worked out in code',
  },
  {
    id: 'venn', recipe: 26, priority: 190, render: 'venn',
    aliases: ['venn_diagram'],
    trigger: /\b(venn|set\s*diagram|universal\s*set)\b|\bhow many\b[^.?!]{0,60}\bneither\b/i,
    infer: (o) => Array.isArray(o.sets),
    schema: '{title, caption, total, neither, sets:[{label, only:[...]}], overlap:[...], pairwise:{ab,ac,bc}, center:[...]} (2-3 sets, universal-set rectangle drawn in code)',
  },
  {
    id: 'timeline', recipe: 22, priority: 200, render: 'timeline', fallback: true,
    aliases: ['time_line', 'chronology'],
    trigger: /\b(timeline|chronolog\w*)\b/i,
    infer: (o) => Array.isArray(o.events),
    schema: '{title, events:[{date, label}]} (2-10 events, labels only)',
  },
  {
    id: 'cycle', recipe: 23, priority: 210, render: 'cycleDiagram',
    aliases: ['cycle_diagram', 'process_cycle', 'life_cycle', 'water_cycle'],
    trigger: /\b(water|rock|life|carbon|nitrogen|cell|krebs|menstrual|business|economic|nutrient)\s*cycle\b|\bcycle\s*diagram\b/i,
    infer: (o) => Array.isArray(o.steps) || Array.isArray(o.stages),
    schema: '{title, center, steps:[label]} (3-8 steps in order)',
  },
  {
    id: 'hierarchy', recipe: 24, priority: 220, render: 'hierarchy',
    aliases: ['tree', 'tree_diagram', 'family_tree', 'org_chart', 'organisation_chart', 'organization_chart', 'classification_tree'],
    trigger: /\b(hierarchy|family\s*tree|classification\s*(tree|hierarchy)|org(anisation|anization)?\s*chart|taxonom\w*|tree\s*diagram)\b|\b(domain|kingdom|phylum)\b[^.?!]{0,80}\b(genus|species)\b/i,
    infer: (o) => !!(o.root || o.tree),
    schema: '{title, root:{label, children:[{label, children:[...]}]}}',
  },
  {
    id: 'geometry', recipe: 25, priority: 230, render: 'geometry', fallback: true, forcePreset: true,
    aliases: ['geometric', 'bearing', 'bearings', 'geometry_diagram', 'triangle'],
    trigger: /\b(bearings?|geometry|geometric\s*(diagram|figure|construction)|circle\s*theorems?|triangles?|cosine\s*rule|sine\s*rule|pythagoras|hypotenuse)\b/i,
    infer: (o) => has(o, 'segments', 'angles', 'bearings', 'circles'),
    schema: '{title, points:{A:[x,y]}, segments:[[A,B,label]], angles:[{at,from,to,label}], circles:[{center,r,label}], bearings:[{from,to,label}]}',
  },
  {
    id: 'histogram', recipe: 28, priority: 240, render: 'histogram', chart: true,
    aliases: ['frequency_histogram', 'frequency_distribution'],
    trigger: /\b(histogram|frequency\s*(distribution|table|polygon))\b/i,
    infer: (o) => Array.isArray(o.bins),
    schema: '{title, xlabel, ylabel, bins:[{label|from,to, value}]}',
  },
  {
    id: 'population_pyramid', recipe: 29, priority: 250, render: 'populationPyramid', chart: true,
    aliases: ['age_sex_pyramid', 'population_structure'],
    trigger: /\b(population\s*pyramid|age[-\s]sex\s*(pyramid|structure))\b/i,
    infer: (o) => Array.isArray(o.groups) && o.groups[0] && ('male' in o.groups[0] || 'female' in o.groups[0]),
    schema: '{title, unit, groups:[{label, male, female}]} youngest first',
  },
  {
    id: 'supply_demand', recipe: 30, priority: 260, render: 'supplyDemand', chart: true, fallback: true, forcePreset: true,
    aliases: ['demand_supply', 'supply_and_demand', 'market_equilibrium'],
    trigger: /\b(supply\s*(and|&)\s*demand|demand\s*curve|supply\s*curve|(shift|increase|decrease|rise|fall|change)\w*\s+(in|of)\s+(supply|demand)|(supply|demand)\s+(shifts?|increases?|decreases?|rises?|falls?)|equilibrium\s*(price|quantity)|market\s*equilibrium|consumer\s*surplus|producer\s*surplus|price\s*(ceiling|floor)|costs?\s+of\s+production|production\s+costs?)\b/i,
    infer: (o) => has(o, 'demand') && has(o, 'supply'),
    schema: '{title, caption, xlabel, ylabel, demand:[[q,p],[q,p]], supply:[[q,p],[q,p]], shift: supply-left|supply-right|demand-left|demand-right, shade, ceiling, floor}',
  },
  {
    id: 'ppc', recipe: 31, priority: 270, render: 'ppc', chart: true,
    aliases: ['ppf', 'production_possibility_curve', 'production_possibilities_curve', 'production_possibility_frontier'],
    trigger: /\b(production\s*possibilit\w*|ppc|ppf)\b/i,
    infer: (o) => Array.isArray(o.frontier),
    schema: '{title, xlabel, ylabel, frontier:[[x,y]] or maxX/maxY, shade, point:{at,label}}',
  },
  {
    id: 'cross_section', recipe: 45, priority: 159, render: 'crossSection', fallback: true, forcePreset: true,
    aliases: ['crosssection', 'profile', 'elevation_profile', 'relief_profile', 'long_profile', 'geological_cross_section', 'soil_profile', 'transect'],
    // Verb forms count (profiling, cross-sectioning, transecting), but a
    // leaf cross-section is its own template (recipe 34) and is excluded.
    trigger: /^(?![\s\S]*\bleaf\b)[\s\S]*\b(cross[-\s]?section\w*|elevation\s+profile|relief\s+profile|long\s+profile|soil\s+profile|profiling|transect\w*)\b/i,
    infer: (o) => (Array.isArray(o.points) && o.points[0] && typeof o.points[0] === 'object' && !Array.isArray(o.points[0]) && ('elevation' in o.points[0] || 'distance' in o.points[0])) || (Array.isArray(o.layers) && o.layers.length > 0 && !o.parts),
    schema: '{title, distanceUnit, elevationUnit, points:[{d,e,label}], layers:[{label,thickness}], features:[{at,label,kind}]} — points plotted exactly, layers schematic; named river-valley features (floodplain/levees/terraces) with no numeric data use template river_valley, never invented elevations',
  },
  {
    id: 'plant_cell', recipe: 32, priority: 162, render: 'plantCell', fallback: true, forcePreset: true,
    aliases: ['plant_cell_diagram', 'labelled_plant_cell'],
    trigger: /\bplant\s*cells?\b/i,
    infer: (o) => o.template === 'plant_cell',
    schema: '{title, labels:{cell_wall, cell_membrane, cytoplasm, nucleus, vacuole, chloroplast, mitochondria, ribosome}, show:[...], hide:[...]} (fixed outline, leader lines in code)',
  },
  {
    id: 'animal_cell', recipe: 33, priority: 163, render: 'animalCell', fallback: true, forcePreset: true,
    aliases: ['animal_cell_diagram', 'labelled_animal_cell'],
    trigger: /\banimal\s*cells?\b/i,
    infer: (o) => o.template === 'animal_cell',
    schema: '{title, labels:{cell_membrane, cytoplasm, nucleus, mitochondria, ribosome, lysosome, golgi, vacuole}, show:[...], hide:[...]} (fixed outline, leader lines in code)',
  },
  {
    id: 'leaf_section', recipe: 34, priority: 164, render: 'leafSection', fallback: true, forcePreset: true,
    aliases: ['leaf', 'leaf_diagram', 'leaf_cross_section', 'cross_section_of_leaf'],
    trigger: /\bleaf\b[^.?!]{0,50}\b(cross[-\s]?section|structure|label\w*|diagram|draw\w*|sketch\w*)\b|\b(draw\w*|sketch\w*|label\w*|diagram|cross[-\s]?section|internal\s+structure)\b[^.?!]{0,50}\bleaf\b/i,
    infer: (o) => o.template === 'leaf_section',
    schema: '{title, labels:{cuticle, upper_epidermis, palisade, spongy, lower_epidermis, chloroplast, air_space, vein, guard_cells, stoma}, show:[...], hide:[...]}',
  },
  {
    id: 'titration', recipe: 35, priority: 165, render: 'titration', fallback: true, forcePreset: true,
    aliases: ['titration_apparatus', 'titration_setup', 'burette'],
    trigger: /\b(titrat\w*|burette)\b/i,
    infer: (o) => o.template === 'titration',
    schema: '{title, buretteLabel, flaskLabel, indicator, labels:{burette, tap, conical_flask, solution, clamp, stand, white_tile}, show, hide}',
  },
  {
    id: 'distillation', recipe: 36, priority: 166, render: 'distillation', fallback: true, forcePreset: true,
    aliases: ['distillation_apparatus', 'simple_distillation', 'distillation_setup'],
    trigger: /^(?![\s\S]*\bfractional\s+distill\w*)[\s\S]*\bdistill\w*\b/i,
    infer: (o) => o.template === 'distillation',
    schema: '{title, mixtureLabel, distillateLabel, labels:{thermometer, distillation_flask, heat_source, condenser, water_in, water_out, receiving_flask}, show, hide}',
  },
  {
    id: 'electrolysis', recipe: 37, priority: 167, render: 'electrolysis', fallback: true, forcePreset: true,
    aliases: ['electrolysis_apparatus', 'electrolytic_cell', 'electrolysis_setup'],
    trigger: /\b(electroly(s\w*|z\w*|tic\s*cell))\b/i,
    infer: (o) => o.template === 'electrolysis',
    schema: '{title, electrolyte, anodeGas, cathodeGas, labels:{anode, cathode, electrolyte, beaker, power_supply, gas_bubbles}, show, hide}',
  },
  {
    id: 'prism', recipe: 38, priority: 68, render: 'prism', fallback: true, forcePreset: true,
    aliases: ['prism_refraction', 'refraction_prism', { name: 'total_internal_reflection', kind: 'tir' }, { name: 'tir', kind: 'tir' }],
    trigger: /\b(prism|total\s+internal\s+reflection|critical\s+angle)\b/i,
    infer: (o) => o.template === 'prism' || o.incidence !== undefined,
    schema: '{kind: prism|tir, angle (apex), incidence, n} — ray angles computed by Snell in code',
  },
  {
    id: 'pendulum', recipe: 41, priority: 85, render: 'pendulum', fallback: true, forcePreset: true,
    aliases: ['simple_pendulum', 'pendulum_diagram'],
    trigger: /\bpendulum\b/i,
    infer: (o) => o.template === 'pendulum',
    schema: '{length, unit, angle, mass, g} — period computed in code',
  },
  {
    id: 'lever', recipe: 42, priority: 87, render: 'lever', fallback: true, forcePreset: true,
    aliases: ['lever_diagram', 'moments', 'seesaw'],
    trigger: /\b(lever|seesaw|see-saw|principle\s+of\s+moments|moments?\s+about)\b/i,
    infer: (o) => o.template === 'lever' || (o.load !== undefined && o.effort !== undefined),
    schema: '{load, effort, loadDistance, effortDistance, unit, forceUnit} — moments and balance computed in code',
  },
  {
    id: 'buoyancy', recipe: 43, priority: 88, render: 'buoyancy', fallback: true, forcePreset: true,
    aliases: ['upthrust', 'floating_block', 'archimedes'],
    trigger: /\b(buoyan\w*|upthrust|archimedes)\b|\b(floating|floats)\b[^.?!]{0,40}\b(water|liquid|density|submerged)\b/i,
    infer: (o) => o.template === 'buoyancy' || o.submerged !== undefined || o.submergedFraction !== undefined,
    schema: '{submergedFraction|submerged, objectDensity, fluidDensity, fluid} — submerged fraction computed in code',
  },
  {
    id: 'bohr', recipe: 39, priority: 168, render: 'bohr', fallback: true, forcePreset: true,
    aliases: ['bohr_model', 'electron_shells', 'shell_diagram', 'atomic_structure'],
    trigger: /\bbohr\b|\belectron\s+shells?\b|\bshell\s+diagram\b|\batom\b[^.?!]{0,40}\b(shells?|electrons?)\b/i,
    infer: (o) => o.template === 'bohr' || Array.isArray(o.shells) || (o.element !== undefined && o.electrons !== undefined),
    schema: '{element|atomicNumber|electrons|shells:[2,8,1]} — shell filling computed in code (H to Ca)',
  },
  {
    id: 'molecule', recipe: 40, priority: 169, render: 'molecule', fallback: true, forcePreset: true,
    aliases: ['molecular_structure', 'molecule_diagram', 'structural_formula', 'displayed_formula'],
    trigger: /^(?![\s\S]*dot[-\s]and[-\s]cross)[\s\S]*\b(molecules?|molecular\s+structure|structural\s+formula|displayed\s+formula)\b/i,
    infer: (o) => o.template === 'molecule' || o.formula !== undefined || (Array.isArray(o.atoms) && Array.isArray(o.bonds)),
    schema: '{formula:"H2O"|atoms:[{id,el}], bonds:[[a,b,order]], lonePairs} — layout computed in code',
  },
  {
    id: 'logic_gate', recipe: 44, priority: 171, render: 'logicGate', fallback: true, forcePreset: true,
    aliases: ['logic_gates', 'truth_table', { name: 'and_gate', kind: 'AND' }, { name: 'or_gate', kind: 'OR' }, { name: 'not_gate', kind: 'NOT' }, { name: 'nand_gate', kind: 'NAND' }, { name: 'nor_gate', kind: 'NOR' }, { name: 'xor_gate', kind: 'XOR' }],
    trigger: /\b(logic\s*gates?|truth\s*table|nand|xor|xnor|and\s+gate|or\s+gate|not\s+gate|nor\s+gate)\b/i,
    infer: (o) => o.template === 'logic_gate' || o.gate !== undefined,
    schema: '{gate: AND|OR|NOT|NAND|NOR|XOR|XNOR, inputs:["A","B"], output:"Q"} — truth table computed in code',
  },
  {
    id: 'sketch', recipe: 9, priority: 900, render: 'sketch', lastResort: true,
    aliases: ['drawing', 'illustration', 'scene', 'figure', 'free_drawing'],
    trigger: null,
    infer: (o) => Array.isArray(o.items),
    schema: '{title, height, items:[{k: curve|line|poly|circle|ellipse|rect|arc|dim|text, ...}]} on a 380-wide canvas',
  },
  {
    id: 'svg', recipe: 19, priority: 910, render: 'svg', lastResort: true, diagram: false,
    aliases: [],
    trigger: null,
    schema: 'free <svg> block (language "svg"), TEXT/MUTED/ACCENT colours only',
  },
  {
    id: 'graph', recipe: null, priority: 5, render: 'graph', diagram: false, fallback: true,
    aliases: ['plot', 'chart', 'function', 'function_plot', 'line_graph'],
    trigger: /\b(graph|plot|function|equation|curve|data\s*points?)\b/i,
    infer: (o) => has(o, 'curves', 'series', 'functions'),
    schema: '{title, xlabel, ylabel, curves:[{expr,label}], series:[{name,points}], ...} (see GRAPH_SPEC_HELP)',
  },
]

// Canonical diagram types (the graph block and free SVG are not "diagram"
// types). Order matches the historical DIAGRAM_TYPES list.
const HISTORICAL_ORDER = ['miller_plane', 'fbd', 'beam', 'circuit', 'lens', 'wave', 'projectile', 'mirror', 'sketch', 'flow', 'network', 'country_map', 'sfd', 'stress_strain', 'mohr', 'pv', 'sn', 'pulley', 'structure', 'incline']
export const DIAGRAM_TYPES = [
  ...HISTORICAL_ORDER.filter((id) => DIAGRAM_REGISTRY.some((e) => e.id === id)),
  ...DIAGRAM_REGISTRY.filter((e) => e.diagram !== false && !HISTORICAL_ORDER.includes(e.id)).map((e) => e.id),
]

export const registryEntry = (id) => DIAGRAM_REGISTRY.find((e) => e.id === id) || null

// alias name -> { id, kind? }
const ALIASES = new Map()
for (const entry of DIAGRAM_REGISTRY) {
  ALIASES.set(entry.id, { id: entry.id })
  for (const alias of entry.aliases || []) {
    if (typeof alias === 'string') ALIASES.set(alias, { id: entry.id })
    else ALIASES.set(alias.name, { id: entry.id, kind: alias.kind })
  }
}
export const aliasFor = (name) => ALIASES.get(String(name || '').trim().toLowerCase().replace(/[\s-]+/g, '_')) || null
export const KNOWN_TYPES = new Set(ALIASES.keys())

// Types code can draw exactly from the question/answer words, in the order
// autoDraw should try them (most specific first).
export const FALLBACK_ORDER = ['incline', 'supply_demand', 'geometry', 'plant_cell', 'animal_cell', 'leaf_section', 'cross_section', 'titration', 'distillation', 'electrolysis', 'prism', 'bohr', 'molecule', 'pendulum', 'lever', 'buoyancy', 'logic_gate', 'country_map', 'punnett', 'timeline', 'miller_plane', 'graph'].filter((id) => registryEntry(id)?.fallback)

// Recognise a spec with no usable "type" from its shape. The order preserves
// the historical inferType precedence (graph curves first, Miller last).
const INFER_ORDER = ['graph', 'structure', 'circuit', 'beam', 'fbd', 'incline', 'lens', 'projectile', 'pulley', 'flow', 'sketch', 'wave', 'miller_plane']
export function inferDiagramType(o) {
  if (!o || typeof o !== 'object' || Array.isArray(o)) return ''
  const t = String(o.type || '').toLowerCase()
  if (t) return t
  for (const id of INFER_ORDER) {
    const entry = registryEntry(id)
    if (entry?.infer && entry.infer(o)) return id
  }
  // Newer types infer after the historical shapes so existing specs keep
  // resolving exactly as before.
  for (const entry of DIAGRAM_REGISTRY) {
    if (!INFER_ORDER.includes(entry.id) && entry.infer && entry.infer(o)) return entry.id
  }
  return ''
}

// Which recipes to send for a question: matched topic recipes in priority
// order, capped, plus the sketch/SVG last-resort recipes ALWAYS (so an
// unfamiliar drawing request still has a safe way to draw). When nothing
// matched, the structure recipe joins the last-resort pair as a generic
// coordinate layout, as before. Returns { recipeIds, graph } where graph
// means "include the graph-block help text".
export const MAX_TOPIC_RECIPES = 3
export function selectDiagramRecipes(question) {
  const q = String(question || '')
  const matched = DIAGRAM_REGISTRY
    .filter((e) => e.trigger && e.trigger.test(q))
    .sort((a, b) => a.priority - b.priority)
  const chartPreset = matched.some((e) => e.chart)
  const graph = matched.some((e) => e.id === 'graph') && !(chartPreset && !/\b(graph|plot)\b/i.test(q))
  const recipeIds = []
  for (const entry of matched) {
    for (const id of [entry.recipe, ...(entry.alsoRecipes || [])]) {
      if (id != null && !recipeIds.includes(id) && recipeIds.length < MAX_TOPIC_RECIPES) recipeIds.push(id)
    }
  }
  if (!recipeIds.length && !graph) recipeIds.push(20)
  const forced = matched.some((e) => e.forcePreset)
  for (const entry of DIAGRAM_REGISTRY.filter((e) => e.lastResort && !forced)) {
    if (entry.recipe != null && !recipeIds.includes(entry.recipe)) recipeIds.push(entry.recipe)
  }
  return { recipeIds, graph }
}
