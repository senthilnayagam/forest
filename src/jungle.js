// Jungle: a layered tropical forest built from several grown tree variants.
// Every variant gets its own LODs, impostor and wind height, and is drawn
// instanced — each instance picks its LOD by distance every frame.
import { addFlowers, flowerMaterial } from './flowers.js';
import { cinematicLeaves } from './cinematic-leaves.js';
import { understory } from './woodland.js';
import { surface, barkWeight } from './surfaces.js';
import * as THREE from 'three';
import { speciesDefaults } from './species.js';
import { meshTree, detailFromQuality, qualityForTarget } from './mesher.js';
import { fruitSkin, barkTextures, leafAtlas } from './textures.js';
import { patchWind, windDepthMaterial, windUniforms } from './wind.js';
import { impostorMaterial, impostorGeometry } from './impostor.js';
import { makeRng } from './rng.js';

const deepMerge = (a, b) => {
  for (const k of Object.keys(b || {})) {
    if (b[k] && typeof b[k] === 'object' && !Array.isArray(b[k])) a[k] = deepMerge(a[k] || {}, b[k]);
    else a[k] = b[k];
  }
  return a;
};

export const JUNGLE_VARIANTS = [
  { key: 'kapok-a', label: 'Kapok', sp: 'kapok', age: 95, seed: 11, layer: 'emergent' },
  { key: 'kapok-b', label: 'Kapok', sp: 'kapok', age: 80, seed: 23, layer: 'emergent' },
  { key: 'ficus-a', label: 'Fig', sp: 'ficus', age: 70, seed: 5, layer: 'canopy' },
  { key: 'ficus-b', label: 'Fig', sp: 'ficus', age: 55, seed: 42, layer: 'canopy' },
  { key: 'raintree', label: 'Rain tree', sp: 'raintree', age: 70, seed: 8, layer: 'canopy' },
  { key: 'flame', label: 'Flame tree', sp: 'cherry', age: 45, seed: 3, layer: 'canopy', blossom: '#e04a1c', over: { leaf: { color: '#3a6420', flowerAmount:.075 } } },
  { key: 'palm-a', label: 'Palm', sp: 'palm', age: 55, seed: 4, layer: 'palm' },
  { key: 'palm-b', label: 'Palm', sp: 'palm', age: 40, seed: 9, layer: 'palm' },
  { key: 'palm-c', label: 'Palm', sp: 'palm', age: 25, seed: 15, layer: 'palm' },
  { key: 'young-ficus', label: 'Fig sapling', sp: 'ficus', age: 10, seed: 77, layer: 'under' },
  { key: 'young-kapok', label: 'Kapok sapling', sp: 'kapok', age: 12, seed: 31, layer: 'under' },
  { key: 'young-palm', label: 'Young palm', sp: 'palm', age: 12, seed: 51, layer: 'under' },
  { key: 'fern-a', label: 'Fern', sp: 'fern', age: 10, seed: 2, layer: 'fern' },
  { key: 'fern-b', label: 'Fern', sp: 'fern', age: 10, seed: 6, layer: 'fern', over: { leaf: { size: 0.8, color: '#4a7a2a' } } },
];

