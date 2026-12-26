// Tree species. Each one sets the growth model (how it branches),
// the bark generator and the leaf generator. Every value here is also a
// slider default in the UI, so a species is just a preset.

const base = {
  // ── growth model ───────────────────────────────────────────
  internode: 0.38, // metres per metamer
  apical: 0.55, // apical dominance (Borchert–Honda lambda)
  vigor: 3.0, // resource multiplier at the root
  maxShoot: 2, // max metamers a bud can add per season
  stepsAt100: 34, // growth seasons at matureAge (default 100 years)
  phyllotaxis: 'alternate', // alternate | opposite | whorl
  divergence: 137.5, // degrees between successive buds (alternate)
  whorlCount: 5,
  whorlEvery: 3, // internodes between whorls
  lateralChance: 0.85, // "limbs": chance each lateral bud forms
  branchAngle: 45, // degrees from parent axis
  lightSeek: 0.3, // phototropism / shadow avoidance
  gravitropism: 0.1, // upward pull
  droop: 0.0, // downward pull that grows with branch order
  plagio: 0.0, // pull of side branches toward horizontal
  noise: 0.18, // gnarliness of growth direction
  shadeDensity: 0.12, // local self-shading (light = exp(-k·shadow))
  crownShade: 0.08, // shading from the whole canopy above → clear trunk
  branchLength: 1.0, // side-shoot length relative to the leader
  irregularity: 0.25, // random bud vigor & abortion (canopy irregularity)
  shed: 0.18, // self-pruning: drop branches that earn too little light
  budLife: 3, // seasons a dormant bud survives
  lean: 0, // trunk lean, degrees
  twist: 0, // spiral twist of the trunk/limbs
  tipRadius: 0.0055,
  pipeExp: 2.15,
  thickness: 1.0,
  flare: 0.5, // root flare strength
  buttress: 0.35, // ridges in the flare
  showFruit: true,
  fruit: null, // { color, color2, size, shape: round|ovoid|pod, length, chance, cluster, hang }
  // ── bark ───────────────────────────────────────────────────
  bark: { style: 'oak', tint: '#ffffff', scale: 1.0, depth: 1.0 },
  // ── leaves ─────────────────────────────────────────────────
  leaf: {
    type: 'broad', // broad | needle | scale
    shape: 'oval',
    color: '#4f7a2a',
    colorVar: 0.25, // leaf variation
    size: 0.09,
    perBud: 5, // leaves per lit twig tip
    density: 1.0,
    lightNeed: 0.25, // twig light below this carries no leaves
    leafAge: 2, // seasons a twig keeps its leaves
    droop: 0.3,
    blossom: null, meshOnlyFlowers: true,
  },
};

export function sp(name, label, over) {
  const s = structuredClone(base);
  for (const k of Object.keys(over)) {
    if (k === 'bark' || k === 'leaf') Object.assign(s[k], over[k]);
    else s[k] = over[k];
  }
  s.name = name;
  s.label = label;
  return s;
}

export const SPECIES = {
  oak: sp('oak', 'Oak', {
    pipeExp: 2.04, internode: 0.42, apical: 0.5, branchAngle: 52, lightSeek: 0.32, gravitropism: 0.05,
    noise: 0.3, irregularity: 0.35, shed: 0.22, plagio: 0.08, tipRadius: 0.006, flare: 0.7, buttress: 0.45,
    stepsAt100: 36,
    bark: { style: 'oak', tint: '#ffffff', scale: 1.1, depth: 1.2 },
    leaf: { shape: 'oak', color: '#3f6420', size: 0.12, perBud: 6, colorVar: 0.3 },
  }),
  birch: sp('birch', 'Birch', {
    internode: 0.4, apical: 0.62, branchAngle: 38, lightSeek: 0.25, gravitropism: 0.12,
    droop: 0.16, noise: 0.16, shed: 0.12, crownShade: 0.035, tipRadius: 0.0042, flare: 0.25, buttress: 0.1,
    stepsAt100: 32,
    bark: { style: 'birch', tint: '#ffffff', scale: 0.9, depth: 0.6 },
    leaf: { shape: 'birch', color: '#5a852a', size: 0.095, perBud: 6, colorVar: 0.2 },
  }),
  pine: sp('pine', 'Pine', {
    internode: 0.45, apical: 0.74, phyllotaxis: 'whorl', whorlCount: 5, whorlEvery: 3,
    branchAngle: 62, lightSeek: 0.22, gravitropism: 0.08, plagio: 0.15, noise: 0.14, shed: 0.13,
    branchLength: 0.8, crownShade: 0.045,
    budLife: 2, tipRadius: 0.006, flare: 0.35, buttress: 0.2, stepsAt100: 34,
    bark: { style: 'pine', tint: '#ffffff', scale: 1.2, depth: 1.0 },
    leaf: { type: 'needle', shape: 'pine', color: '#3a5a2a', size: 0.24, perBud: 8, colorVar: 0.15, leafAge: 3, droop: 0.05, lightNeed: 0.1 },
  }),
  spruce: sp('spruce', 'Spruce', {
    internode: 0.34, apical: 0.82, phyllotaxis: 'whorl', whorlCount: 6, whorlEvery: 2,
    branchAngle: 78, lightSeek: 0.15, gravitropism: 0.05, droop: 0.12, plagio: 0.1, noise: 0.08,
    branchLength: 0.7, crownShade: 0.03, shed: 0.04, budLife: 4, tipRadius: 0.005, flare: 0.4, buttress: 0.3, stepsAt100: 38,
    bark: { style: 'spruce', tint: '#ffffff', scale: 0.9, depth: 0.8 },
    leaf: { type: 'needle', shape: 'spruce', color: '#2a4528', size: 0.22, perBud: 9, colorVar: 0.1, leafAge: 7, droop: 0.0, lightNeed: 0.03 },
  }),
  poplar: sp('poplar', 'Poplar', {
    internode: 0.4, apical: 0.61, branchAngle: 34, lightSeek: 0.18, gravitropism: 0.36,
    noise: 0.1, shed: 0.08, budLife: 6, lateralChance: 1, crownShade: 0, shadeDensity: 0.045, pipeExp: 2.12,
    branchLength: 0.6, tipRadius: 0.0045, flare: 0.45, stepsAt100: 34,
    bark: { style: 'poplar', tint: '#ffffff', scale: 1.0, depth: 1.0 },
    leaf: { shape: 'poplar', color: '#4a7224', size: 0.105, perBud: 8, leafAge: 6, lightNeed: 0.08, colorVar: 0.22 },
  }),
  willow: sp('willow', 'Willow', {
    internode: 0.4, apical: 0.51, weeping: true, branchAngle: 44, lightSeek: 0.12, gravitropism: 0.16,
    droop: 0.82, noise: 0.14, shed: 0.12, maxShoot: 3, tipRadius: 0.0035, flare: 0.6, buttress: 0.4,
    stepsAt100: 32,
    bark: { style: 'willow', tint: '#ffffff', scale: 1.1, depth: 1.2 },
    leaf: { shape: 'willow', color: '#6a8a34', size: 0.155, perBud: 8, colorVar: 0.18, droop: 0.8, leafAge: 2 },
  }),
  maple: sp('maple', 'Maple', {
    internode: 0.4, apical: 0.52, phyllotaxis: 'opposite', lateralChance: 0.55, branchAngle: 44, lightSeek: 0.3,
    gravitropism: 0.1, noise: 0.18, shed: 0.18, tipRadius: 0.0055, flare: 0.5, stepsAt100: 34,
    bark: { style: 'maple', tint: '#ffffff', scale: 1.0, depth: 0.9 },
    leaf: { shape: 'maple', color: '#44782a', size: 0.13, perBud: 5, colorVar: 0.28 },
  }),
  beech: sp('beech', 'Beech', {
    internode: 0.38, apical: 0.56, divergence: 180, branchAngle: 48, lightSeek: 0.28,
    gravitropism: 0.08, plagio: 0.15, noise: 0.14, shed: 0.09, budLife: 4, tipRadius: 0.005,
    flare: 0.55, buttress: 0.5, stepsAt100: 36,
    bark: { style: 'beech', tint: '#ffffff', scale: 1.0, depth: 0.35 },
    leaf: { shape: 'beech', color: '#426c20', size: 0.085, perBud: 6, colorVar: 0.2, lightNeed: 0.12 },
  }),
  cypress: sp('cypress', 'Cypress', {
    internode: 0.3, apical: 0.62, branchAngle: 32, lightSeek: 0.12, gravitropism: 0.55,
    noise: 0.08, shed: 0.04, budLife: 8, lateralChance: 1, crownShade: 0, shadeDensity: 0.05,
    branchLength: 0.6, vigor: 3.5, tipRadius: 0.004, flare: 0.3, stepsAt100: 36,
    bark: { style: 'cypress', tint: '#ffffff', scale: 0.8, depth: 1.0 },
    leaf: { type: 'scale', shape: 'cypress', color: '#476737', size: 0.2, perBud: 8, colorVar: 0.1, leafAge: 6, droop: 0, lightNeed: 0.02 },
  }),
  acacia: sp('acacia', 'Acacia', {
    internode: 0.42, apical: 0.36, branchAngle: 40, lightSeek: 0.45, gravitropism: 0.16,
    plagio: 0.32, noise: 0.24, irregularity: 0.3, shed: 0.3, tipRadius: 0.005, flare: 0.3,
    stepsAt100: 30,
    bark: { style: 'acacia', tint: '#ffffff', scale: 1.0, depth: 1.1 },
    leaf: { shape: 'acacia', color: '#5a7a2c', size: 0.13, perBud: 8, colorVar: 0.18, droop: 0.1 },
  }),
  cherry: sp('cherry', 'Cherry', {
    internode: 0.36, apical: 0.48, branchAngle: 50, lightSeek: 0.34, gravitropism: 0.1,
    noise: 0.2, shed: 0.2, tipRadius: 0.005, flare: 0.4, stepsAt100: 28,
    bark: { style: 'cherry', tint: '#ffffff', scale: 1.0, depth: 0.6 },
    leaf: { shape: 'cherry', color: '#446f26', size: 0.09, perBud: 6, colorVar: 0.22, blossom: '#f7c6d6' },
  }),
  olive: sp('olive', 'Olive', {
    pipeExp: 2.0, internode: 0.28, apical: 0.42, branchAngle: 46, lightSeek: 0.3, gravitropism: 0.08,
    noise: 0.42, irregularity: 0.4, twist: 0.6, shed: 0.22, tipRadius: 0.0045, thickness: 1.25,
    flare: 0.8, buttress: 0.7, stepsAt100: 30,
    bark: { style: 'olive', tint: '#ffffff', scale: 0.9, depth: 1.3 },
    leaf: { shape: 'olive', color: '#56663e', size: 0.07, perBud: 7, colorVar: 0.15, leafAge: 3 },
  }),
  // ── tropical ──
  kapok: sp('kapok', 'Kapok (emergent)', {
    internode: 0.5, apical: 0.7, branchAngle: 55, lightSeek: 0.28, gravitropism: 0.1, plagio: 0.42,
    noise: 0.16, irregularity: 0.3, shed: 0.3, crownShade: 0.14, budLife: 3, tipRadius: 0.006,
    flare: 1.4, buttress: 1.25, stepsAt100: 44,
    bark: { style: 'beech', tint: '#d9d2c4', scale: 1.2, depth: 0.6 },
    leaf: { shape: 'kapok', color: '#3c6a24', size: 0.11, perBud: 6, colorVar: 0.22 },
  }),
  ficus: sp('ficus', 'Ficus (fig)', {
    internode: 0.38, apical: 0.44, branchAngle: 50, lightSeek: 0.3, gravitropism: 0.08, plagio: 0.14,
    noise: 0.22, irregularity: 0.3, shed: 0.1, budLife: 4, tipRadius: 0.0055, thickness: 1.3,
    flare: 1.1, buttress: 0.9, stepsAt100: 32,
    bark: { style: 'beech', tint: '#c7c0b0', scale: 1.0, depth: 0.8 },
    leaf: { shape: 'ficus', color: '#2c561c', size: 0.11, perBud: 7, colorVar: 0.16, lightNeed: 0.12 },
  }),
  palm: sp('palm', 'Palm', {
    form: 'palm', palmHeight: 16, palmGrowth: 0.32, palmCurve: 0.5, palmRadius: 0.17, lean: 6,
    flare: 0.5, buttress: 0.1, stepsAt100: 30,
    bark: { style: 'palm', tint: '#ffffff', scale: 0.8, depth: 1.0 },
    leaf: { type: 'frond', shape: 'palm', color: '#3f6a22', size: 3.6, perBud: 20, colorVar: 0.15, droop: 0.55 },
  }),
  fern: sp('fern', 'Fern (ground)', {
    form: 'palm', palmHeight: 0.05, palmGrowth: 0.01, palmCurve: 0, palmRadius: 0.05, lean: 0,
    flare: 0, buttress: 0, stepsAt100: 10,
    bark: { style: 'palm', tint: '#6a5a40', scale: 0.5, depth: 0.5 },
    leaf: { type: 'frond', shape: 'fern', color: '#3d6e22', size: 1.2, perBud: 14, colorVar: 0.2, droop: 0.7 },
  }),
  // ── Indian trees ──
  mango: sp('mango', 'Mango (Aam)', {
    pipeExp: 2.06, internode: 0.4, apical: 0.46, branchAngle: 48, lightSeek: 0.3, gravitropism: 0.08, plagio: 0.12, noise: 0.2,
    shed: 0.12, budLife: 4, flare: 0.6, buttress: 0.3, stepsAt100: 36,
    bark: { style: 'oak', tint: '#b0a090', scale: 1.0, depth: 1.1 },
    leaf: { shape: 'mango', color: '#2c5418', size: 0.14, perBud: 7, colorVar: 0.2, lightNeed: 0.12, leafAge: 3 },
    fruit: { color: '#7a9a29', color2: '#fdb62d', size: 0.095, shape: 'ovoid', chance: 0.045, cluster: 2, hang: 0.31 },
  }),
  jamun: sp('jamun', 'Jamun', {
    pipeExp: 2.0, internode: 0.4, apical: 0.56, branchAngle: 42, lightSeek: 0.28, gravitropism: 0.1, noise: 0.18, shed: 0.15,
    flare: 0.6, stepsAt100: 38,
    bark: { style: 'arjuna', tint: '#b8b0a0', scale: 1.0, depth: 0.8 },
    leaf: { shape: 'jamun', color: '#2a5a1e', size: 0.12, perBud: 6, colorVar: 0.18, leafAge: 3 },
    fruit: { color: '#3a1a4a', color2: '#5a2a6a', size: 0.03, shape: 'ovoid', chance: 0.14, cluster: 6, hang: 0.08 },
  }),
  coconut: sp('coconut', 'Coconut palm', {
    form: 'palm', palmHeight: 20, palmGrowth: 0.4, palmCurve: 0.9, palmRadius: 0.15, lean: 14,
    flare: 0.4, buttress: 0.1, stepsAt100: 30,
    bark: { style: 'coconut', tint: '#ffffff', scale: 0.8, depth: 1.0 },
    leaf: { type: 'frond', shape: 'palm', color: '#4a7a22', size: 4.6, perBud: 26, colorVar: 0.15, droop: 0.75 },
    fruit: { color: '#5a7a28', color2: '#8a7a30', size: 0.24, shape: 'round', chance: 1, cluster: 10, hang: 0 },
  }),
  palmyra: sp('palmyra', 'Palmyra palm (Taad)', {
    form: 'palm', palmHeight: 18, palmGrowth: 0.3, palmCurve: 0.1, palmRadius: 0.22, lean: 3,
    flare: 0.5, buttress: 0.1, stepsAt100: 30,
    bark: { style: 'palmyra', tint: '#ffffff', scale: 0.9, depth: 1.0 },
    leaf: { type: 'frond', shape: 'fan', color: '#40652a', size: 2.6, perBud: 28, colorVar: 0.15, droop: 0.3 },
    fruit: { color: '#1e1a18', color2: '#3a2a20', size: 0.16, shape: 'round', chance: 1, cluster: 12, hang: 0 },
  }),
  neem: sp('neem', 'Neem', {
    pipeExp: 2.02, internode: 0.36, apical: 0.5, branchAngle: 45, lightSeek: 0.3, gravitropism: 0.1, noise: 0.22, shed: 0.14,
    flare: 0.6, buttress: 0.35, stepsAt100: 34,
    bark: { style: 'oak', tint: '#9a9088', scale: 0.9, depth: 1.2 },
    leaf: { shape: 'neem', color: '#3a6e22', size: 0.155, perBud: 7, colorVar: 0.2, leafAge: 3 },
  }),
  peepal: sp('peepal', 'Peepal (Bodhi)', {
    internode: 0.5, apical: 0.45, branchAngle: 55, lightSeek: 0.3, gravitropism: 0.06, plagio: 0.2, noise: 0.25,
    shed: 0.2, flare: 1.3, buttress: 1.1, thickness: 1.4, stepsAt100: 42,
    bark: { style: 'beech', tint: '#c0b8a8', scale: 1.2, depth: 0.8 },
    leaf: { shape: 'peepal', color: '#3a6a24', size: 0.12, perBud: 6, colorVar: 0.22, droop: 0.65 },
  }),
  sal: sp('sal', 'Sal', {
    internode: 0.48, apical: 0.64, branchAngle: 40, lightSeek: 0.22, gravitropism: 0.1, plagio: 0.1, noise: 0.16,
    crownShade: 0.09, shed: 0.18, flare: 0.7, buttress: 0.4, stepsAt100: 44,
    bark: { style: 'oak', tint: '#8a7f74', scale: 1.1, depth: 1.3 },
    leaf: { shape: 'sal', color: '#3d6a20', size: 0.14, perBud: 6, colorVar: 0.2 },
  }),
  gulmohar: sp('gulmohar', 'Gulmohar', {
    pipeExp: 2.06, internode: 0.42, apical: 0.38, branchAngle: 50, lightSeek: 0.4, gravitropism: 0.1, plagio: 0.4, noise: 0.22,
    shed: 0.25, flare: 0.7, buttress: 0.6, stepsAt100: 30,
    bark: { style: 'beech', tint: '#a8a090', scale: 1.0, depth: 0.7 },
    leaf: { shape: 'gulmohar', color: '#4a7a2a', size: 0.13, perBud: 7, colorVar: 0.18, droop: 0.1, flowers: '#e8401c', flowerAmount: 0.5 },
    fruit: { color: '#3a2a1a', color2: '#4a3424', size: 0.05, shape: 'pod', length: 8, chance: 0.04, cluster: 2, hang: 0.1 },
  }),
  ashoka: sp('ashoka', 'Ashoka (Polyalthia)', {
    internode: 0.34, apical: 0.8, phyllotaxis: 'alternate', branchAngle: 60, lightSeek: 0.12, gravitropism: 0.05,
    droop: 0.55, branchLength: 0.6, crownShade: 0, shadeDensity: 0.06, lateralChance: 1, vigor: 3.5, shed: 0.04,
    budLife: 6, noise: 0.08, stepsAt100: 36,
    bark: { style: 'maple', tint: '#8a8478', scale: 0.9, depth: 0.8 },
    leaf: { shape: 'ashoka', color: '#2a5a1c', size: 0.16, perBud: 7, colorVar: 0.15, droop: 0.9, lightNeed: 0.03, leafAge: 4 },
  }),
  arjuna: sp('arjuna', 'Arjuna', {
    pipeExp: 2.04, internode: 0.38, apical: 0.58, branchAngle: 48, lightSeek: 0.28, gravitropism: 0.08, plagio: 0.15, noise: 0.2,
    shed: 0.2, flare: 1.2, buttress: 0.9, stepsAt100: 36,
    bark: { style: 'arjuna', tint: '#ffffff', scale: 1.2, depth: 0.6 },
    leaf: { shape: 'arjuna', color: '#3a6624', size: 0.11, perBud: 6, colorVar: 0.2 },
  }),
  curry: sp('curry', 'Curry tree (Kadi patta)', {
    internode: 0.25, apical: 0.4, branchAngle: 35, lightSeek: 0.3, gravitropism: 0.2, noise: 0.2, shed: 0.15,
    tipRadius: 0.004, flare: 0.3, stepsAt100: 18,
    bark: { style: 'maple', tint: '#7a7066', scale: 0.6, depth: 0.7 },
    leaf: { shape: 'curry', color: '#2f5e1e', size: 0.13, perBud: 6, colorVar: 0.18 },
    fruit: { color: '#1a1a1a', color2: '#3a2a3a', size: 0.015, shape: 'round', chance: 0.06, cluster: 8, hang: 0.05 },
  }),
  teak: sp('teak', 'Teak (Sagwan)', {
    internode: 0.47, apical: 0.57, phyllotaxis: 'opposite', lateralChance: 0.7, branchAngle: 57, branchLength: 0.83, plagio: 0.1, lightSeek: 0.25,
    gravitropism: 0.1, noise: 0.105, crownShade: 0.055, shadeDensity: 0.106, pipeExp: 2.1, shed: 0.18, flare: 0.8, buttress: 0.6, stepsAt100: 42,
    bark: { style: 'oak', tint: '#a89a86', scale: 1.3, depth: 0.9 },
    leaf: { shape: 'teak', color: '#4a6e24', size: 0.265, perBud: 3, leafAge: 4, lightNeed: 0.14, colorVar: 0.3 },
  }),
  sandalwood: sp('sandalwood', 'Sandalwood (Chandan)', {
    internode: 0.3, apical: 0.52, phyllotaxis: 'opposite', lateralChance: 0.55, branchAngle: 40, droop: 0.3,
    gravitropism: 0.1, noise: 0.16, tipRadius: 0.004, stepsAt100: 24,
    bark: { style: 'oak', tint: '#6a5e56', scale: 0.7, depth: 0.8 },
    leaf: { shape: 'sandal', color: '#3a5e2a', size: 0.07, perBud: 6, colorVar: 0.18, droop: 0.5 },
    fruit: { color: '#2a1a3a', color2: '#4a2a4a', size: 0.018, shape: 'round', chance: 0.06, cluster: 4, hang: 0.05 },
  }),
  tamarind: sp('tamarind', 'Tamarind (Imli)', {
    pipeExp: 2.1, internode: 0.42, apical: 0.46, branchAngle: 52, lightSeek: 0.3, gravitropism: 0.06, plagio: 0.15, noise: 0.28,
    shed: 0.14, thickness: 1.4, flare: 0.9, buttress: 0.7, stepsAt100: 40,
    bark: { style: 'acacia', tint: '#9a8a7a', scale: 1.0, depth: 1.4 },
    leaf: { shape: 'tamarind', color: '#3e6a22', size: 0.12, perBud: 8, colorVar: 0.18, leafAge: 3 },
    fruit: { color: '#7a5532', color2: '#5a3a22', size: 0.028, shape: 'pod', length: 5, chance: 0.1, cluster: 3, hang: 0.1 },
  }),
  bamboo: sp('bamboo', 'Bamboo (clump)', {
    form: 'bamboo', culms: 28, culmHeight: 14, culmRadius: 0.062, clumpRadius: 1.2, culmArch: 0.45, flare: 0,
    buttress: 0, stepsAt100: 20,
    bark: { style: 'bamboo', tint: '#ffffff', scale: 0.35, depth: 0.6 },
    leaf: { shape: 'bamboo', color: '#4f7a26', size: 0.11, perBud: 9, colorVar: 0.2, droop: 0.5, leafAge: 3, lightNeed: 0 },
  }),
  amla: sp('amla', 'Amla (Gooseberry)', {
    internode: 0.32, apical: 0.45, branchAngle: 50, lightSeek: 0.3, gravitropism: 0.08, noise: 0.3, shed: 0.18,
    stepsAt100: 26,
    bark: { style: 'olive', tint: '#9a9080', scale: 0.8, depth: 1.0 },
    leaf: { shape: 'amla', color: '#5a8a2c', size: 0.12, perBud: 7, colorVar: 0.2 },
    fruit: { color: '#b8c860', color2: '#d8d890', size: 0.035, shape: 'round', chance: 0.12, cluster: 4, hang: 0.05 },
  }),
  moringa: sp('moringa', 'Moringa (Drumstick)', {
    internode: 0.45, apical: 0.55, branchAngle: 40, lateralChance: 0.55, lightSeek: 0.3, gravitropism: 0.12,
    droop: 0.2, noise: 0.2, shed: 0.3, tipRadius: 0.005, stepsAt100: 18,
    bark: { style: 'beech', tint: '#b8b0a0', scale: 0.8, depth: 0.7 },
    leaf: { shape: 'moringa', color: '#4f8a2a', size: 0.18, perBud: 7, density: 1, colorVar: 0.2, droop: 0.6, lightNeed: 0.1 },
    fruit: { color: '#508128', color2: '#b2c544', size: 0.02, shape: 'pod', length: 22, chance: 0.3, cluster: 2, hang: 0.17 },
  }),
  bael: sp('bael', 'Bael (Wood apple)', {
    pipeExp: 2.03, internode: 0.34, apical: 0.5, branchAngle: 45, lightSeek: 0.3, gravitropism: 0.08, noise: 0.26, shed: 0.18,
    stepsAt100: 26,
    bark: { style: 'maple', tint: '#9a9284', scale: 0.8, depth: 0.9 },
    leaf: { shape: 'bael', color: '#4a7a2a', size: 0.13, perBud: 6, colorVar: 0.2 },
    fruit: { color: '#9aa84a', color2: '#c8b050', size: 0.14, shape: 'round', chance: 0.05, cluster: 1, hang: 0.15 },
  }),
  kadam: sp('kadam', 'Kadam', {
    internode: 0.42, apical: 0.72, phyllotaxis: 'whorl', whorlCount: 4, whorlEvery: 4, branchAngle: 80, plagio: 0.35,
    branchLength: 0.8, lightSeek: 0.2, gravitropism: 0.08, crownShade: 0.08, shed: 0.15, noise: 0.12, stepsAt100: 38,
    bark: { style: 'maple', tint: '#9a9284', scale: 1.0, depth: 0.9 },
    leaf: { shape: 'kadam', color: '#355e20', size: 0.2, perBud: 4, colorVar: 0.2, flowers: '#e8a628', flowerAmount: 0.2 },
  }),
  palash: sp('palash', 'Palash (Flame of the forest)', {
    internode: 0.34, apical: 0.44, branchAngle: 50, lightSeek: 0.3, gravitropism: 0.08, noise: 0.38, twist: 0.3,
    shed: 0.2, stepsAt100: 26,
    bark: { style: 'olive', tint: '#8a8274', scale: 0.8, depth: 1.0 },
    leaf: { shape: 'palash', color: '#5a7a2a', size: 0.14, perBud: 5, colorVar: 0.2, flowers: '#f2641a', flowerAmount: 0.55 },
  }),
  // ── more Indian trees ──
  banyan: sp('banyan', 'Banyan (Bargad)', {
    internode: 0.5, apical: 0.42, branchAngle: 60, lightSeek: 0.28, gravitropism: 0.05, plagio: 0.35, noise: 0.22,
    shed: 0.16, thickness: 1.5, flare: 1.4, buttress: 1.2, stepsAt100: 44, aerialRoots: 70, pillarFrac: 0.3,
    bark: { style: 'beech', tint: '#b8b0a2', scale: 1.2, depth: 0.9 },
    leaf: { shape: 'banyan', color: '#2e5a1e', size: 0.14, perBud: 6, colorVar: 0.2 },
    fruit: { color: '#c03a2a', color2: '#e0602a', size: 0.022, shape: 'round', chance: 0.1, cluster: 5, hang: 0.03 },
  }),
  jackfruit: sp('jackfruit', 'Jackfruit (Kathal)', {
    pipeExp: 2.02, internode: 0.4, apical: 0.6, branchAngle: 45, lightSeek: 0.28, gravitropism: 0.1, noise: 0.18, shed: 0.14,
    flare: 0.7, buttress: 0.4, stepsAt100: 34,
    bark: { style: 'maple', tint: '#8a7a6a', scale: 1.0, depth: 0.9 },
    leaf: { shape: 'jackfruit', color: '#24501a', size: 0.12, perBud: 6, colorVar: 0.18, leafAge: 3 },
    fruit: { layout: 'trunk', color: '#7a8a3a', color2: '#9a9a40', size: 0.35, shape: 'ovoid', chance: 0.16, cluster: 1, hang: 0 },
  }),
  amaltas: sp('amaltas', 'Amaltas (Golden shower)', {
    pipeExp: 2.03, internode: 0.4, apical: 0.5, branchAngle: 45, lightSeek: 0.3, gravitropism: 0.08, droop: 0.15, noise: 0.22,
    shed: 0.2, stepsAt100: 28,
    bark: { style: 'maple', tint: '#9a9284', scale: 0.9, depth: 0.8 },
    leaf: { shape: 'amaltas', color: '#4a7a2a', size: 0.16, perBud: 5, colorVar: 0.18, droop: 0.75, flowers: '#f2c81a', flowerAmount: 0.55 },
    fruit: { color: '#2a1a12', color2: '#3a2618', size: 0.02, shape: 'pod', length: 25, chance: 0.03, cluster: 1, hang: 0.1 },
  }),
  semal: sp('semal', 'Semal (Red silk cotton)', {
    internode: 0.48, apical: 0.74, phyllotaxis: 'whorl', whorlCount: 5, whorlEvery: 4, branchAngle: 75, plagio: 0.3,
    branchLength: 0.8, lightSeek: 0.22, gravitropism: 0.08, crownShade: 0.08, shed: 0.16, noise: 0.14,
    flare: 1.3, buttress: 1.1, stepsAt100: 40,
    bark: { style: 'beech', tint: '#b0a898', scale: 1.1, depth: 0.9 },
    leaf: { shape: 'semal', color: '#4a7228', size: 0.16, perBud: 4, colorVar: 0.2, flowers: '#d8261c', flowerAmount: 0.6 },
  }),
  deodar: sp('deodar', 'Deodar (Himalayan cedar)', {
    internode: 0.36, apical: 0.8, phyllotaxis: 'whorl', whorlCount: 6, whorlEvery: 2, branchAngle: 72, droop: 0.25,
    plagio: 0.15, branchLength: 0.75, crownShade: 0.03, shed: 0.05, lightSeek: 0.15, gravitropism: 0.05, noise: 0.08,
    budLife: 4, flare: 0.5, buttress: 0.3, stepsAt100: 40,
    bark: { style: 'spruce', tint: '#8a8078', scale: 1.0, depth: 0.9 },
    leaf: { type: 'needle', shape: 'spruce', color: '#3a5a48', size: 0.22, perBud: 9, colorVar: 0.1, leafAge: 6, droop: 0.15, lightNeed: 0.03 },
  }),
  chir: sp('chir', 'Chir pine', {
    internode: 0.48, apical: 0.76, phyllotaxis: 'whorl', whorlCount: 5, whorlEvery: 3, branchAngle: 60,
    lightSeek: 0.22, gravitropism: 0.08, plagio: 0.15, noise: 0.14, shed: 0.12, branchLength: 0.8, crownShade: 0.035,
    budLife: 2, flare: 0.4, buttress: 0.2, stepsAt100: 38,
    bark: { style: 'pine', tint: '#bdc0b9', scale: 1.2, depth: 1.1 },
    leaf: { type: 'needle', shape: 'chir', color: '#5a7a34', size: 0.3, perBud: 8, colorVar: 0.15, leafAge: 3, droop: 0.2, lightNeed: 0.1 },
  }),
  eucalyptus: sp('eucalyptus', 'Eucalyptus (Nilgiri)', {
    internode: 0.5, apical: 0.66, branchAngle: 35, lightSeek: 0.3, gravitropism: 0.15, noise: 0.18, crownShade: 0.08,
    shed: 0.2, lateralChance: 1, flare: 0.4, buttress: 0.2, stepsAt100: 40,
    bark: { style: 'eucalyptus', tint: '#ffffff', scale: 1.2, depth: 0.5 },
    leaf: { shape: 'eucalyptus', color: '#6a8460', size: 0.16, perBud: 10, colorVar: 0.15, droop: 1.0 },
  }),
  babool: sp('babool', 'Babool', {
    internode: 0.38, apical: 0.4, branchAngle: 45, lightSeek: 0.35, gravitropism: 0.1, plagio: 0.3, noise: 0.3,
    shed: 0.25, stepsAt100: 26,
    bark: { style: 'acacia', tint: '#6a5a4a', scale: 0.9, depth: 1.3 },
    leaf: { shape: 'babool', color: '#4a6a2a', size: 0.1, perBud: 7, colorVar: 0.15, flowers: '#f0c818', flowerAmount: 0.3 },
    fruit: { color: '#6a7a4a', color2: '#8a8a5a', size: 0.02, shape: 'pod', length: 7, chance: 0.05, cluster: 2, hang: 0.08 },
  }),
  khejri: sp('khejri', 'Khejri', {
    internode: 0.36, apical: 0.45, branchAngle: 50, lightSeek: 0.3, gravitropism: 0.08, droop: 0.2, noise: 0.3,
    shed: 0.25, stepsAt100: 28,
    bark: { style: 'oak', tint: '#9a8a78', scale: 0.9, depth: 1.1 },
    leaf: { shape: 'khejri', color: '#6a8048', size: 0.1, perBud: 6, colorVar: 0.15, droop: 0.4 },
    fruit: { color: '#8a7a4a', color2: '#a08a50', size: 0.015, shape: 'pod', length: 10, chance: 0.05, cluster: 2, hang: 0.08 },
  }),
  mahua: sp('mahua', 'Mahua', {
    internode: 0.4, apical: 0.48, branchAngle: 48, lightSeek: 0.3, gravitropism: 0.08, noise: 0.2, shed: 0.12,
    flare: 0.6, buttress: 0.4, stepsAt100: 36,
    bark: { style: 'oak', tint: '#6a5a50', scale: 1.0, depth: 1.2 },
    leaf: { shape: 'mahua', color: '#3e6a24', size: 0.14, perBud: 7, colorVar: 0.2 },
  }),
  shisham: sp('shisham', 'Shisham (Indian rosewood)', {
    internode: 0.4, apical: 0.5, branchAngle: 48, lightSeek: 0.3, gravitropism: 0.08, noise: 0.35, twist: 0.3,
    shed: 0.2, stepsAt100: 32,
    bark: { style: 'oak', tint: '#8a8070', scale: 0.9, depth: 1.2 },
    leaf: { shape: 'shisham', color: '#4a7a2c', size: 0.12, perBud: 6, colorVar: 0.2 },
    fruit: { color: '#a8a070', color2: '#8a8458', size: 0.02, shape: 'pod', length: 4, chance: 0.06, cluster: 3, hang: 0.08 },
  }),
  casuarina: sp('casuarina', 'Casuarina (Saru)', {
    internode: 0.38, apical: 0.78, branchAngle: 45, lightSeek: 0.2, gravitropism: 0.2, droop: 0.2, crownShade: 0,
    shadeDensity: 0.06, vigor: 3.5, lateralChance: 1, shed: 0.04, branchLength: 0.65, noise: 0.1, stepsAt100: 34,
    bark: { style: 'maple', tint: '#7a6a5a', scale: 0.8, depth: 1.0 },
    leaf: { type: 'needle', shape: 'casuarina', color: '#4e6a3a', size: 0.22, perBud: 6, colorVar: 0.12, droop: 0.5, leafAge: 4, lightNeed: 0.05 },
  }),
  jacaranda: sp('jacaranda', 'Jacaranda', {
    internode: 0.4, apical: 0.45, branchAngle: 45, lightSeek: 0.32, gravitropism: 0.1, plagio: 0.2, noise: 0.22,
    shed: 0.2, stepsAt100: 30,
    bark: { style: 'beech', tint: '#8a8274', scale: 0.9, depth: 0.8 },
    leaf: { shape: 'jacaranda', color: '#4a7a2c', size: 0.13, perBud: 6, colorVar: 0.18, flowers: '#8a6ad8', flowerAmount: 0.55 },
  }),
  frangipani: sp('frangipani', 'Champa (Frangipani)', {
    internode: 0.35, apical: 0.4, lateralChance: 0.7, branchAngle: 40, lightSeek: 0.3, gravitropism: 0.15,
    noise: 0.15, maxShoot: 2, thickness: 1.4, tipRadius: 0.012, shed: 0.08, budLife: 6, flare: 0.3, stepsAt100: 18,
    bark: { style: 'beech', tint: '#a09a8c', scale: 0.7, depth: 0.6 },
    leaf: { shape: 'frangipani', color: '#2f6a22', size: 0.2, perBud: 4, colorVar: 0.15, flowers: '#fbf6ea', flowerAmount: 0.4 },
  }),
  guava: sp('guava', 'Guava (Amrood)', {
    internode: 0.3, apical: 0.45, phyllotaxis: 'opposite', lateralChance: 0.6, branchAngle: 50, lightSeek: 0.3,
    gravitropism: 0.08, noise: 0.3, shed: 0.18, stepsAt100: 22,
    bark: { style: 'guava', tint: '#ffffff', scale: 0.8, depth: 0.5 },
    leaf: { shape: 'guava', color: '#5a8a32', size: 0.1, perBud: 6, colorVar: 0.2 },
    fruit: { color: '#a8c050', color2: '#d8d070', size: 0.06, shape: 'round', chance: 0.06, cluster: 2, hang: 0.08 },
  }),
  litchi: sp('litchi', 'Litchi', {
    internode: 0.36, apical: 0.45, branchAngle: 50, lightSeek: 0.3, gravitropism: 0.08, plagio: 0.1, noise: 0.2,
    shed: 0.1, stepsAt100: 28,
    bark: { style: 'maple', tint: '#7a6a5a', scale: 0.9, depth: 0.8 },
    leaf: { shape: 'litchi', color: '#2a5a1c', size: 0.14, perBud: 7, colorVar: 0.18 },
    fruit: { color: '#c8283a', color2: '#e05a4a', size: 0.03, shape: 'round', chance: 0.15, cluster: 8, hang: 0.15 },
  }),
  cashew: sp('cashew', 'Cashew (Kaju)', {
    internode: 0.38, apical: 0.38, branchAngle: 60, lightSeek: 0.3, gravitropism: 0.02, plagio: 0.35, noise: 0.3,
    shed: 0.18, stepsAt100: 24,
    bark: { style: 'oak', tint: '#7a6a58', scale: 0.9, depth: 1.0 },
    leaf: { shape: 'cashew', color: '#3a6a24', size: 0.13, perBud: 6, colorVar: 0.2 },
    fruit: { color: '#e8a020', color2: '#d84020', size: 0.06, shape: 'ovoid', chance: 0.06, cluster: 2, hang: 0.1 },
  }),
  saraca: sp('saraca', 'Ashoka (Saraca asoca)', {
    internode: 0.34, apical: 0.5, branchAngle: 50, lightSeek: 0.3, gravitropism: 0.08, droop: 0.2, noise: 0.2,
    shed: 0.14, stepsAt100: 26,
    bark: { style: 'maple', tint: '#5a4a40', scale: 0.8, depth: 0.9 },
    leaf: { shape: 'saraca', color: '#2a5a1c', size: 0.16, perBud: 5, colorVar: 0.2, droop: 0.9, flowers: '#f2742a', flowerAmount: 0.35 },
  }),
  rhododendron: sp('rhododendron', 'Rhododendron (Buransh)', {
    internode: 0.3, apical: 0.42, branchAngle: 45, lightSeek: 0.3, gravitropism: 0.08, noise: 0.35, twist: 0.4,
    shed: 0.18, stepsAt100: 26,
    bark: { style: 'olive', tint: '#8a6a5a', scale: 0.8, depth: 1.0 },
    leaf: { shape: 'rhodo', color: '#2e5222', size: 0.12, perBud: 6, colorVar: 0.15, flowers: '#d81c34', flowerAmount: 0.45 },
  }),
  hoak: sp('hoak', 'Himalayan oak (Banj)', {
    internode: 0.42, apical: 0.5, branchAngle: 52, lightSeek: 0.32, gravitropism: 0.05, plagio: 0.08, noise: 0.3,
    irregularity: 0.35, shed: 0.22, flare: 0.7, buttress: 0.45, stepsAt100: 36,
    bark: { style: 'oak', tint: '#9a948a', scale: 1.0, depth: 1.2 },
    leaf: { shape: 'hoak', color: '#5a7050', size: 0.1, perBud: 6, colorVar: 0.2 },
  }),
  rubber: sp('rubber', 'Rubber tree', {
    internode: 0.45, apical: 0.62, branchAngle: 45, lightSeek: 0.28, gravitropism: 0.1, noise: 0.16, crownShade: 0.025,
    shed: 0.1, stepsAt100: 36,
    bark: { style: 'beech', tint: '#b8b2a4', scale: 1.0, depth: 0.6 },
    leaf: { shape: 'rubber', color: '#3a6a26', size: 0.15, perBud: 5, colorVar: 0.2 },
  }),
  tea: sp('tea', 'Tea bush (pruned)', {
    internode: 0.08, apical: 0.46, phyllotaxis: 'opposite', lateralChance: 0.7, branchAngle: 55, lightSeek: 0.3, gravitropism: 0.12, plagio: 0.1, noise: 0.25,
    maxShoot: 2, tipRadius: 0.003, flare: 0, buttress: 0, pruneHeight: 0.94, shed: 0.08, budLife: 4,
    shadeDensity: 0.075, crownShade: 0.03, matureAge: 12, stepsAt100: 10,
    bark: { style: 'maple', tint: '#7a6a5a', scale: 0.4, depth: 0.7 },
    leaf: { shape: 'tea', color: '#2a5a1c', size: 0.037, perBud: 5, colorVar: 0.2, leafAge: 5, lightNeed: 0.06 },
  }),
  coffee: sp('coffee', 'Coffee shrub', {
    internode: 0.123, apical: 0.55, phyllotaxis: 'opposite', lateralChance: 0.49, branchAngle: 78, droop: 0.025,
    lightSeek: 0.1, branchLength: 0.65, plagio: 0.21, shadeDensity: 0.05, crownShade: 0.004, shed: 0.01,
    gravitropism: 0.08, noise: 0.12, tipRadius: 0.003, flare: 0, budLife: 7, matureAge: 12, stepsAt100: 9,
    bark: { style: 'maple', tint: '#8a7a6a', scale: 0.4, depth: 0.7 },
    leaf: { shape: 'coffee', color: '#1f4a16', size: 0.064, perBud: 4, colorVar: 0.15, leafAge: 7, lightNeed: 0.06 },
    fruit: { color: '#c01c1c', color2: '#8a1a1a', size: 0.015, shape: 'round', chance: 0.06, cluster: 5, hang: 0.02 },
  }),
  mangrove: sp('mangrove', 'Mangrove (stilt roots)', {
    internode: 0.34, apical: 0.45, branchAngle: 50, lightSeek: 0.3, gravitropism: 0.08, noise: 0.24, shed: 0.18,
    flare: 0, buttress: 0, stiltRoots: 14, stepsAt100: 24,
    bark: { style: 'beech', tint: '#8a8274', scale: 0.8, depth: 0.8 },
    leaf: { shape: 'mangrove', color: '#2f5a20', size: 0.11, perBud: 6, colorVar: 0.18 },
  }),
  // ── avenue trees of South India ──
  raintree: sp('raintree', 'Rain tree (Samanea saman)', {
    // a vast, flat-topped umbrella much wider than tall on a short trunk
    pipeExp: 2.1, internode: 0.52, apical: 0.42, branchAngle: 52, lightSeek: 0.4, gravitropism: 0.11, plagio: 0.38, noise: 0.24,
    irregularity: 0.3, shed: 0.2, flare: 1.0, buttress: 0.7, thickness: 1.3, stepsAt100: 42,
    leaf: { shape: 'raintree', color: '#355f22', size: 0.15, perBud: 7, colorVar: 0.16, droop: 0.15, flowers: '#e86a9a', flowerAmount: 0.25 },
    fruit: { color: '#2a1a12', color2: '#3e2a1c', size: 0.022, shape: 'pod', length: 8, chance: 0.03, cluster: 2, hang: 0.12 },
  }),
  pungam: sp('pungam', 'Pungam (Pongamia)', {
    // short trunk, low dense crown of arching, drooping branches
    pipeExp: 2.07, internode: 0.36, apical: 0.46, branchAngle: 48, lightSeek: 0.3, gravitropism: 0.1, droop: 0.2, plagio: 0.2, noise: 0.22,
    shed: 0.16, flare: 0.6, buttress: 0.3, stepsAt100: 32,
    leaf: { shape: 'pungam', color: '#2f5c1c', size: 0.16, perBud: 6, colorVar: 0.22, droop: 0.5, leafAge: 2, flowers: '#d8b0d8', flowerAmount: 0.18 },
    fruit: { color: '#8a7a52', color2: '#6e5e3e', size: 0.03, shape: 'pod', length: 2.2, chance: 0.06, cluster: 3, hang: 0.15 },
  }),
  badam: sp('badam', 'Indian almond (Badam, Terminalia catappa)', {
    // pagoda form: tiers of horizontal branches in whorls up a straight leader
    internode: 0.4, apical: 0.74, phyllotaxis: 'whorl', whorlCount: 5, whorlEvery: 4, branchAngle: 82, plagio: 0.55,
    branchLength: 0.6, lightSeek: 0.18, gravitropism: 0.08, crownShade: 0.08, shed: 0.18, noise: 0.12,
    flare: 0.6, buttress: 0.4, stepsAt100: 36,
    leaf: { shape: 'badam', color: '#2e5a1c', size: 0.2, perBud: 5, colorVar: 0.3, leafAge: 2 },
    fruit: { color: '#6a8a2a', color2: '#b0502a', size: 0.05, shape: 'ovoid', chance: 0.025, cluster: 2, hang: 0.12 },
  }),
  copperpod: sp('copperpod', 'Copper pod (Peltophorum)', {
    // broad, open umbrella; upright yellow flower spikes, rust-red pods
    internode: 0.46, apical: 0.46, branchAngle: 48, lightSeek: 0.38, gravitropism: 0.14, plagio: 0.3, noise: 0.22,
    shed: 0.22, flare: 0.6, buttress: 0.4, stepsAt100: 36,
    leaf: { shape: 'copperpod', color: '#2f5a1e', size: 0.14, perBud: 7, colorVar: 0.16, droop: 0.12, flowers: '#f2c418', flowerAmount: 0.45 },
    fruit: { color: '#8a3418', color2: '#a8502a', size: 0.03, shape: 'pod', length: 3.5, chance: 0.06, cluster: 4, hang: 0.12 },
  }),
  date: sp('date', 'Date palm (Khajur)', {
    form: 'palm', palmHeight: 16, palmGrowth: 0.3, palmCurve: 0.2, palmRadius: 0.2, lean: 5,
    flare: 0.4, buttress: 0.1, stepsAt100: 30,
    bark: { style: 'date', tint: '#ffffff', scale: 0.7, depth: 1.2 },
    leaf: { type: 'frond', shape: 'palm', color: '#5a7a4a', size: 3.6, perBud: 30, colorVar: 0.12, droop: 0.35 },
    fruit: { color: '#d07a20', color2: '#a04a1a', size: 0.03, shape: 'ovoid', chance: 1, cluster: 60, hang: 0 },
  }),
  areca: sp('areca', 'Areca nut palm (Supari)', {
    form: 'palm', palmHeight: 15, palmGrowth: 0.55, palmCurve: 0.05, palmRadius: 0.08, lean: 2,
    flare: 0.2, buttress: 0, stepsAt100: 30,
    bark: { style: 'areca', tint: '#ffffff', scale: 0.5, depth: 0.8 },
    leaf: { type: 'frond', shape: 'palm', color: '#4f7a26', size: 2.6, perBud: 10, colorVar: 0.15, droop: 0.55 },
    fruit: { color: '#e08a20', color2: '#d8a030', size: 0.045, shape: 'ovoid', chance: 1, cluster: 25, hang: 0 },
  }),
  banana: sp('banana', 'Banana', {
    form: 'palm', palmHeight: 3.2, palmGrowth: 0.8, palmCurve: 0, palmRadius: 0.13, lean: 3,
    flare: 0.1, buttress: 0, stepsAt100: 10,
    bark: { style: 'banana', tint: '#ffffff', scale: 0.5, depth: 0.6 },
    leaf: { type: 'frond', shape: 'banana', color: '#5a8a2a', size: 2.6, perBud: 9, colorVar: 0.15, droop: 0.55 },
    fruit: { layout: 'bunch', color: '#7a9a2a', color2: '#9aa830', size: 0.045, shape: 'pod', length: 4, hands: 6, chance: 1, cluster: 1, hang: 0 },
  }),
  papaya: sp('papaya', 'Papaya', {
    form: 'palm', palmHeight: 4.5, palmGrowth: 0.9, palmCurve: 0.05, palmRadius: 0.1, lean: 2,
    flare: 0.2, buttress: 0, stepsAt100: 10,
    bark: { style: 'papaya', tint: '#ffffff', scale: 0.5, depth: 0.8 },
    leaf: { type: 'frond', shape: 'papaya', color: '#4a7a22', size: 1.6, perBud: 22, colorVar: 0.15, droop: 0.4 },
    fruit: { color: '#5a8a2a', color2: '#e0a020', size: 0.16, shape: 'ovoid', chance: 1, cluster: 10, hang: 0 },
  }),
};