// A mixed Indian forest: sal/teak/peepal/arjuna/tamarind giants, a canopy of
// mango, jamun, neem, kadam, flowering gulmohar & palash, bael and ashoka,
// coconut & palmyra palms, bamboo clumps, and curry/amla/moringa/sandalwood below.
export const INDIAN_VARIANTS = [
  { key: 'sal', label: 'Sal', sp: 'sal', age: 80, seed: 3, layer: 'emergent' },
  { key: 'teak', label: 'Teak', sp: 'teak', age: 60, seed: 12, layer: 'emergent' },
  { key: 'peepal', label: 'Peepal', sp: 'peepal', age: 90, seed: 7, layer: 'emergent' },
  { key: 'arjuna', label: 'Arjuna', sp: 'arjuna', age: 70, seed: 21, layer: 'emergent' },
  { key: 'tamarind', label: 'Tamarind', sp: 'tamarind', age: 80, seed: 5, layer: 'emergent' },
  { key: 'mango-a', label: 'Mango', sp: 'mango', age: 55, seed: 9, layer: 'canopy' },
  { key: 'mango-b', label: 'Mango', sp: 'mango', age: 35, seed: 31, layer: 'canopy' },
  { key: 'jamun', label: 'Jamun', sp: 'jamun', age: 50, seed: 4, layer: 'canopy' },
  { key: 'neem', label: 'Neem', sp: 'neem', age: 50, seed: 8, layer: 'canopy' },
  { key: 'kadam', label: 'Kadam', sp: 'kadam', age: 45, seed: 2, layer: 'canopy' },
  { key: 'gulmohar', label: 'Gulmohar', sp: 'gulmohar', age: 40, seed: 6, layer: 'canopy' },
  { key: 'palash', label: 'Palash', sp: 'palash', age: 40, seed: 14, layer: 'canopy' },
  { key: 'bael', label: 'Bael', sp: 'bael', age: 40, seed: 17, layer: 'canopy' },
  { key: 'ashoka', label: 'Ashoka', sp: 'ashoka', age: 40, seed: 3, layer: 'canopy' },
  { key: 'coconut-a', label: 'Coconut', sp: 'coconut', age: 50, seed: 4, layer: 'palm' },
  { key: 'coconut-b', label: 'Coconut', sp: 'coconut', age: 30, seed: 19, layer: 'palm' },
  { key: 'palmyra', label: 'Palmyra', sp: 'palmyra', age: 60, seed: 8, layer: 'palm' },
  { key: 'bamboo-a', label: 'Bamboo', sp: 'bamboo', age: 20, seed: 5, layer: 'bamboo' },
  { key: 'bamboo-b', label: 'Bamboo', sp: 'bamboo', age: 12, seed: 23, layer: 'bamboo' },
  { key: 'curry', label: 'Curry tree', sp: 'curry', age: 15, seed: 7, layer: 'under' },
  { key: 'amla', label: 'Amla', sp: 'amla', age: 25, seed: 11, layer: 'under' },
  { key: 'moringa', label: 'Moringa', sp: 'moringa', age: 12, seed: 13, layer: 'under' },
  { key: 'sandalwood', label: 'Sandalwood', sp: 'sandalwood', age: 25, seed: 15, layer: 'under' },
  { key: 'banyan', label: 'Banyan', sp: 'banyan', age: 90, seed: 4, layer: 'emergent' },
  { key: 'semal', label: 'Semal', sp: 'semal', age: 70, seed: 6, layer: 'emergent' },
  { key: 'jackfruit', label: 'Jackfruit', sp: 'jackfruit', age: 50, seed: 3, layer: 'canopy' },
  { key: 'amaltas', label: 'Amaltas', sp: 'amaltas', age: 40, seed: 9, layer: 'canopy' },
  { key: 'mahua', label: 'Mahua', sp: 'mahua', age: 50, seed: 5, layer: 'canopy' },
  { key: 'pungam', label: 'Pungam', sp: 'pungam', age: 40, seed: 6, layer: 'canopy' },
  { key: 'copperpod', label: 'Copper pod', sp: 'copperpod', age: 45, seed: 10, layer: 'canopy' },
  { key: 'banana', label: 'Banana', sp: 'banana', age: 6, seed: 8, layer: 'under' },
  { key: 'fern-i', label: 'Fern', sp: 'fern', age: 10, seed: 2, layer: 'fern', over: { leaf: { size: 0.9, color: '#4a7a2a' } } },
];
// Himalayan hill forest: deodar & chir pine over banj oak and rhododendron.
export const HIMALAYAN_VARIANTS = [
  { key: 'deodar-a', label: 'Deodar', sp: 'deodar', age: 90, seed: 3, layer: 'emergent' },
  { key: 'chir-a', label: 'Chir pine', sp: 'chir', age: 80, seed: 5, layer: 'emergent' },
  { key: 'deodar-b', label: 'Deodar', sp: 'deodar', age: 55, seed: 11, layer: 'canopy' },
  { key: 'chir-b', label: 'Chir pine', sp: 'chir', age: 50, seed: 7, layer: 'canopy' },
  { key: 'hoak-a', label: 'Banj oak', sp: 'hoak', age: 60, seed: 2, layer: 'canopy' },
  { key: 'hoak-b', label: 'Banj oak', sp: 'hoak', age: 40, seed: 9, layer: 'canopy' },
  { key: 'rhodo-a', label: 'Rhododendron', sp: 'rhododendron', age: 40, seed: 4, layer: 'under' },
  { key: 'rhodo-b', label: 'Rhododendron', sp: 'rhododendron', age: 25, seed: 13, layer: 'under' },
  { key: 'deodar-y', label: 'Young deodar', sp: 'deodar', age: 12, seed: 21, layer: 'under' },
  { key: 'fern-h', label: 'Fern', sp: 'fern', age: 10, seed: 6, layer: 'fern', over: { leaf: { size: 0.8, color: '#4a6a2a' } } },
];
// Coastal Kerala / Konkan: coconut & areca, jackfruit, mango, cashew, rubber,
// casuarina, banana & papaya in the garden layer, coffee, bamboo, mangroves.
export const COASTAL_VARIANTS = [
  { key: 'coconut-a', label: 'Coconut', sp: 'coconut', age: 55, seed: 4, layer: 'palm' },
  { key: 'coconut-b', label: 'Coconut', sp: 'coconut', age: 35, seed: 19, layer: 'palm' },
  { key: 'coconut-c', label: 'Coconut', sp: 'coconut', age: 45, seed: 27, layer: 'palm' },
  { key: 'areca', label: 'Areca', sp: 'areca', age: 40, seed: 3, layer: 'palm' },
  { key: 'jackfruit-c', label: 'Jackfruit', sp: 'jackfruit', age: 50, seed: 8, layer: 'canopy' },
  { key: 'mango-c', label: 'Mango', sp: 'mango', age: 45, seed: 12, layer: 'canopy' },
  { key: 'cashew', label: 'Cashew', sp: 'cashew', age: 30, seed: 5, layer: 'canopy' },
  { key: 'rubber', label: 'Rubber', sp: 'rubber', age: 30, seed: 7, layer: 'canopy' },
  { key: 'casuarina', label: 'Casuarina', sp: 'casuarina', age: 35, seed: 2, layer: 'canopy' },
  { key: 'mangrove', label: 'Mangrove', sp: 'mangrove', age: 35, seed: 4, layer: 'canopy' },
  { key: 'badam', label: 'Indian almond', sp: 'badam', age: 40, seed: 3, layer: 'canopy' },
  { key: 'raintree-c', label: 'Rain tree', sp: 'raintree', age: 60, seed: 14, layer: 'canopy' },
  { key: 'banana-a', label: 'Banana', sp: 'banana', age: 6, seed: 3, layer: 'under' },
  { key: 'banana-b', label: 'Banana', sp: 'banana', age: 4, seed: 17, layer: 'under' },
  { key: 'papaya', label: 'Papaya', sp: 'papaya', age: 5, seed: 9, layer: 'under' },
  { key: 'coffee', label: 'Coffee', sp: 'coffee', age: 20, seed: 6, layer: 'under' },
  { key: 'bamboo-c', label: 'Bamboo', sp: 'bamboo', age: 20, seed: 5, layer: 'bamboo' },
  { key: 'fern-c', label: 'Fern', sp: 'fern', age: 10, seed: 2, layer: 'fern' },
];
// Arid Rajasthan / Deccan scrub: khejri, babool, neem, date palm, shisham, palash.
export const ARID_VARIANTS = [
  { key: 'neem-d', label: 'Neem', sp: 'neem', age: 60, seed: 3, layer: 'emergent' },
  { key: 'banyan-d', label: 'Banyan', sp: 'banyan', age: 70, seed: 9, layer: 'emergent' },
  { key: 'khejri-a', label: 'Khejri', sp: 'khejri', age: 50, seed: 4, layer: 'canopy' },
  { key: 'khejri-b', label: 'Khejri', sp: 'khejri', age: 30, seed: 8, layer: 'canopy' },
  { key: 'babool-a', label: 'Babool', sp: 'babool', age: 40, seed: 5, layer: 'canopy' },
  { key: 'babool-b', label: 'Babool', sp: 'babool', age: 25, seed: 12, layer: 'canopy' },
  { key: 'shisham', label: 'Shisham', sp: 'shisham', age: 45, seed: 6, layer: 'canopy' },
  { key: 'palash-d', label: 'Palash', sp: 'palash', age: 35, seed: 7, layer: 'canopy' },
  { key: 'date', label: 'Date palm', sp: 'date', age: 50, seed: 3, layer: 'palm' },
  { key: 'date-b', label: 'Date palm', sp: 'date', age: 30, seed: 11, layer: 'palm' },
  { key: 'babool-y', label: 'Young babool', sp: 'babool', age: 8, seed: 21, layer: 'under' },
];
export const FOREST_TYPES = { rainforest: JUNGLE_VARIANTS, indian: INDIAN_VARIANTS, himalayan: HIMALAYAN_VARIANTS, coastal: COASTAL_VARIANTS, arid: ARID_VARIANTS };
const TYPE_DENSITY = {
  rainforest: {},
  indian: { fern: 0.35, emergent: 1.2, canopy: 0.85 },
  himalayan: { emergent: 3, canopy: 0.9, fern: 0.5, under: 0.6 },
  coastal: { palm: 3.5, canopy: 0.55, under: 0.7, fern: 0.2 },
  arid: { emergent: 0.8, canopy: 0.45, palm: 0.6, under: 0.3 },
};
// ground tint per forest type
export const GROUND_TINT = { rainforest: 0x8a7a5a, indian: 0x9a8a62, himalayan: 0x7a7a5a, coastal: 0xa8a070, arid: 0xd8b888 };