export const SPECIES_LIST = Object.keys(SPECIES);

export function speciesDefaults(name) {
  return structuredClone(SPECIES[name]);
}

// Trunk review (Dec 2026): slender species read as poles at 60 years
// (height ≈ 70–90 × diameter). Extra stem thickening brings them nearer
// measured height:diameter ratios (≈ 35–55 for forest-grown trees).
const STEM = {
  pine: 1.45, chir: 1.65, spruce: 1.4, deodar: 1.4, cypress: 1.35, poplar: 1.55,
  eucalyptus: 1.7, casuarina: 1.4, moringa: 1.6, semal: 1.6, kapok: 1.3, badam: 1.2,
  birch: 1.25, kadam: 1.3, rubber: 1.3, teak: 1.4, sal: 1.2, ashoka: 1.25, jackfruit: 1.2,
};
for (const [k, v] of Object.entries(STEM)) if (SPECIES[k]) SPECIES[k].stem = v;

// Clear bole (fraction of height kept free of limbs). Timber trees grown in
// stands self-prune; without it teak, sal and rubber grew as low brooms of
// long whips from the ground up.
const BOLE = {
  teak: 0.36, sal: 0.3, rubber: 0.25, kadam: 0.22, eucalyptus: 0.35, semal: 0.3, kapok: 0.3,
  jamun: 0.12, arjuna: 0.1, mahua: 0.1, jackfruit: 0.14, poplar: 0.15, birch: 0.12, beech: 0.12,
  ashoka: 0.1, shisham: 0.12, chir: 0.25, pine: 0.2, casuarina: 0.1, raintree: 0.08, badam: 0.1, copperpod: 0.1,
};
for (const [k, v] of Object.entries(BOLE)) if (SPECIES[k]) SPECIES[k].clearBole = v;