// stems per hectare, spacing kept from bigger trees, clearing radius
const LAYERS = {
  emergent: { density: 5, keep: 7, clear: 22 },
  canopy: { density: 55, keep: 4, clear: 18 },
  palm: { density: 34, keep: 1.8, clear: 15 },
  bamboo: { density: 10, keep: 3.5, clear: 15 },
  under: { density: 150, keep: 1.2, clear: 13 },
  fern: { density: 1700, keep: 0.5, clear: 9 },
};

const LOD_TARGETS = [60000, 18000, 5500, 1500];

export class Jungle {
  constructor({ scene, renderer, baker, env, grow }) {
    Object.assign(this, { scene, renderer, baker, env, grow });
    this.group = new THREE.Group();
    this.group.name = 'jungle';
    this.group.visible = false;
    scene.add(this.group);
    this.variants = [];
    this.sets = [];
    this.stats = { tris: 0, instances: 0, drawn: 0 };
    this.building = false;
  }

  async buildVariants(onProgress, type = 'rainforest') {
    this.building = true;
    this.disposeVariants();
    this.type = type;
    const list = FOREST_TYPES[type] || JUNGLE_VARIANTS;
    try {
      let i = 0;
      for (const def of list) {
        onProgress?.(i++, list.length, def.label);
        await new Promise((r) => setTimeout(r, 0));
        this.variants.push(await this.buildVariant(def));
      }
    } catch (error) {
      this.disposeVariants();
      throw error;
    } finally {
      this.building = false;
    }
    onProgress?.(list.length, list.length, 'done');
  }