// Bark review (Dec 2026): species with their own bark recipe in textures.js
// (BARK_RECIPES) use it instead of a tinted temperate style.
import { BARK_RECIPES } from './textures.js';
for (const k of Object.keys(BARK_RECIPES)) {
  const sp = SPECIES[k];
  if (!sp) continue;
  sp.bark = { ...sp.bark, style: k, tint: '#ffffff', depth: +(BARK_RECIPES[k].depth * 2.0).toFixed(2) };
}

// Retain progressively sparser sprays on older, partially shaded shoots.
// Keep open-grown umbrella crowns and strongly tiered species distinct.
const crownProfiles = [
  // leafy seasons, minimum light, species
  [3, 0.15, ['oak', 'peepal', 'amla', 'sandalwood', 'shisham', 'banyan', 'arjuna', 'palash', 'sal', 'mangrove']],
  [4, 0.10, ['beech', 'ficus', 'mahua', 'saraca', 'guava', 'litchi', 'hoak', 'mango', 'tamarind', 'cherry']],
  [5, 0.07, ['jamun', 'neem', 'jackfruit', 'bael', 'birch', 'maple', 'amaltas', 'rubber', 'willow']],
  [6, 0.06, ['pine', 'chir', 'casuarina']],
];
for (const [leafAge, lightNeed, names] of crownProfiles) {
  for (const name of names) {
    const leaf = SPECIES[name].leaf;
    Object.assign(leaf, { fullSprayAge: leaf.leafAge, leafAge, lightNeed });
  }
}