  async buildVariant(def) {
    const p = deepMerge(speciesDefaults(def.sp), def.over || {});
    p.showLeaves = true;
    p.leaf.blossom = def.blossom || p.leaf.flowers || null;
    const sk = await this.grow(p, def.age, def.seed);
    const H = Math.max(0.6, sk.height + (p.form === 'palm' ? p.leaf.size * 0.4 : 0));
    const treeH = { value: Math.max(1, sk.height) };
    const bark = barkTextures(p.bark.style, p.bark.tint, p.bark.depth);
    const atlas = leafAtlas(p.leaf, p.leaf.color, p.leaf.blossom);
    const mats = {
      bark: patchWind(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, envMapIntensity: 0.35, map: bark.map, normalMap: bark.normalMap }), { treeH }),
      leaf: patchWind(new THREE.MeshStandardMaterial({ vertexColors: true, alphaTest: 0.5, side: THREE.DoubleSide, roughness: .69, envMapIntensity: .55, map: atlas.map, normalMap:atlas.normalMap }), { leaf: true, treeH }),
      barkDepth: windDepthMaterial(null, treeH),
      leafDepth: windDepthMaterial(atlas.map, treeH),
      flowers: flowerMaterial(treeH),
      fruit: patchWind(new THREE.MeshStandardMaterial({ map:fruitSkin(p.name), vertexColors: true, roughness: 0.5 }), { treeH }),
    };
    surface(mats.bark).value = barkWeight(p);
    const opts = { seed: def.seed, foldLeaves:true, season: 'summer' };
    const lods = [];
    const isFern = def.layer === 'fern';
    const targets = isFern ? [1400, 400] : LOD_TARGETS;
    // yield between pieces of work so a forest can be prepared in the
    // background (screensaver) without long stalls of the running scene
    const breathe = () => new Promise((r) => setTimeout(r, 0));
    const variant = { def, p, sk, H, extent: sk.extent, lods, impostor: null, mats, isFern };
    try {
      for (const t of targets) {
        const reserve = !lods.length && p.leaf.blossom ? 14000 : 0;
        const { q } = qualityForTarget(sk, p, t-reserve, opts);
        const lod = meshTree(sk, p, detailFromQuality(q), opts);
        if (reserve) addFlowers(lod,p,def.seed,reserve);
        lods.push({ ...lod, q });
        await breathe();
      }
      if (isFern) {
        variant.blades = cinematicLeaves(lods[0],p,def.seed);
      } else {
        const g = new THREE.Group();
        const l = lods[1];
        g.add(new THREE.Mesh(l.branches, mats.bark), new THREE.Mesh(l.leaves, mats.leaf));
        if (l.fruit?.attributes.position) g.add(new THREE.Mesh(l.fruit, mats.fruit));
        const w = windUniforms.uWind.value;
        windUniforms.uWind.value = 0;
        try {
          variant.impostor = this.baker.bake(g, { frames: 12, cols: 4, res: 256, height: H * 1.04, radius: Math.max(sk.extent, 0.5) * 1.08 + 0.5 });
        } finally {
          windUniforms.uWind.value = w;
        }
      }
    } catch (error) {
      this.disposeVariant(variant);
      throw error;
    }
    return variant;
  }

  dispose() {
    this.group.removeFromParent();
    this.disposeVariants();
  }

  disposeVariant(v) {
    v.blades?.dispose();
    for (const l of v.lods) { l.branches.dispose(); l.leaves.dispose(); l.fruit?.dispose(); l.flowers?.dispose(); }
    if (v.impostor) { v.impostor.albedo.dispose(); v.impostor.normal.dispose(); }
    for (const m of Object.values(v.mats)) m.dispose();
  }

  disposeVariants() {
    this.clearInstances();
    for (const v of this.variants) this.disposeVariant(v);
    this.variants = [];
  }

  clearInstances() {
    if (this.brush) {
      this.group.remove(this.brush);
      this.brush.geometry.dispose();
      this.brush.material.dispose();
      this.brush.dispose();
      this.brush = null;
    }
    for (const s of this.sets) for (const m of s.meshes) { this.group.remove(m); m.dispose?.(); if (m.userData.ownGeo) { m.geometry.dispose(); m.material.dispose(); } }
    this.sets = [];
  }

  // scatter all layers
  place({ radius = 110, density = 1, seed = 1 } = {}) {
    this.clearInstances();
    this.radius = radius;
    this.walk = new THREE.Vector3(radius * 0.28, 0, -radius * 0.28);
    const {elevation} = this.env.woodland;
    this.walk.y = elevation(this.walk.x,this.walk.z);
    this.brush = understory(elevation,this.walk,this.type==='arid');
    this.group.add(this.brush);
    const rng = makeRng(seed);
    const variation = makeRng(seed+739);
    const trunks = []; // [x, z, keepRadius]
    const byLayer = {};
    for (const v of this.variants) (byLayer[v.def.layer] ||= []).push(v);
    const transforms = new Map(this.variants.map((v) => [v, []]));
    const cellSize = 8;
    const grid = new Map();
    const near = (x, z, r) => {
      const gx = Math.floor(x / cellSize), gz = Math.floor(z / cellSize);
      for (let i = -2; i <= 2; i++)
        for (let j = -2; j <= 2; j++)
          for (const t of grid.get(`${gx + i},${gz + j}`) || []) if (Math.hypot(t[0] - x, t[1] - z) < Math.max(r, t[2])) return true;
      return false;
    };
    for (const layer of ['emergent', 'canopy', 'palm', 'bamboo', 'under', 'fern']) {
      const vs = byLayer[layer];
      if (!vs) continue;
      const L = LAYERS[layer];
      const td = (TYPE_DENSITY[this.type] || {})[layer] ?? 1;
      const n = Math.round((Math.PI * radius * radius / 10000) * L.density * density * td);
      let placed = 0, tries = 0;
      while (placed < n && tries < n * 6) {
        tries++;
        const r = Math.sqrt(rng.next()) * radius, a = rng.next() * Math.PI * 2;
        const x = Math.cos(a) * r, z = Math.sin(a) * r;
        // keep a clearing open at the centre (a little ragged)
        if (Math.hypot(x, z) < L.clear * (0.85 + 0.3 * Math.sin(a * 5 + 1))) continue;
        if (layer !== 'fern' && near(x, z, L.keep)) continue;
        if (layer !== 'fern' && Math.hypot(x - this.walk.x, z - this.walk.z) < 3.5 + L.keep) continue;
        if (layer === 'fern' && near(x, z, 0.6)) continue;
        const v = vs[Math.floor(rng.next() * vs.length)];
        const s = layer === 'fern' ? 0.7 + rng.next() * 0.6 : 0.85 + rng.next() * 0.3;
        const y = elevation(x,z) - (layer==='fern' ? .014 : .055*s);
        const m = new THREE.Matrix4().compose(
          new THREE.Vector3(x, y, z),
          new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rng.next() * Math.PI * 2),
          new THREE.Vector3(s, s, s),
        );
        const warm = variation.signed();
        const tint = new THREE.Color(1+.19*warm,1+.05*warm,1-.14*warm).multiplyScalar(variation.range(.82,1.16));
        transforms.get(v).push({ m, p: new THREE.Vector3(x, y, z), s, tint });
        if (layer !== 'fern') {
          const t = [x, z, L.keep * s];
          const key = `${Math.floor(x / cellSize)},${Math.floor(z / cellSize)}`;
          (grid.get(key) || grid.set(key, []).get(key)).push(t);
          trunks.push(t);
        }
        placed++;
      }
    }
    for (const v of this.variants) {
      const T = transforms.get(v);
      if (!T.length) continue;
      const N = T.length;
      const meshes = [];
      const levels = v.lods.map((lod, k) => {
        const b = new THREE.InstancedMesh(lod.branches, v.mats.bark, N);
        const l = new THREE.InstancedMesh(lod.leaves, v.mats.leaf, N);
        b.castShadow = l.castShadow = k <= 1;
        b.receiveShadow = l.receiveShadow = true;
        b.customDepthMaterial = v.mats.barkDepth;
        l.customDepthMaterial = v.mats.leafDepth;
        b.frustumCulled = l.frustumCulled = false;
        b.count = l.count = 0;
        // per-instance LOD cross-fade value (see FADE_* in wind.js); the
        // geometries belong to this jungle only, so the attribute is safe here
        const fade = new THREE.InstancedBufferAttribute(new Float32Array(N), 1);
        fade.setUsage(THREE.DynamicDrawUsage);
        lod.branches.setAttribute('aFade', fade);
        lod.leaves.setAttribute('aFade', fade);
        meshes.push(b, l);
        let f = null;
        if (lod.fruit?.attributes.position) {
          f = new THREE.InstancedMesh(lod.fruit, v.mats.fruit, N);
          f.castShadow = k <= 1; f.frustumCulled = false; f.count = 0;
          f.customDepthMaterial = v.mats.barkDepth;
          f.receiveShadow = true;
          lod.fruit.setAttribute('aFade', fade);
          meshes.push(f);
        }
        let flowers = null;
        if (lod.flowers) {
          flowers = new THREE.InstancedMesh(lod.flowers,v.mats.flowers,N);
          flowers.customDepthMaterial = v.mats.barkDepth;
          flowers.castShadow = flowers.receiveShadow = true;
          flowers.frustumCulled = false;
          flowers.count = 0;
          meshes.push(flowers);
          lod.flowers.setAttribute("aFade",fade);
        }
        return { b, l, f, flowers, fade, tris: lod.tris };
      });
      let imp = null;
      if (v.impostor) {
        imp = new THREE.InstancedMesh(impostorGeometry(v.impostor), impostorMaterial(v.impostor, this.env.shared), N);
        imp.frustumCulled = false;
        imp.count = 0;
        imp.userData.fade = new THREE.InstancedBufferAttribute(new Float32Array(N), 1);
        imp.userData.fade.setUsage(THREE.DynamicDrawUsage);
        imp.geometry.setAttribute('aFade', imp.userData.fade);
        imp.userData.ownGeo = true;
        meshes.push(imp);
      }
      for (const m of meshes) this.group.add(m);
      let blades = null;
      if (v.blades) {
        blades = new THREE.InstancedMesh(v.blades.geometry,v.blades.material,N);
        blades.frustumCulled = false;
        blades.receiveShadow = true;
        blades.count = 0;
        blades.geometry.setAttribute('aFade',new THREE.InstancedBufferAttribute(new Float32Array(N),1));
        meshes.push(blades);
        this.group.add(blades);
      }
      // Continue the skyline beyond the scatter with multi-angle bakes of
      // this biome's trees. The low ridge hides the bases from below.
      if (imp && ['canopy','emergent'].includes(v.def.layer)) {
        const count = this.type==='arid' ? 55 : 180;
        const ridge = new THREE.InstancedMesh(impostorGeometry(v.impostor),impostorMaterial(v.impostor,this.env.shared),count);
        ridge.geometry.setAttribute('aFade',new THREE.InstancedBufferAttribute(new Float32Array(count),1));
        ridge.userData.ownGeo = true;
        const pivot = new THREE.Object3D();
        for (let i=0;i<count;i++) {
          const angle = variation.next()*2*Math.PI;
          const r = radius+12+variation.next()*120;
          pivot.position.set(r*Math.cos(angle),0,r*Math.sin(angle));
          pivot.rotation.y = variation.next()*2*Math.PI;
          pivot.scale.setScalar(variation.range(.75,1.3));
          pivot.updateMatrix();
          ridge.setMatrixAt(i,pivot.matrix);
        }
        meshes.push(ridge);
        this.group.add(ridge);
      }
      this.sets.push({ v, T, levels, imp, meshes, blades });
    }
    this.stats.instances = this.sets.reduce((a, s) => a + s.T.length, 0);
  }

  update(camera, distScale = 1) {
    if (!this.group.visible) return;
    const cam = camera.position;
    const now = performance.now() / 1000;
    let tris = 0, drawn = 0;
    const perLayer = {};
    camera.updateMatrixWorld();
    const frustum = new THREE.Frustum().setFromProjectionMatrix(
      new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
    const sphere = new THREE.Sphere();
    // LOD changes dissolve over FADE seconds: while a tree is changing level
    // it is drawn at both levels with complementary dither masks (only the
    // few trees mid-switch pay for the double draw). HYST keeps a tree that
    // sits right on a threshold from flickering between levels.
    const FADE = 0.45, HYST = 0.05;
    for (const set of this.sets) {
      const { v, T, levels, imp, blades } = set;
      if (blades) blades.count = 0;
      const H = Math.max(v.H, 2);
      const th = v.isFern ? [16 * distScale, 38 * distScale] : [1.6, 3.5, 7, 13].map((x) => Math.max(x * H, x * 6) * distScale);
      const maxD = v.isFern ? 70 * distScale : Infinity;
      const nL = levels.length;
      const lastK = imp ? nL : nL - 1;
      if (!set.lvl || set.lvl.length !== T.length) {
        set.lvl = new Int8Array(T.length).fill(-2); // -2 unknown, -1 hidden
        set.prev = new Int8Array(T.length).fill(-1);
        set.t0 = new Float32Array(T.length);
      }
      const { lvl, prev, t0 } = set;
      const counts = new Array(nL + 1).fill(0);
      const put = (k, {m,tint}, a) => {
        if (k < 0) return;
        if (k >= nL) {
          const c = counts[nL]++; imp.setMatrixAt(c, m); imp.userData.fade.array[c] = a; return;
        }
        const L = levels[k], c = counts[k]++;
        L.b.setMatrixAt(c, m); L.l.setMatrixAt(c, m); L.f?.setMatrixAt(c, m); L.flowers?.setMatrixAt(c, m);
        L.fade.array[c] = a;
        L.l.setColorAt(c,tint);
      };
      const levelAt = (d) => {
        if (d > maxD) return -1;
        let k = 0;
        while (k < th.length && d > th[k]) k++;
        return Math.min(k, lastK);
      };
      for (let i = 0; i < T.length; i++) {
        const t = T[i];
        const d = t.p.distanceTo(cam) / t.s;
        // Preserve offscreen shadow casters at the two nearest levels.
        if (d > th[1]*1.06 && now-t0[i] >= FADE) {
          sphere.center.copy(t.p);
          sphere.center.y += v.H*t.s*.5;
          sphere.radius = (Math.hypot(v.H*.6,v.extent)+2)*t.s;
          if (!frustum.intersectsSphere(sphere)) continue;
        }
        if (blades && d<6*distScale) {
          const j = blades.count++;
          blades.setMatrixAt(j,t.m);
          blades.geometry.attributes.aFade.array[j] = Math.max(.001,1-THREE.MathUtils.smoothstep(d,3*distScale,6*distScale));
        }
        const cur = lvl[i];
        let k = levelAt(d);
        if (cur >= -1 && k !== cur) {
          // hysteresis: only switch once clearly past the threshold
          const kLo = levelAt(d * (1 - HYST)), kHi = levelAt(d * (1 + HYST));
          const inRange = (x) => (x === -1 ? kHi === -1 || kLo === -1 : (kLo === -1 ? false : x >= kLo) && (kHi === -1 || x <= kHi));
          if (inRange(cur)) k = cur;
        }
        if (cur === -2) { lvl[i] = k; prev[i] = -1; t0[i] = -1e9; }
        else if (k !== cur) { prev[i] = cur; lvl[i] = k; t0[i] = now; }
        const age = now - t0[i];
        if (age < FADE && prev[i] !== lvl[i]) {
          const a = Math.min(0.999, Math.max(0.001, age / FADE));
          put(prev[i], t, 1 - a); // outgoing level keeps its (1 - a) share
          put(lvl[i], t, -a);     // incoming level fills in the rest
        } else {
          put(lvl[i], t, 0);
        }
      }
      if (blades && blades.count) {
        blades.instanceMatrix.needsUpdate = true;
        blades.geometry.attributes.aFade.needsUpdate = true;
        tris += blades.count*blades.geometry.index.count/3;
      }
      levels.forEach((L, k) => {
        if (L.l.instanceColor) L.l.instanceColor.needsUpdate = true;
        L.b.count = L.l.count = counts[k];
        L.b.instanceMatrix.needsUpdate = L.l.instanceMatrix.needsUpdate = true;
        L.fade.needsUpdate = true;
        if (L.f) { L.f.count = counts[k]; L.f.instanceMatrix.needsUpdate = true; }
        if (L.flowers) { L.flowers.count = counts[k]; L.flowers.instanceMatrix.needsUpdate = true; }
        tris += counts[k] * L.tris;
        drawn += counts[k];
      });
      if (imp) {
        imp.count = counts[nL];
        imp.instanceMatrix.needsUpdate = true;
        imp.userData.fade.needsUpdate = true;
        tris += imp.count * 2;
        drawn += imp.count;
      }
      const lay = v.def.layer;
      perLayer[lay] = (perLayer[lay] || 0) + T.length;
    }
    this.stats = { ...this.stats, tris, drawn, perLayer };
  }

  // a point inside the forest for the "walk" camera
  interiorPoint() {
    return this.walk ? this.walk.clone() : new THREE.Vector3(30, 0, -30);
  }
}