// Open-grown profiles. Preserve a clear bole while keeping productive lateral
// shoots below the sunlit top. Delay thinning only on fine, older twigs.
function crown(name, growth, leaf) {
  const p = SPECIES[name];
  Object.assign(p, growth);
  Object.assign(p.leaf, {fullSprayAge:p.leaf.fullSprayAge ?? p.leaf.leafAge}, leaf);
}
crown('eucalyptus', {apical:.59, branchAngle:51, crownShade:.042, shed:.105, clearBole:.29, budLife:5, branchLength:.86},
  {leafAge:5, lightNeed:.09, size:.18});
crown('kapok', {apical:.61, plagio:.14, branchAngle:52, crownShade:.09, shed:.17, branchLength:.87, noise:.22},
  {leafAge:5, lightNeed:.12, size:.15});
crown('semal', {whorlEvery:3, whorlCount:4, apical:.65, branchAngle:63, plagio:.12, branchLength:.87, noise:.19},
  {leafAge:5, lightNeed:.1, size:.19, perBud:7, flowerAmount:.33});
crown('maple', {branchAngle:53, crownShade:.048, shed:.12, lightSeek:.23, branchLength:.86},
  {leafAge:7, density:1.22, size:.15});
crown('ashoka', {droop:.48, branchLength:.54},
  {leafAge:6, density:1.16, droop:.78});
crown('tea', {},
  {leafAge:7, size:.048, perBud:7});
for (const name of ['jackfruit','jamun','rubber','bael','sandalwood','amaltas']) {
  const p = SPECIES[name];
  crown(name, {crownShade:p.crownShade*.7, shed:p.shed*.76},
    {leafAge:Math.min(8,p.leaf.leafAge+2), lightNeed:.06, density:1.22});
}
crown('guava', {}, {leafAge:7, density:1.2});
crown('casuarina', {}, {leafAge:7, density:1.3});
crown('poplar', {}, {leafAge:6, lightNeed:.08, density:1.18});
crown('banana', {palmHeight:2.85, palmRadius:.16}, {perBud:13, size:2.85, droop:.62});
crown('fern', {}, {perBud:19, droop:.84});
crown('palmyra', {}, {size:3.1, perBud:32});
crown('coconut', {}, {size:5.1, perBud:30});
crown('date', {}, {size:4.3});
