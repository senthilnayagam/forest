import { addFlowers, flowerMaterial, flowerColor, flowerView, hasFlowerModel } from './flowers.js';
import { defaults, effectLabels, finish } from './finish.js';
import { surface, scanned, barkWeight } from './surfaces.js';
import { woodlandTerrain } from './woodland.js';
import { createForestFloor } from './forest-floor.js';
import { fruitView } from './hanging-fruit.js';
import { poseTree, physicsControls, physicsOptions } from './tree-physics.js';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import GUI from 'lil-gui';
import { SPECIES, SPECIES_LIST, speciesDefaults } from './species.js';
import { growTree, seasonsForAge } from './growth.js';
import growthWorkerURL from './growth.worker.js?worker&url';
import { meshTree, detailFromQuality, qualityForTarget } from './mesher.js';
import { fruitSkin, barkTextures, leafAtlas, BARK_RECIPES } from './textures.js';
import { patchWind, windDepthMaterial, windUniforms } from './wind.js';
import { Environment } from './environment.js';
import { ImpostorBaker, impostorMaterial, impostorGeometry, atlasToPNG } from './impostor.js';
import { Forest } from './forest.js';
import { Jungle, JUNGLE_VARIANTS, GROUND_TINT } from './jungle.js';
import { WEATHER } from './environment.js';
import { createDemoUI } from './demo-ui.js';
import { Fields, FARMS } from './fields.js';
import { PLANTS } from './plants.js';
import { createTreeUpdates, exportLevels } from './tree-editor.js';
import { clampExportColors } from './export-colors.js';

// ── renderer / scene ─────────────────────────────────────────
const params = new URLSearchParams(location.search);
// screensaver mode (?saver=1): no interface, a slow playlist of forests and
// farms, capped frame rate and pixel ratio to keep the machine cool
const SAVER = params.get('saver') === '1';
if (SAVER) params.set('ui', '0');
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true, alpha: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, SAVER ? 1 : 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
document.getElementById('app').appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(45, innerWidth / innerHeight, 0.1, 6000);
camera.position.set(18, 7, 22);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.maxPolarAngle = Math.PI * .58;
controls.target.set(0, 6, 0);

const env = new Environment(renderer, scene);
const render = finish(renderer,scene,env);
const fx = defaults(SAVER || matchMedia('(pointer: coarse)').matches);
if (['Low','High','Adaptive'].includes(params.get('quality'))) fx.quality = params.get('quality');
const flatGround = env.ground.geometry;
env.woodland = woodlandTerrain();
const soil = surface(env.ground.material,true);
let specimenFloor;
function updateFloor() {
  const single = state.mode === 'Tree' && !!specimenFloor;
  const wild = state.mode === 'Jungle';
  env.ground.visible = !single;
  env.ground.geometry = wild ? env.woodland.grid : flatGround;
  if (env.ground.material.vertexColors !== wild) {
    env.ground.material.vertexColors = wild;
    env.ground.material.needsUpdate = true;
  }
  soil.value = wild ? .93 : .7;
  if (env.grass) env.grass.visible = !single && state.grass;
  if (specimenFloor) {
    specimenFloor.visible = single;
    specimenFloor.getObjectByName('Grass').visible = state.grass;
  }
}
const baker = new ImpostorBaker(renderer);
const forest = new Forest(scene);

// ── state ────────────────────────────────────────────────────
const state = {
  species: params.get('species') || 'oak',
  seed: +(params.get('seed') || 1234),
  age: +(params.get('age') || 60),
  season: params.get('season') || (params.get('view')==='Flowers' ? 'spring' : 'summer'),
  view: 'Auto LOD',
  wireframe: false,
  lodTargets: [Infinity, 30000, 9000, 2500],
  hours: +(params.get('hours') || 10), azOffset: 0,
  weather: params.get('weather') || 'clear',
  windPreset: params.get('wind') || 'breeze',
  wind: 0.35, gust: 0.35, gustSpeed: 6, windDir: 20,
  dayCycle: params.get('cycle') === '1', cycleSpeed: 1.5,
  // the demo opens on a rainforest canopy flyover; ?species=… or ?mode=Tree opens a single tree
  mode: SAVER ? 'Tree' : ({ garden: 'Garden', farm: 'Farm', tree: 'Tree', jungle: 'Jungle', forest: 'Forest' })[(params.get('mode') || '').toLowerCase()] || params.get('mode') || (params.get('crop') ? 'Farm' : null) || (params.get('forest') === '1' ? 'Forest' : (params.get('species') || params.get('nodetail') ? 'Tree' : 'Jungle')),
  forestType: params.get('ft') || 'rainforest',
  crop: params.get('crop') || 'wheat',
  cropStage: params.get('stage') || 'ripe',
  jungleDensity: +(params.get('jd') || 1), jungleRadius: +(params.get('jr') || 110), jungleLod: 0.8, tour: false,
  grass: params.get('grass') !== '0',
  shadows: true,
  translucency: 0.45,
  exposure: 1.0,
  forestMode: params.get('forest') === '1' || params.get('mode') === 'Forest',
  forestCount: 400, forestRadius: 160, lodScale: 1.0,
  impostorFrames: 16,
};
let P = speciesDefaults(state.species);
P.showLeaves = true;

// ── worker ───────────────────────────────────────────────────
// Growth runs in a worker; if workers aren't available (some embedded web
// views, e.g. inside a screensaver host) it falls back to the main thread.
let worker = null;
let jobId = 0;
const pending = new Map();
async function growHere(p, age, seed) {
  const t0 = performance.now();
  const sk = growTree(p, age, seed);
  sk.ms = performance.now() - t0; // same timing field the worker adds
  return sk;
}
let workerAnswered = false, watchdog = 0;
let workerObjectURL;
function releaseWorkerURL() {
  if (!workerObjectURL) return;
  URL.revokeObjectURL(workerObjectURL);
  workerObjectURL = undefined;
}
function dropWorker(why) {
  if (!worker) return;
  console.warn('growth worker unavailable (' + why + '); growing on the main thread');
  try { worker.terminate(); } catch { /* already gone */ }
  worker = null;
  clearTimeout(watchdog);
  releaseWorkerURL();
  for (const job of pending.values()) growHere(job.p, job.age, job.seed).then(job.resolve, job.reject);
  pending.clear();
}
// Vite bundles the worker and its imports into one script. WebKit's custom
// scheme may not load a worker directly, so start it from those bytes instead.
async function startWorker() {
  const src = new URL(growthWorkerURL, import.meta.url);
  if (location.protocol === 'forest:') {
    const timeout = new AbortController();
    const timer = setTimeout(() => timeout.abort(), 8000);
    try {
      const response = await fetch(src, { signal: timeout.signal });
      if (!response.ok) throw new Error(`Worker script returned HTTP ${response.status}`);
      const code = await response.text();
      workerObjectURL = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
    } finally {
      clearTimeout(timer);
    }
  }
  return new Worker(workerObjectURL ?? src, { type: 'module' });
}
const workerReady = startWorker().then((w) => {
  worker = w;
  worker.onmessage = (e) => {
    workerAnswered = true;
    clearTimeout(watchdog);
    releaseWorkerURL();
    const { id, sk } = e.data;
    const job = pending.get(id);
    pending.delete(id);
    job?.resolve(sk);
  };
  worker.onerror = () => dropWorker('error');
}).catch((e) => {
  releaseWorkerURL();
  console.warn('growth worker could not start; growing on the main thread', e);
});
async function grow(p, age, seed) {
  p = JSON.parse(JSON.stringify(p));
  await workerReady;
  if (!worker) return growHere(p, age, seed);
  return new Promise((resolve, reject) => {
    const id = ++jobId;
    pending.set(id, { resolve, reject, p, age, seed });
    try {
      worker.postMessage({ id, p, age, seed });
    } catch (e) {
      dropWorker(e.message);
      return;
    }
    // until the worker has answered once, give up on it if it stays silent
    if (!workerAnswered && !watchdog) watchdog = setTimeout(() => { if (!workerAnswered) dropWorker('no reply in 8 s'); }, 8000);
  });
}

// ── conditions: wind presets, weather, time of day ──────────
const WIND_PRESETS = {
  calm: { wind: 0.06, gust: 0.15, gustSpeed: 3 },
  breeze: { wind: 0.35, gust: 0.35, gustSpeed: 6 },
  windy: { wind: 0.75, gust: 0.6, gustSpeed: 9 },
  gale: { wind: 1.1, gust: 0.85, gustSpeed: 12 },
  storm: { wind: 1.45, gust: 1.0, gustSpeed: 15 },
};
const WEATHER_WIND = { clear: 'breeze', hazy: 'calm', mist: 'calm', overcast: 'breeze', rain: 'windy', storm: 'storm' };
function applyWind() {
  windUniforms.uWind.value = state.wind;
  windUniforms.uGust.value = state.gust;
  windUniforms.uGustSpeed.value = state.gustSpeed;
  setWindDir();
}
function setWindPreset(name) {
  state.windPreset = name;
  Object.assign(state, WIND_PRESETS[name]);
  applyWind();
  gui?.controllersRecursive().forEach((c) => c.updateDisplay());
}
function applyConditions() {
  env.setConditions({ hours: state.hours, weather: state.weather, azOffset: state.azOffset });
}

// ── jungle ───────────────────────────────────────────────────
let jungle = new Jungle({ scene, renderer, baker, env, grow }); // `let`: the screensaver swaps in a forest it prepared in the background
let jungleProgress = '';
// plants garden and farms
let fieldsProgress = '';
const fields = new Fields({ scene, renderer, env, grow: (p, age, seed) => grow(p, age, seed) });
async function buildFields() {
  const prog = (i, n, label) => { fieldsProgress = i < n ? `${label} (${i + 1}/${n})` : ''; updateStats(); };
  if (state.mode === 'Garden' && fields.kind !== 'garden') await fields.garden(prog);
  if (state.mode === 'Farm' && (fields.kind !== 'farm' || fields.key !== state.crop || fields.stage !== state.cropStage)) {
    await fields.farmScene(state.crop, state.cropStage, prog);
    fields.stage = state.cropStage;
  }
  fieldsProgress = '';
}
async function buildJungle() {
  if (jungle.building) return;
  jungleProgress = 'starting…';
  await jungle.buildVariants((i, n, label) => { jungleProgress = i < n ? `growing ${label} (${i + 1}/${n})` : ''; updateStats(); }, state.forestType);
  jungle.place({ radius: state.jungleRadius, density: state.jungleDensity });
  buildSkirt();
  updateStats();
}
// Distant canopy: a rolling green carpet from just inside the jungle's edge
// to the horizon, so the forest reads as endless from the flyover instead of
// ending in bare ground.
const SKIRT = {
  rainforest: { h: 27, a: '#2f5a24', b: '#5d8a34' }, indian: { h: 17, a: '#46602a', b: '#7c8a3c' },
  himalayan: { h: 22, a: '#24402a', b: '#3f5e34' }, coastal: { h: 15, a: '#3e6428', b: '#6f9a3a' },
};
let skirt = null;
function canopyTexture(cfg) {
  // a tile of overlapping tree crowns: dark gaps, lit tops, varied greens
  const S = 512, cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const g = cv.getContext('2d');
  const ca = new THREE.Color(cfg.a), cb = new THREE.Color(cfg.b);
  g.fillStyle = '#' + ca.clone().multiplyScalar(cfg.gap ?? 0.45).getHexString();
  g.fillRect(0, 0, S, S);
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let n = 0; n < 900; n++) {
    const x = rnd() * S, y = rnd() * S, r = 10 + rnd() * rnd() * 34;
    const c = ca.clone().lerp(cb, rnd()).multiplyScalar(0.75 + rnd() * 0.45);
    for (const [dx, dy] of [[0, 0], [S, 0], [-S, 0], [0, S], [0, -S]]) {
      const gr = g.createRadialGradient(x + dx - r * 0.3, y + dy - r * 0.35, r * 0.1, x + dx, y + dy, r);
      gr.addColorStop(0, '#' + c.clone().multiplyScalar(1.08).getHexString());
      gr.addColorStop(0.7, '#' + c.getHexString());
      gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr;
      g.beginPath(); g.arc(x + dx, y + dy, r, 0, Math.PI * 2); g.fill();
    }
  }
  // leafy speckle so close crowns read as foliage, not smooth blobs
  const img = g.getImageData(0, 0, S, S), d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const k = 0.72 + rnd() * 0.5;
    d[i] *= k; d[i + 1] *= k; d[i + 2] *= k;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
function buildSkirt() {
  if (skirt) { scene.remove(skirt); skirt.geometry.dispose(); skirt.material.map?.dispose(); skirt.material.dispose(); skirt = null; }
  // farms get a low line of village trees beyond the fields
  const farmF = state.mode === 'Farm' ? FARMS[state.crop] : null;
  const cfg = farmF ? { h: 9, a: '#3a5a22', b: '#5e7436', gap: 0.7 } : SKIRT[state.forestType];
  if (!cfg || (state.mode !== 'Jungle' && !farmF)) return;
  const r0 = farmF ? Math.hypot(farmF.W, farmF.D) / 2 + 30 : state.jungleRadius * 0.82;
  const g = new THREE.RingGeometry(r0, 1500, 260, 60);
  g.rotateX(-Math.PI / 2);
  const pos = g.attributes.position, uv = g.attributes.uv, col = [];
  const c = new THREE.Color();
  const n2 = (x, z) => Math.sin(x * 0.051 + Math.sin(z * 0.037) * 2.1) * Math.cos(z * 0.043 - Math.sin(x * 0.029) * 1.7);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i), r = Math.hypot(x, z);
    const roll = n2(x * 0.6, z * 0.6) * 0.7 + n2(x * 1.9 + 13, z * 1.9 - 7) * 0.3;
    // rises out of the ground just inside the real trees' edge
    const rim = THREE.MathUtils.smoothstep(r, r0, r0 + 30);
    pos.setY(i, (cfg.h + roll * 2.5) * rim - 2 * (1 - rim));
    uv.setXY(i, x / 70, z / 70);
    c.setScalar(0.8 + roll * 0.15);
    col.push(c.r, c.g, c.b);
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  skirt = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ map: canopyTexture(cfg), vertexColors: true, side: THREE.DoubleSide }));
  skirt.receiveShadow = false;
  scene.add(skirt);
}

async function setMode(mode) {
  state.mode = mode;
  const isJ = mode === 'Jungle';
  const isP = mode === 'Garden' || mode === 'Farm';
  camera.near = mode === 'Garden' ? .018 : .1;
  camera.updateProjectionMatrix();
  hero.visible = !isJ && !isP;
  fields.group.visible = isP;
  state.forestMode = mode === 'Forest';
  if (!isJ) state.tour = false;
  rebuildForest();
  jungle.group.visible = isJ;
  if (skirt) skirt.visible = isJ || mode === 'Farm';
  if (isJ && jungle.variants.length) buildSkirt();
  env.setGrass(state.grass && mode !== 'Farm' && mode !== 'Tree', isJ ? 20000 : 90000, isJ ? 16 : 42);
  updateFloor();
  env.ground.material.color.set(isJ ? GROUND_TINT[state.forestType] ?? 0x8a7a5a : mode === 'Farm' ? 0xb8a878 : 0xd8d8d8);
  if (isP) {
    await buildFields();
    buildSkirt();
    cameraView(mode === 'Farm' ? 'Over the crop' : (['Hibiscus','Jasmine','Bougainvillea','Oleander','Lantana'].includes(params.get('view')) ? params.get('view') : 'Garden tour'));
  } else if (isJ) {
    // reuse the cached trees only if they belong to the requested forest type
    if (!jungle.variants.length || jungle.type !== state.forestType) {
      if (jungle.variants.length) jungle.disposeVariants();
      await buildJungle();
    }
    cameraView(params.get('view') || 'Canopy flyover');
  } else if (mode === 'Forest') {
    camera.position.set(60, 18, 90); controls.target.set(0, 6, 0);
  } else {
    frameTree();
  }
  updateStats();
}
function cameraView(v) {
  state.cameraView = v;
  state.tour = v === 'Canopy flyover' || v === 'Over the crop' || v === 'Garden tour';
  if (state.mode === 'Farm') {
    const F = FARMS[state.crop], H = PLANTS[state.crop].h;
    if (v === 'Walk the field') { camera.position.set(-F.W / 2 + 2, 1.7, F.D / 2 + 3); controls.target.set(-F.W / 2 + 25, Math.min(H, 1.2), F.D / 2 - 12); }
    else if (v === 'Field edge') { camera.position.set(0, 1.7 + Math.max(0, H - 1.5), F.D / 2 + 4); controls.target.set(0, H * 0.8, 0); }
    else if (v === 'Aerial') { camera.position.set(F.W * 0.6, 45, F.D * 0.9); controls.target.set(0, 0, 0); }
    tourT = 0;
    return;
  }
  if (state.mode === 'Garden') {
    const name = v.toLowerCase();
    const blooms = fields.group.getObjectByName(name+' flowers');
    if (blooms) {
      const shot = flowerView(blooms.userData,{name},env.sunDir,camera);
      controls.target.copy(shot.center).add(blooms.position);
      camera.position.copy(controls.target).addScaledVector(shot.direction,shot.distance);
      controls.update();
    }
    if (v === 'Overview') { camera.position.set(0, 16, 30); controls.target.set(0, 0, 0); }
    tourT = 0;
    return;
  }
  if (v === 'Clearing') { camera.position.set(0, 1.7, 8); controls.target.set(0, 7, -40); }
  else if (v === 'Forest floor') { const p = jungle.interiorPoint(); camera.position.set(p.x, p.y + 1.7, p.z); controls.target.set(p.x - 20, p.y + 4, p.z - 12); }
  else if (v === 'Aerial') { camera.position.set(120, 110, 150); controls.target.set(0, 10, 0); }
  else if (v === 'Canopy flyover') { tourT = 0; }
  else if (v === 'Edge') { camera.position.set(4, 7, 12); controls.target.set(-4, 13, -40); }
}
let tourT = 0;

// ── materials ────────────────────────────────────────────────
const mats = {
  flowers: flowerMaterial(),
  bark: patchWind(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0, envMapIntensity: 0.35 })),
  leaf: patchWind(new THREE.MeshStandardMaterial({ vertexColors: true, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.69, metalness: 0, envMapIntensity: 0.45 }), { leaf: true }),
  barkDepth: windDepthMaterial(null),
  leafDepth: null,
  fruit: patchWind(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0 })),
};
const barkDetail = surface(mats.bark);
function seasonLeafColor() {
  const c = new THREE.Color(P.leaf.color);
  if (state.season === 'spring' && P.leaf.type === 'broad') c.lerp(new THREE.Color('#a8c84a'), 0.35);
  if (state.season === 'autumn' && P.leaf.type === 'broad') c.set('#d29a3a');
  return '#' + c.getHexString();
}
function specimenBloom() {
  // The generator and CLI retain ornamental flowers through autumn.
  return flowerColor(P,state.season==='autumn' ? 'summer' : state.season,P.showFlowers);
}
function updateTextures() {
  const bark = barkTextures(P.bark.style, P.bark.tint, P.bark.depth);
  barkDetail.value = barkWeight(P);
  mats.bark.map = bark.map;
  mats.bark.normalMap = bark.normalMap;
  mats.bark.normalScale.set(1, 1).multiplyScalar(Math.max(0.2, P.bark.depth));
  mats.bark.needsUpdate = true;
  const blossom = specimenBloom();
  const atlas = leafAtlas(P.leaf, seasonLeafColor(), blossom);
  mats.fruit.map = fruitSkin(P.name);
  mats.fruit.needsUpdate = true;
  mats.leaf.map = atlas.map;
  mats.leaf.normalMap = atlas.normalMap;
  mats.leafDepth?.dispose();
  mats.leaf.needsUpdate = true;
  mats.leafDepth = windDepthMaterial(atlas.map);
  return atlas;
}

// ── tree asset ───────────────────────────────────────────────
const heroDistances = [0, 2.65, 3.5, 7];
const hero = new THREE.Group();
hero.name = 'tree';
scene.add(hero);
const asset = { sk: null, lods: [], impostor: null, height: 10, extent: 4 };
let lodObject = null;
let impostorMesh = null;

function meshParams() {
  const p = structuredClone(P);
  p.showLeaves = P.showLeaves;
  p.leaf.blossom = specimenBloom();
  if (state.season === 'spring' && p.leaf.type === 'broad') p.leaf.size *= 0.85;
  return p;
}

function disposeLods() {
  for (const l of asset.lods) { l.branches.dispose(); l.leaves?.dispose(); l.fruit?.dispose(); l.flowers?.dispose(); }
  asset.lods = [];
}

function buildLods(full = false) {
  disposeLods();
  const sk = asset.sk;
  const p = meshParams();
  const opts = { seed: state.seed, season: state.season };
  const lod0 = meshTree(sk, p, detailFromQuality(1), {...opts,foldLeaves:true,cinematic:true});
  addFlowers(lod0,p,state.seed);
  asset.lods.push({ ...lod0, q: 1 });
  if (full) {
    for (let k = 1; k < 4; k++) {
      const { q } = qualityForTarget(sk, p, state.lodTargets[k], opts);
      const m = meshTree(sk, p, detailFromQuality(q), opts);
      asset.lods.push({ ...m, q });
    }
  }
}

function makeMeshes(lod) {
  const b = new THREE.Mesh(lod.branches, mats.bark);
  const l = new THREE.Mesh(lod.leaves, mats.leaf);
  b.castShadow = l.castShadow = true;
  b.receiveShadow = l.receiveShadow = true;
  b.customDepthMaterial = mats.barkDepth;
  l.customDepthMaterial = mats.leafDepth;
  b.name = 'branches';
  l.name = 'leaves';
  const parts = [b,l];
  if (lod.flowers) {
    const flowers = new THREE.Mesh(lod.flowers,mats.flowers);
    flowers.name = 'flowers';
    flowers.customDepthMaterial = mats.barkDepth;
    flowers.castShadow = flowers.receiveShadow = true;
    parts.push(flowers);
  }
  if (!lod.fruit?.attributes.position) return parts;
  const f = new THREE.Mesh(lod.fruit, mats.fruit);
  f.castShadow = f.receiveShadow = true;
  f.customDepthMaterial = mats.barkDepth;
  f.name = 'fruit';
  return [...parts,f];
}

function rebuildHero() {
  hero.clear();
  lodObject = null;
  impostorMesh = null;
  if (!asset.lods.length) return;
  const H = asset.height;
  const viewIdx = ['LOD 0', 'LOD 1', 'LOD 2', 'LOD 3'].indexOf(state.view);
  if (state.view === 'Auto LOD' && asset.lods.length === 4) {
    lodObject = new THREE.LOD();
    const dists = heroDistances.map((x) => x * H);
    asset.lods.forEach((lod, k) => {
      const g = new THREE.Group();
      g.add(...makeMeshes(lod));
      lodObject.addLevel(g, dists[k]);
    });
    if (asset.impostor) {
      const im = new THREE.InstancedMesh(impostorGeometry(asset.impostor), impostorMaterial(asset.impostor, env.shared), 1);
      im.setMatrixAt(0, new THREE.Matrix4());
      lodObject.addLevel(im, 13 * H);
    }
    hero.add(lodObject);
  } else if (state.view === 'Impostor' && asset.impostor) {
    impostorMesh = new THREE.InstancedMesh(impostorGeometry(asset.impostor), impostorMaterial(asset.impostor, env.shared), 1);
    impostorMesh.setMatrixAt(0, new THREE.Matrix4());
    hero.add(impostorMesh);
  } else {
    const lod = asset.lods[Math.max(0, Math.min(asset.lods.length - 1, viewIdx))];
    hero.add(...makeMeshes(lod));
  }
  mats.bark.wireframe = mats.leaf.wireframe = mats.flowers.wireframe = state.wireframe;
}

let detailTimer = 0;
function scheduleDetail() {
  clearTimeout(detailTimer);
  if (updates.busy) return;
  if (params.get('nodetail') === '1') { asset.ready = true; return; }
  detailTimer = setTimeout(() => {
    const t0 = performance.now();
    buildLods(true);
    bakeImpostor();
    asset.lodMs = performance.now() - t0;
    rebuildHero();
    rebuildForest();
    updateStats();
    asset.ready = true;
  }, 350);
}

function bakeImpostor() {
  if (asset.impostor) { asset.impostor.albedo.dispose(); asset.impostor.normal.dispose(); }
  const g = new THREE.Group();
  const lod = asset.lods[1] || asset.lods[0];
  g.add(...makeMeshes(lod));
  const prevW = windUniforms.uWind.value;
  windUniforms.uWind.value = 0;
  asset.impostor = baker.bake(g, { frames: state.impostorFrames, cols: 4, res: 512, height: asset.height * 1.04, radius: asset.extent * 1.08 + 0.5 });
  windUniforms.uWind.value = prevW;
}

function rebuildForest() {
  if (!state.forestMode || asset.lods.length < 4) { forest.dispose(); return; }
  forest.build(asset, { count: state.forestCount, radius: state.forestRadius }, mats, env.shared);
}

let framed = false;
const updates = createTreeUpdates({
  grow: () => grow(P, state.age, state.seed),
  invalidate() {
    clearTimeout(detailTimer);
    asset.ready = false;
  },
  hasSkeleton: () => !!asset.sk,
  apply: applyTree,
});
const { regenerate, regrow, remesh } = updates;

function rebuildFloor(sk) {
  if (specimenFloor) { scene.remove(specimenFloor); specimenFloor.dispose(); }
  specimenFloor = createForestFloor({height:asset.height,radius:asset.extent,trunkRadius:sk.radius[0],
    seed:state.seed,species:P.name,bark:mats.bark});
  surface(specimenFloor.getObjectByName('Soil').material,true);
  scene.add(specimenFloor);
  updateFloor();
  const roots = specimenFloor.getObjectByName('Surface roots');
  if (roots) surface(roots.material).value = barkWeight(P);
}

function applyTree(skeleton, frame) {
  const t0 = performance.now();
  if (skeleton) {
    asset.rest = skeleton;
    asset.simMs = skeleton.ms;
  }
  const sk = asset.sk = poseTree(asset.rest,meshParams(),state);
  updateTextures();
  buildLods(false);
  asset.height = Math.max(1, sk.height);
  asset.extent = Math.max(0.5, sk.extent);
  windUniforms.uTreeH.value = asset.height;
  rebuildFloor(sk);
  if (asset.impostor) { asset.impostor.albedo.dispose(); asset.impostor.normal.dispose(); asset.impostor = null; }
  rebuildHero();
  const R = Math.max(asset.height, asset.extent * 2) * 0.7 + 2;
  if (state.mode !== 'Jungle') env.fitShadow(new THREE.Vector3(0, asset.height * 0.45, 0), R);
  if (frame || !framed) {
    frameTree();
    if (state.mode==='Tree' && params.get('view')==='Flowers') closeup('flowers');
    if (state.mode==='Tree' && params.get('view')==='Fruit' && asset.lods[0].fruitCount) closeup('fruit');
  }
  asset.meshMs = performance.now() - t0;
  updateStats();
  scheduleDetail();
}

function frameTree() {
  controls.maxPolarAngle = Math.PI*.58;
  framed = true;
  const H = asset.height, E = asset.extent;
  const top = H + (P.form === 'palm' ? P.leaf.size * 0.6 : 0);
  const d = Math.max(top * 1.15, E * 2, 2.05*E / camera.aspect) * 1.3 + 3;
  controls.target.set(0, top * 0.38, 0);
  const dir = new THREE.Vector3(0.62, camera.aspect < .85 ? .055 : -.105, 0.76).normalize();
  camera.position.copy(controls.target).addScaledVector(dir, d);
  camera.position.y = Math.max(camera.position.y, Math.min(.8,top*.26));
  controls.update();
}

// ── time-lapse growth ────────────────────────────────────────
let growing = false;
async function timeLapse() {
  if (growing) { growing = false; return; }
  growing = true;
  asset.ready = false;
  clearTimeout(detailTimer);
  const target = state.age;
  const ages = [];
  let lastSeasons = -1;
  for (let a = 1; a <= target; a++) {
    const s = seasonsForAge(P, a);
    if (s !== lastSeasons) { ages.push(a); lastSeasons = s; }
  }
  for (const a of ages) {
    if (!growing) break;
    const t0 = performance.now();
    asset.rest = await grow(P, a, state.seed);
    const sk = asset.sk = poseTree(asset.rest,meshParams(),state);
    asset.simMs = sk.ms;
    asset.height = Math.max(1, sk.height);
    asset.extent = Math.max(0.5, sk.extent);
    windUniforms.uTreeH.value = asset.height;
    rebuildFloor(sk);
    buildLods(false);
    rebuildHero();
    ui.ageLabel = a;
    statsEl.querySelector('.age').textContent = `growing… ${a} yrs`;
    const wait = Math.max(0, 140 - (performance.now() - t0));
    await new Promise((r) => setTimeout(r, wait));
  }
  growing = false;
  regenerate();
}

// ── stats overlay ────────────────────────────────────────────
const statsEl = document.getElementById('stats');
let fps = 0;
function updateStats() {
  if (params.get('ui') === '0') { statsEl.style.display = 'none'; return; }
  const sk = asset.sk;
  if (!sk) return;
  const fmt = (n) => (n >= 1000 ? (n / 1000).toFixed(1) + 'k' : String(n));
  const l = asset.lods;
  const lodLine = l.length === 4 ? l.map((x, i) => `L${i} ${fmt(x.tris)}`).join(' · ') + (asset.impostor ? ' · imp 2' : '') : `L0 ${fmt(l[0]?.tris || 0)} · LODs baking…`;
  let forestLine = '';
  if (state.forestMode && forest.stats.total) {
    const c = forest.stats.counts;
    forestLine = `<div>forest ${forest.stats.total} trees · ${c.slice(0, 4).join('/')} LOD · ${c[4] || 0} impostors · ${fmt(forest.stats.tris)} tris</div>`;
  }
  let jungleLine = '';
  if (state.mode === 'Jungle') {
    const js = jungle.stats;
    jungleLine = jungleProgress ? `<div>🌴 jungle: ${jungleProgress}</div>` :
      `<div>🌴 jungle · ${js.instances || 0} plants (${Object.entries(js.perLayer || {}).map(([k, v]) => `${v} ${k}`).join(', ')}) · ${fmt(js.tris || 0)} tris drawn</div>`;
  }
  const W = WEATHER[state.weather];
  const hh = Math.floor(state.hours), mm = Math.floor((state.hours % 1) * 60);
  const condLine = `<div>☀ ${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')} · sun ${env.sunElev.toFixed(0)}° · ${W.label} · wind ${state.windPreset} (${state.wind.toFixed(2)}, gusts ${state.gust.toFixed(2)} @ ${state.gustSpeed.toFixed(0)} m/s)</div>`;
  if (state.mode === 'Garden' || state.mode === 'Farm') {
    const fs = fields.stats || {};
    const title = state.mode === 'Garden' ? 'Plants garden' : `${FARMS[state.crop].label} · ${state.cropStage === 'green' ? 'growing' : 'ripe'}`;
    const line = fieldsProgress ? `<div>🌾 preparing: ${fieldsProgress}</div>` : state.mode === 'Farm' ? `<div>🌾 ${fmt(fs.plants || 0)} plants · ${fmt(fs.near || 0)} full + ${fmt(fs.mid || 0)} light drawn · ${fmt(fs.cards || 0)} row cards</div>` : '';
    statsEl.innerHTML = `<div class="title">${title}</div>${condLine}${line}<div class="dim">${fps.toFixed(0)} fps</div>`;
    return;
  }
  if (state.mode === 'Jungle') {
    statsEl.innerHTML = `<div class="title">${{ rainforest: 'Tropical rainforest', indian: 'Indian mixed forest', himalayan: 'Himalayan hills', coastal: 'Coastal Kerala', arid: 'Arid Rajasthan' }[state.forestType] || 'Jungle'}</div>${condLine}${jungleLine}<div class="dim">${fps.toFixed(0)} fps</div>`;
    return;
  }
  statsEl.innerHTML = `${condLine}
    <div class="title">${SPECIES[state.species].label} <span class="age">${state.age} yrs</span></div>
    <div>height ${sk.height.toFixed(1)} m · crown ⌀ ${(sk.extent * 2).toFixed(1)} m · trunk ⌀ ${(sk.radius[0] * 2 * 100).toFixed(0)} cm</div>
    <div>${fmt(sk.count)} internodes · ${fmt(l[0]?.leafCount || 0)} leaf cards · ${sk.seasons} growth seasons</div>
    <div>${lodLine}</div>
    ${forestLine}
    <div class="dim">grow ${(sk.ms ?? 0).toFixed(0)} ms · mesh ${(asset.meshMs || 0).toFixed(0)} ms · ${fps.toFixed(0)} fps</div>`;
}

// ── export ───────────────────────────────────────────────────
function download(blobOrUrl, name) {
  const a = document.createElement('a');
  a.href = typeof blobOrUrl === 'string' ? blobOrUrl : URL.createObjectURL(blobOrUrl);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
function exportMaterial(m) {
  const e = new THREE.MeshStandardMaterial({ map: m.map, normalMap: m.normalMap || null, roughness: m.roughness, alphaTest: m.alphaTest, side: m.side, vertexColors: true });
  e.name = m === mats.leaf ? 'leaves' : 'bark';
  return e;
}
function exportGeometry(g) {
  const c = g.clone();
  clampExportColors(c.attributes.color);
  c.deleteAttribute('wind');
  return c;
}
async function exportGLB(all) {
  await updates.flush();
  if (asset.lods.length < 4) { buildLods(true); }
  const root = new THREE.Group();
  root.name = `${state.species}_${state.seed}_${state.age}y`;
  const eb = exportMaterial(mats.bark), el = exportMaterial(mats.leaf);
  const lodsToExport = exportLevels(asset.lods, all, state.view, lodObject?.getCurrentLevel());
  const dists = heroDistances.map((x) => x * asset.height);
  for (const [lod, i] of lodsToExport) {
    const g = new THREE.Group();
    g.name = `LOD${i}`;
    g.userData = { lodLevel: i, switchDistance: +dists[i].toFixed(2), triangles: lod.tris };
    const b = new THREE.Mesh(exportGeometry(lod.branches), eb); b.name = `LOD${i}_branches`;
    g.add(b);
    if (lod.leaves.attributes.position) { const l = new THREE.Mesh(exportGeometry(lod.leaves), el); l.name = `LOD${i}_leaves`; g.add(l); }
    if (lod.flowers) {
      const flowers = new THREE.Mesh(exportGeometry(lod.flowers), new THREE.MeshStandardMaterial({vertexColors:true,side:THREE.DoubleSide,roughness:.67,name:'flowers'}));
      flowers.name = `LOD${i}_flowers`;
      g.add(flowers);
    }
    if (lod.fruit?.attributes.position) { const f = new THREE.Mesh(exportGeometry(lod.fruit), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, map:mats.fruit.map, name: 'fruit' })); f.name = `LOD${i}_fruit`; g.add(f); }
    root.add(g);
  }
  root.userData = { generator: 'forest tree generator', species: state.species, seed: state.seed, age: state.age, params: P };
  const ex = new GLTFExporter();
  // glTF has no hidden nodes, so four LOD groups side by side would all
  // render. Keep only LOD0 in the scene and link LOD1–3 to it through
  // MSFT_lod: viewers without LOD support show one tree, engines with it
  // (Babylon.js, Unity glTFast, three.js via plugin…) switch levels.
  if (all) {
    const groups = root.children.slice();
    ex.register((writer) => ({
      afterParse() {
        const id = groups.map((g) => writer.nodeMap.get(g));
        const nodes = writer.json.nodes, rootIdx = writer.nodeMap.get(root);
        nodes[rootIdx].children = [id[0]];
        nodes[id[0]].extensions = { ...(nodes[id[0]].extensions || {}), MSFT_lod: { ids: id.slice(1) } };
        nodes[id[0]].extras = { ...(nodes[id[0]].extras || {}), MSFT_screencoverage: heroDistances.slice(1).map((d) => +(1 / (2 * d * Math.tan(Math.PI / 6))).toFixed(4)).concat(0) };
        writer.extensionsUsed.MSFT_lod = true;
      },
    }));
  }
  const buf = await ex.parseAsync(root, { binary: true, onlyVisible: false });
  download(new Blob([buf], { type: 'model/gltf-binary' }), `${root.name}${all ? '_lods' : ''}.glb`);
}
function exportPNG() {
  const prev = { sky: env.sky.visible, ground: env.ground.visible, grass: env.grass?.visible, bg: scene.background, fog: scene.fog };
  if (specimenFloor) specimenFloor.visible = false;
  env.sky.visible = false; env.ground.visible = false; if (env.grass) env.grass.visible = false;
  scene.fog = null;
  renderer.setClearColor(0x000000, 0);
  renderer.render(scene, camera);
  download(renderer.domElement.toDataURL('image/png'), `${state.species}_${state.seed}.png`);
  env.sky.visible = prev.sky; env.ground.visible = prev.ground; if (env.grass) env.grass.visible = prev.grass;
  scene.fog = prev.fog;
  updateFloor();
}
function exportImpostor() {
  if (!asset.impostor) bakeImpostor();
  const b = asset.impostor;
  download(atlasToPNG(renderer, b.albedo), `${state.species}_impostor_albedo.png`);
  setTimeout(() => download(atlasToPNG(renderer, b.normal), `${state.species}_impostor_normal.png`), 300);
  const meta = { frames: b.frames, cols: b.cols, rows: b.rows, frameSize: b.res, quadHalfSize: b.half, quadCenterY: b.cy, layout: 'frame f at azimuth f/frames*360°, camera on +Z at f=0, row 0 at top' };
  setTimeout(() => download(new Blob([JSON.stringify(meta, null, 2)], { type: 'application/json' }), `${state.species}_impostor.json`), 600);
}
function savePreset() {
  const data = { species: state.species, seed: state.seed, age: state.age, season: state.season, params: P };
  download(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }), `${state.species}_preset.json`);
}
function loadPreset() {
  const inp = document.createElement('input');
  inp.type = 'file';
  inp.accept = '.json';
  inp.onchange = async () => {
    const f = inp.files[0];
    if (!f) return;
    const d = JSON.parse(await f.text());
    state.species = d.species; state.seed = d.seed; state.age = d.age; state.season = d.season || 'summer';
    P = Object.assign(speciesDefaults(d.species), d.params);
    rebuildGUI();
    regenerate({ frame: true });
  };
  inp.click();
}

// ── GUI ──────────────────────────────────────────────────────
let gui;
const ui = { ageLabel: 0 };
const BARK_STYLES = ['oak', 'birch', 'pine', 'spruce', 'poplar', 'willow', 'maple', 'beech', 'cypress', 'acacia', 'cherry', 'olive',
  'arjuna', 'eucalyptus', 'guava', 'palm', 'coconut', 'palmyra', 'date', 'areca', 'banana', 'bamboo', ...Object.keys(BARK_RECIPES).filter((k) => k !== 'olive')];
const LEAF_SHAPES = ['oak', 'birch', 'pine', 'spruce', 'poplar', 'willow', 'maple', 'beech', 'cypress', 'acacia', 'cherry', 'olive'];
const LEAF_TYPE = { pine: 'needle', spruce: 'needle', cypress: 'scale' };

let renderPanel;
function rebuildGUI() {
  if (gui) gui.destroy();
  gui = new GUI({ title: 'Tree generator', width: 300 });
  if (params.get('ui') === '0' || innerWidth<=700) gui.hide();
  const actions = {
    randomize: () => { state.seed = Math.floor(Math.random() * 1e6); gui.controllersRecursive().forEach((c) => c.updateDisplay()); regrow(); },
    grow: () => timeLapse(),
    reset: () => { P = speciesDefaults(state.species); P.showLeaves = true; rebuildGUI(); regrow(); },
    glb: () => exportGLB(false), glbAll: () => exportGLB(true), png: exportPNG, imp: exportImpostor, save: savePreset, load: loadPreset,
    frame: frameTree,
    rebake: () => { bakeImpostor(); rebuildHero(); rebuildForest(); },
  };
  const t = gui.addFolder('Tree');
  t.add(state, 'species', Object.fromEntries(SPECIES_LIST.map((k) => [SPECIES[k].label, k]))).name('Species').onChange((v) => {
    P = speciesDefaults(v); P.showLeaves = true; rebuildGUI(); regenerate({ frame: true });
  });
  t.add(state, 'age', 1, 100, 1).name('Age (years)').onChange(regrow);
  t.add(state, 'seed', 0, 999999, 1).name('Seed').onChange(regrow);
  t.add(actions, 'randomize').name('🎲 New seed');
  t.add(actions, 'grow').name('▶ Grow time-lapse');
  t.add(actions, 'reset').name('Reset species defaults');

  const s = gui.addFolder('Shape');
  s.add(P, 'apical', 0.3, 0.92, 0.01).name('Trunk dominance').onChange(regrow);
  s.add(P, 'lateralChance', 0.1, 1, 0.01).name('Limbs').onChange(regrow);
  s.add(P, 'branchAngle', 5, 90, 1).name('Branch angle').onChange(regrow);
  s.add(P, 'droop', 0, 1, 0.01).name('Droop').onChange(regrow);
  s.add(P, 'gravitropism', 0, 0.8, 0.01).name('Upward growth').onChange(regrow);
  s.add(P, 'plagio', 0, 0.7, 0.01).name('Flatten side branches').onChange(regrow);
  s.add(P, 'lightSeek', 0, 0.9, 0.01).name('Light seeking').onChange(regrow);
  s.add(P, 'irregularity', 0, 0.9, 0.01).name('Canopy irregularity').onChange(regrow);
  s.add(P, 'noise', 0, 0.7, 0.01).name('Gnarliness').onChange(regrow);
  s.add(P, 'twist', 0, 1.5, 0.01).name('Twist').onChange(regrow);
  s.add(P, 'lean', 0, 35, 0.5).name('Lean (°)').onChange(regrow);
  s.add(P, 'shed', 0, 0.6, 0.01).name('Self-pruning in shade').onChange(regrow);
  s.add(P, 'shadeDensity', 0.06, 0.6, 0.01).name('Canopy shade').onChange(regrow);
  s.add(P, 'budLife', 1, 8, 1).name('Dormant bud life').onChange(regrow);
  s.add(P, 'vigor', 1.5, 5, 0.05).name('Vigor').onChange(regrow);
  s.add(P, 'internode', 0.15, 0.8, 0.01).name('Shoot length (m)').onChange(regrow);
  s.add(P, 'maxShoot', 1, 5, 1).name('Max shoot / season').onChange(regrow);
  s.add(P, 'phyllotaxis', ['alternate', 'opposite', 'whorl']).name('Bud arrangement').onChange(regrow);
  s.add(P, 'whorlCount', 2, 9, 1).name('Whorl size').onChange(regrow);
  s.close();

  const tr = gui.addFolder('Trunk & bark');
  tr.add(P, 'thickness', 0.4, 2.5, 0.01).name('Thickness').onChange(remesh_radius);
  tr.add(P, 'tipRadius', 0.002, 0.012, 0.0005).name('Twig radius').onChange(regrow);
  tr.add(P, 'pipeExp', 1.8, 3, 0.01).name('Taper (pipe exp.)').onChange(regrow);
  tr.add(P, 'flare', 0, 1.6, 0.01).name('Root flare').onChange(remesh);
  tr.add(P, 'buttress', 0, 1.2, 0.01).name('Buttress ridges').onChange(remesh);
  tr.add(P.bark, 'style', BARK_STYLES).name('Bark').onChange(remesh);
  tr.addColor(P.bark, 'tint').name('Bark tint').onChange(remesh);
  tr.add(P.bark, 'scale', 0.2, 3, 0.01).name('Bark scale').onChange(remesh);
  tr.add(P.bark, 'depth', 0, 2.5, 0.01).name('Bark relief').onChange(remesh);
  tr.close();

  const physics = gui.addFolder('Tree physics');
  P.physics = physicsOptions(P.physics,P.name);
  physics.add(P.physics,'enabled').name('Weight and bending').onChange(remesh);
  for (const [id,[label,min,max,step]] of Object.entries(physicsControls)) {
    if (id === 'reinforcement' && P.form) continue;
    physics.add(P.physics,id,min,max,step).name(label).onChange(remesh);
  }
  physics.close();

  const lf = gui.addFolder('Leaves');
  lf.add(P, 'showLeaves').name('Show leaves').onChange(remesh);
  if (flowerColor(P,'spring')) {
    const bloom = {mode:P.showFlowers == null ? 'Seasonal' : P.showFlowers ? 'On' : 'Off'};
    lf.add(bloom,'mode',['Seasonal','On','Off']).name('Flowers').onChange(mode=>{
      P.showFlowers = mode==='Seasonal' ? undefined : mode==='On';
      remesh();
    });
  }
  if (P.fruit) lf.add(P, 'showFruit').name('Show fruit / pods').onChange(remesh);
  lf.add(state, 'season', ['spring', 'summer', 'autumn', 'winter']).name('Season').onChange(remesh);
  lf.add(P.leaf, 'shape', LEAF_SHAPES).name('Leaf shape').onChange((v) => { P.leaf.type = LEAF_TYPE[v] || 'broad'; remesh(); });
  lf.addColor(P.leaf, 'color').name('Colour').onChange(remesh);
  lf.add(P.leaf, 'colorVar', 0, 0.8, 0.01).name('Leaf variation').onChange(remesh);
  lf.add(P.leaf, 'size', 0.02, 0.4, 0.005).name('Leaf size (m)').onChange(remesh);
  lf.add(P.leaf, 'density', 0, 2.5, 0.01).name('Density').onChange(remesh);
  lf.add(P.leaf, 'perBud', 1, 14, 1).name('Sprigs per twig').onChange(remesh);
  lf.add(P.leaf, 'droop', 0, 1.2, 0.01).name('Leaf droop').onChange(remesh);
  lf.add(P.leaf, 'lightNeed', 0, 0.8, 0.01).name('Light needed').onChange(remesh);
  lf.add(P.leaf, 'leafAge', 1, 8, 1).name('Leafy seasons').onChange(remesh);
  lf.add(state, 'translucency', 0, 1.5, 0.01).name('Translucency').onChange((v) => (windUniforms.uTransl.value = v));
  lf.close();

  const lod = gui.addFolder('LOD & impostors');
  lod.add(state, 'view', ['Auto LOD', 'LOD 0', 'LOD 1', 'LOD 2', 'LOD 3', 'Impostor']).name('Show').listen().onChange(rebuildHero);
  lod.add(state.lodTargets, '1', 1000, 120000, 500).name('LOD 1 target tris').onChange(scheduleDetail);
  lod.add(state.lodTargets, '2', 300, 40000, 100).name('LOD 2 target tris').onChange(scheduleDetail);
  lod.add(state.lodTargets, '3', 100, 12000, 50).name('LOD 3 target tris').onChange(scheduleDetail);
  lod.add(state, 'impostorFrames', [8, 12, 16, 24]).name('Impostor views').onChange(actions.rebake);
  lod.add(state, 'wireframe').name('Wireframe').onChange(rebuildHero);
  lod.close();

  const cond = gui.addFolder('Conditions');
  cond.add(state, 'mode', ['Tree', 'Forest', 'Jungle', 'Garden', 'Farm']).name('Scene').onChange(setMode);
  cond.add(state, 'hours', 0, 24, 0.05).name('Time of day (h)').onChange(applyConditions).listen();
  cond.add(state, 'dayCycle').name('▶ Run day cycle');
  cond.add(state, 'cycleSpeed', 0.1, 12, 0.1).name('Cycle speed (h/min)');
  cond.add(state, 'weather', Object.fromEntries(Object.entries(WEATHER).map(([k, v]) => [v.label, k]))).name('Weather').onChange((w) => {
    applyConditions();
    setWindPreset(WEATHER_WIND[w]);
  });
  cond.add(state, 'windPreset', Object.keys(WIND_PRESETS)).name('Wind preset').onChange(setWindPreset);
  cond.add(state, 'wind', 0, 1.8, 0.01).name('Wind strength').onChange(applyWind).listen();
  cond.add(state, 'gust', 0, 1.2, 0.01).name('Gustiness').onChange(applyWind).listen();
  cond.add(state, 'gustSpeed', 1, 20, 0.5).name('Gust speed (m/s)').onChange(applyWind).listen();
  cond.add(state, 'windDir', 0, 360, 1).name('Wind direction').onChange(setWindDir);
  cond.add(state, 'azOffset', -180, 180, 1).name('Sun direction offset').onChange(applyConditions);

  const e = gui.addFolder('Render');
  renderPanel = e;
  e.add(state, 'grass').name('Grass').onChange((v) => {
    env.setGrass(v && state.mode!=='Tree', state.mode === 'Jungle' ? 20000 : 90000, state.mode === 'Jungle' ? 16 : 42);
    updateFloor();
  });
  e.add(fx,'quality',['Adaptive','High','Low']).name('Quality');
  for (const [key,label] of Object.entries(effectLabels)) {
    if (key !== 'shadows') e.add(fx,key).name(label);
  }
  e.add(fx,'cascades').name('Forest cascades');
  e.add(state, 'shadows').name('Shadows').onChange((v) => { env.sun.castShadow = v; });
  e.add(state, 'exposure', 0.3, 2.5, 0.01).name('Exposure');
  e.add(actions, 'frame').name('Frame tree');
  if (hasFlowerModel(P.name)) e.add({flowers:async()=>{
    if (!['Auto LOD','LOD 0'].includes(state.view)) {
      state.view = 'LOD 0';
      rebuildHero();
    }
    if (!asset.lods[0]?.flowers) {
      P.showLeaves = true;
      P.showFlowers = true;
      rebuildGUI();
      await regenerate({frame:false});
    }
    closeup('flowers');
  }},'flowers').name('Flower close-up');
  if (P.fruit) e.add({fruit:()=>closeup('fruit')},'fruit').name('Fruit close-up');
  e.close();

  const j = gui.addFolder('Jungle');
  const jact = {
    go: () => setMode('Jungle').then(() => gui.controllersRecursive().forEach((c) => c.updateDisplay())),
    rescatter: () => { jungle.place({ radius: state.jungleRadius, density: state.jungleDensity, seed: Math.floor(Math.random() * 1e5) }); },
    regrow: async () => { jungle.disposeVariants(); await buildJungle(); },
    clearing: () => cameraView('Clearing'), floor: () => cameraView('Forest floor'), edge: () => cameraView('Edge'),
    aerial: () => cameraView('Aerial'), tour: () => cameraView('Canopy flyover'),
  };
  j.add(jact, 'go').name('🌴 Enter jungle');
  j.add(state, 'forestType', { 'Tropical rainforest': 'rainforest', 'Indian mixed forest': 'indian', 'Himalayan hills': 'himalayan', 'Coastal Kerala': 'coastal', 'Arid Rajasthan': 'arid' }).name('Forest type').onChange(async () => {
    if (state.mode !== 'Jungle') return;
    env.ground.material.color.set(GROUND_TINT[state.forestType] ?? 0x8a7a5a);
    jungle.disposeVariants(); await buildJungle();
  });
  j.add(state, 'jungleDensity', 0.2, 2.5, 0.05).name('Density ×').onFinishChange(() => jungle.variants.length && jungle.place({ radius: state.jungleRadius, density: state.jungleDensity }));
  j.add(state, 'jungleRadius', 40, 250, 5).name('Area radius (m)').onFinishChange(() => { if (jungle.variants.length) { jungle.place({ radius: state.jungleRadius, density: state.jungleDensity }); buildSkirt(); } });
  j.add(state, 'jungleLod', 0.3, 2.5, 0.05).name('LOD distance ×');
  j.add(jact, 'rescatter').name('Re-scatter');
  j.add(jact, 'regrow').name('Regrow all variants');
  j.add(jact, 'clearing').name('📷 Clearing');
  j.add(jact, 'edge').name('📷 Forest edge');
  j.add(jact, 'floor').name('📷 Forest floor');
  j.add(jact, 'aerial').name('📷 Aerial');
  j.add(jact, 'tour').name('📷 Canopy flyover');

  const f = gui.addFolder('Forest');
  f.add({ go: () => setMode('Forest') }, 'go').name('Show forest of this tree');
  f.add(state, 'forestCount', 20, 3000, 10).name('Trees').onChange(rebuildForest);
  f.add(state, 'forestRadius', 40, 600, 5).name('Spread (m)').onChange(rebuildForest);
  f.add(state, 'lodScale', 0.2, 3, 0.01).name('LOD distance ×');
  f.close();

  const x = gui.addFolder('Export');
  x.add(actions, 'glb').name('⬇ GLB (shown LOD)');
  x.add(actions, 'glbAll').name('⬇ GLB (all LODs)');
  x.add(actions, 'png').name('⬇ PNG (transparent)');
  x.add(actions, 'imp').name('⬇ Impostor atlases');
  x.add(actions, 'save').name('⬇ Save preset');
  x.add(actions, 'load').name('⬆ Load preset');
}
function remesh_radius() {
  // thickness only scales radii: no need to regrow
  regrow();
}
function setWindDir() {
  const a = THREE.MathUtils.degToRad(state.windDir);
  windUniforms.uWindDir.value.set(Math.cos(a), Math.sin(a));
}

// ── loop ─────────────────────────────────────────────────────
const timer = new THREE.Timer();
let frames = 0, fpsT = 0;
let lastFrame = 0;
const saverFps = { value: 30 };
let sampleTime = 0, sampleCount = 0, adaptiveRatio = 1;
function adjustQuality(dt) {
  if (SAVER) return;
  const max = Math.min(devicePixelRatio,1.5);
  if (fx.quality === 'Adaptive' && !jungleProgress && !fieldsProgress && dt>0 && dt<.2) {
    sampleTime += dt;
    sampleCount++;
    if (sampleTime > 2) {
      const rate = sampleCount/sampleTime;
      if (rate<55) adaptiveRatio = Math.max(.7,adaptiveRatio-.15);
      if (rate>59) adaptiveRatio = Math.min(max,adaptiveRatio+.05);
      sampleCount = sampleTime = 0;
    }
  }
  const ratio = fx.quality === 'Low' ? .8 : fx.quality === 'High' ? Math.min(devicePixelRatio,2) : adaptiveRatio;
  if (renderer.getPixelRatio() !== ratio) renderer.setPixelRatio(ratio);
}
function loop(now = 0) {
  if (SAVER && now - lastFrame < 1000 / saverFps.value - 2) { requestAnimationFrame(loop); return; }
  lastFrame = now;
  timer.update();
  const dt = Math.min(timer.getDelta(), 0.25);
  adjustQuality(dt);
  windUniforms.uTime.value += dt;
  // Reduce sway at macro distances so a small flower stays in the frame.
  const macro = state.mode==='Tree' || state.mode==='Garden';
  windUniforms.uWind.value = state.wind * (macro ? THREE.MathUtils.smoothstep(controls.getDistance(),0,1.8) : 1);
  if (state.dayCycle) {
    state.hours = (state.hours + dt * state.cycleSpeed / 60) % 24;
    applyConditions();
  }
  if (state.tour && state.mode === 'Farm' && fields.farm) {
    // glide low over the crop, along the rows and back
    tourT += dt;
    const F = fields.farm.F, H = fields.farm.H;
    const t = tourT * 0.035;
    const x = Math.sin(t) * F.W * 0.38, z = Math.sin(t * 0.7) * F.D * 0.3;
    camera.position.set(x, H + 2.2 + Math.sin(tourT * 0.2) * 0.6, z);
    const t2 = t + 0.25;
    controls.target.set(Math.sin(t2) * F.W * 0.38 + 6, H * 0.7, Math.sin(t2 * 0.7) * F.D * 0.3);
  } else if (state.tour && state.mode === 'Garden') {
    // slow orbit around the beds
    tourT += dt;
    const a = tourT * 0.06 + 0.6, R = 21;
    camera.position.set(Math.cos(a) * R, 7 + Math.sin(tourT * 0.15) * 1.5, Math.sin(a) * R);
    controls.target.set(0, 0.6, 0);
  } else if (state.tour) {
    tourT += dt;
    const a = tourT * 0.05;
    const R = state.jungleRadius * 0.3;
    // glide just over the canopy, looking ahead toward the horizon
    camera.position.set(Math.cos(a) * R, 38 + Math.sin(tourT * 0.13) * 3, Math.sin(a) * R);
    const b = a + 0.75;
    controls.target.set(Math.cos(b) * R * 1.1, 31 + Math.sin(tourT * 0.09) * 2, Math.sin(b) * R * 1.1);
  }
  controls.update();
  if (state.mode !== 'Jungle') {
    const {x,z} = camera.position;
    const base = specimenFloor?.visible && Math.max(Math.abs(x),Math.abs(z))<500 ? specimenFloor.elevation(x,z) : 0;
    camera.position.y = Math.max(base+.1,camera.position.y);
  }
  if (state.mode === 'Jungle') {
    const {x,z} = camera.position;
    if (Math.max(Math.abs(x),Math.abs(z))<259) camera.position.y = Math.max(camera.position.y,env.woodland.elevation(x,z)+.24);
    if (jungle.brush) jungle.brush.visible = state.grass && fx.quality!=='Low';
    env.fitShadow(new THREE.Vector3(controls.target.x, 10, controls.target.z), 48);
    const lodBudget = fx.quality==='Low' ? .64 : fx.quality==='Adaptive' ? Math.min(1,adaptiveRatio) : 1;
    jungle.update(camera, state.jungleLod * lodBudget);
  }
  if (state.mode === 'Farm' || state.mode === 'Garden') {
    env.fitShadow(new THREE.Vector3(controls.target.x, 2, controls.target.z), state.mode === 'Farm' ? 30 : 26);
    fields.update(camera);
  }
  env.fog.density = env.baseFogDensity * (state.mode==='Jungle' && state.weather==='clear' ? 1.98 : 1);
  env.update(camera, dt);
  const underCanopy = state.mode==='Jungle' ? 1-THREE.MathUtils.smoothstep(camera.position.y,3,24) : 0;
  renderer.toneMappingExposure = state.exposure * env.exposureMul * (1+.42*underCanopy);
  if (state.forestMode) forest.update(camera, state.lodScale);
  const low = fx.quality === 'Low';
  const large = state.mode === 'Jungle' || state.mode === 'Forest';
  scanned.value = fx.scans && !low && state.mode !== 'Farm' && state.mode !== 'Garden';
  fx.shadows = state.shadows;
  render(camera, low ? {...fx,hdri:false,ao:false,rays:false,grade:false,bloom:false,cascades:false} : fx, large);
  frames++;
  fpsT += dt;
  if (fpsT > 0.5) { fps = frames / fpsT; frames = 0; fpsT = 0; updateStats(); }
  requestAnimationFrame(loop);
}

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

// boot
P.shadeDensity = P.shadeDensity ?? 0.22;
applyConditions();
if (params.get('wind')) setWindPreset(params.get('wind')); else applyWind();
env.setGrass(state.grass && state.mode!=='Tree' && state.mode!=='Jungle');
rebuildGUI();
if (!SAVER) regenerate({ frame: true }).then(() => { if (state.mode !== 'Tree') setMode(state.mode).then(() => demo?.refresh()); });
loop();

// demo control bar (scenes, time of day, sky, wind)
let demo = null;
if (params.get('ui') !== '0') {
  if (['Jungle', 'Garden', 'Farm'].includes(state.mode)) gui.hide();
  demo = createDemoUI({
    state,
    speciesList: () => SPECIES_LIST.map((k) => [k, SPECIES[k].label]),
    sceneValue: () => (state.mode === 'Jungle' ? state.forestType : state.mode === 'Garden' ? 'garden' : state.mode === 'Farm' ? 'farm:' + state.crop : 'tree'),
    farms: () => Object.entries(FARMS).map(([k, f]) => [k, f.label, PLANTS[k].stages ? true : false]),
    async showGarden() { gui.hide(); await setMode('Garden'); demo.refresh(); },
    async showFarm(crop, stage) {
      gui.hide();
      state.crop = crop;
      if (stage) state.cropStage = stage;
      if (!PLANTS[crop].stages) state.cropStage = 'ripe';
      if (state.mode !== 'Farm') await setMode('Farm');
      else { await buildFields(); buildSkirt(); cameraView('Over the crop'); }
      demo.refresh();
    },
    async showForest(type) {
      gui.hide();
      const changed = type !== state.forestType;
      state.forestType = type;
      if (state.mode !== 'Jungle') await setMode('Jungle');
      else if (changed) { env.ground.material.color.set(GROUND_TINT[type] ?? 0x8a7a5a); jungle.disposeVariants(); await buildJungle(); }
      env.ground.material.color.set(GROUND_TINT[type] ?? 0x8a7a5a);
      cameraView('Canopy flyover');
      gui.controllersRecursive().forEach((c) => c.updateDisplay());
      demo.refresh();
    },
    async showTree() { await setMode('Tree'); if (innerWidth>700) gui.show(); gui.open(); gui.controllersRecursive().forEach((c) => c.updateDisplay()); demo.refresh(); },
    setSpecies(v) {
      state.species = v; P = speciesDefaults(v); P.showLeaves = true; rebuildGUI(); regenerate({ frame: true });
    },
    cameraView: (v) => { cameraView(v); demo.refresh(); },
    toggleGUI() {
      if (!gui._hidden) return gui.hide();
      gui.show();
      gui.open();
      if (state.mode !== 'Tree') {
        for (const folder of gui.folders) folder.open(folder === renderPanel);
      }
    },
    setTime(h) { state.dayCycle = false; state.hours = h; applyConditions(); gui.controllersRecursive().forEach((c) => c.updateDisplay()); },
    toggleCycle() { state.dayCycle = !state.dayCycle; gui.controllersRecursive().forEach((c) => c.updateDisplay()); },
    setWeather(w) { state.weather = w; applyConditions(); setWindPreset(WEATHER_WIND[w]); },
    setWind: (k) => setWindPreset(k),
    loadingText: () => (state.mode === 'Jungle' && jungleProgress ? `🌴 Growing the forest… ${jungleProgress}` : fieldsProgress ? `🌾 Planting… ${fieldsProgress}` : ''),
  });
}

// handy for scripted captures / debugging
// Close-up camera for reviews: aims at fruit if the tree has any, else at a
// sunlit patch of foliage on the side facing the camera.
function closeup(which = 'auto') {
  const lod = asset.lods[0];
  if (!lod) return null;
  if (which==='flowers') {
    const shot = flowerView(lod,P,env.sunDir,camera);
    if (!shot) return null;
    controls.target.copy(shot.center);
    camera.position.copy(shot.center).addScaledVector(shot.direction,shot.distance);
    controls.update();
    return 'flowers';
  }
  const H = asset.height;
  const camDir = new THREE.Vector3().subVectors(camera.position, controls.target).setY(0).normalize();
  const pick = (attr, wantY) => {
    if (!attr || !attr.count) return null;
    let best = null, bestS = -Infinity;
    const step = Math.max(1, Math.floor(attr.count / 3000));
    for (let i = 0; i < attr.count; i += step) {
      const x = attr.getX(i), y = attr.getY(i), z = attr.getZ(i);
      if (y < 0.4) continue;
      const s = x * camDir.x + z * camDir.z - Math.abs(y - wantY) * 0.35;
      if (s > bestS) { bestS = s; best = new THREE.Vector3(x, y, z); }
    }
    return best;
  };
  if (which === 'trunk') {
    // trunk base + lower limbs, eye level, from a little way off
    const r0 = asset.sk.radius[0];
    // look at the bark from the sunny side, ~40° off the sun's azimuth
    const sd = env.trueSunDir || env.sunDir;
    if (sd && sd.y > 0.05) camDir.set(sd.x, 0, sd.z).normalize().applyAxisAngle(new THREE.Vector3(0, 1, 0), 0.7);
    const ty = Math.min(2.2, H * 0.18);
    const d = Math.max(3.2, r0 * 14, P.form === 'palm' ? 3 : 0);
    controls.target.set(0, ty, 0);
    camera.position.set(camDir.x * d, 1.5, camDir.z * d);
    controls.update();
    return 'trunk';
  }
  const shot = which !== 'leaves' && fruitView(lod,env.sunDir,camera);
  if (shot) {
    controls.maxPolarAngle = Math.PI*(shot.palm ? .70 : .58);
    controls.target.copy(shot.center);
    camera.position.copy(shot.center).addScaledVector(shot.direction,shot.distance);
    controls.update();
    return 'fruit';
  }
  let target = null, kind = 'leaves';
  if (which !== 'leaves' && lod.fruit?.attributes?.position) { target = pick(lod.fruit.attributes.position, H * 0.5); kind = 'fruit'; }
  if (!target) target = pick(lod.leaves?.attributes?.position, H * (P.form === 'palm' ? 0.95 : 0.6));
  if (!target) { target = new THREE.Vector3(0, H * 0.5, 0); kind = 'trunk'; }
  const d = P.form === 'palm' ? Math.max(1.2, P.leaf.size * 0.9) : Math.min(3.2, Math.max(1.1, P.leaf.size * 14));
  controls.target.copy(target);
  camera.position.copy(target).addScaledVector(camDir, d).add(new THREE.Vector3(0, d * 0.12, 0));
  controls.update();
  return kind;
}

window.__tree = { exportGLB, fields, get fieldsProgress() { return fieldsProgress; },
  closeup,
  state, fx, get P() { return P; }, asset, regenerate, setView: (v) => { state.view = v; rebuildHero(); }, camera, controls, env, forest,
  setSpecies: (k) => { state.species = k; P = speciesDefaults(k); P.showLeaves = true; P.shadeDensity = P.shadeDensity ?? 0.22; rebuildGUI(); return regenerate({ frame: true }); },
  frameTree, renderer, scene, rebuildForest, jungle, setMode, cameraView, applyConditions, setWindPreset,
};

// ── screensaver playlist ─────────────────────────────────────
// Reads saver.json next to index.html if present:
//   { "scenes": ["forest:rainforest", "farm:wheat", …], "minutes": 3, "fps": 30,
//     "dayStart": 6.5, "dayEnd": 18.5, "cycleSpeed": 0.6, "rain": 0.12 }
const DEFAULT_PLAYLIST = ['forest:rainforest', 'farm:wheat', 'forest:indian', 'farm:mustard', 'forest:coastal', 'farm:rice', 'forest:himalayan', 'farm:sunflower', 'farm:sugarcane'];
const FOREST_KEYS = ['rainforest', 'indian', 'himalayan', 'coastal', 'arid'];
// keep only entries we can play; anything else is dropped with a warning
function validPlaylist(list) {
  if (!Array.isArray(list)) return [];
  return list.filter((e) => {
    const [kind, key] = typeof e === 'string' ? e.split(':') : [];
    const ok = (kind === 'forest' && FOREST_KEYS.includes(key)) || (kind === 'farm' && !!FARMS[key]) || (kind === 'garden' && !key);
    if (!ok) console.warn('saver.json: skipping unknown scene', e);
    return ok;
  });
}
const num = (v, d, lo, hi) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
async function runSaver() {
  let cfg = {};
  try { const r = await fetch('saver.json', { cache: 'no-store' }); if (r.ok) cfg = await r.json(); } catch (e) { console.warn('saver.json unreadable, using defaults', e); }
  if (!cfg || typeof cfg !== 'object') cfg = {};
  let scenes = validPlaylist(cfg.scenes);
  if (!scenes.length) scenes = DEFAULT_PLAYLIST; // empty or invalid playlist: play the defaults rather than a black screen
  const minutes = num(cfg.minutes, 3, 0.1, 240);
  let d0 = num(cfg.dayStart, 6.5, 0, 23), d1 = num(cfg.dayEnd, 18.5, 1, 24);
  if (d1 - d0 < 1.5) { d0 = 6.5; d1 = 18.5; }
  const fade = document.createElement('div');
  fade.style.cssText = 'position:fixed;inset:0;background:#000;opacity:1;transition:opacity 2.5s;pointer-events:none;z-index:50;display:flex;align-items:center;justify-content:center;color:#9aa894;font:15px ui-sans-serif,system-ui,sans-serif;letter-spacing:0.04em';
  document.body.appendChild(fade);
  document.body.style.cursor = 'none';
  // loading status on the black screen, and to the macOS saver's log
  const say = (msg, level = 'status') => { fade.textContent = msg; window.__forestPost?.(level, msg); };
  const progress = setInterval(() => { const m = jungleProgress || fieldsProgress; if (m && fade.style.opacity !== '0') say('Forest · ' + m); }, 500);
  let first = true;
  saverFps.value = num(cfg.fps, 30, 10, 60);
  if (params.get('preview') === '1') saverFps.value = 15;
  state.cycleSpeed = num(cfg.cycleSpeed, 0.6, 0, 10);
  state.dayCycle = true;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const fadeTo = (o, ms) => { fade.style.transition = `opacity ${ms / 1000}s`; fade.style.opacity = String(o); return sleep(ms); };
  // Show a farm briefly while the first forest grows, then play the configured
  // order. Keep the current scene visible while the next forest is prepared.
  const farmAt = scenes.findIndex((e) => e.startsWith('farm:'));
  let warmingUp = scenes[0].startsWith('forest:') && farmAt > 0;
  let i = warmingUp ? farmAt : 0;
  let prepared = null; // { key, promise → Jungle | null }
  const prepareForest = (key) => {
    if (jungle.type === key && jungle.variants.length) return null; // the current forest already fits
    const j = new Jungle({ scene, renderer, baker, env, grow });
    const promise = j.buildVariants(null, key)
      .then(() => { j.place({ radius: state.jungleRadius, density: state.jungleDensity }); return j; })
      .catch((e) => {
        j.dispose();
        console.error('saver: preparing forest failed', key, e);
        return null;
      });
    return { key, promise };
  };
  for (;;) {
    const [kind, key] = scenes[i].split(':');
    const nextForest = kind === 'forest' && prepared?.key === key ? await prepared.promise : null;
    if (!first) await fadeTo(1, 1200);
    say('Forest · ' + (kind === 'farm' ? FARMS[key].label : kind === 'garden' ? 'Plants garden' : key + ' forest'));
    // light: a random daytime hour; weather: mostly fair, sometimes rain
    if (state.hours < d0 || state.hours > d1 - 0.5) state.hours = d0 + Math.random() * (d1 - d0 - 1);
    const wr = Math.random();
    state.weather = wr < num(cfg.rain, 0.12, 0, 1) ? 'rain' : wr < 0.3 ? 'overcast' : wr < 0.5 ? 'hazy' : 'clear';
    applyConditions();
    setWindPreset(WEATHER_WIND[state.weather] || (Math.random() < 0.5 ? 'breeze' : 'windy'));
    try {
      if (kind === 'farm' && FARMS[key]) {
        state.crop = key;
        state.cropStage = PLANTS[key].stages && Math.random() < 0.35 ? 'green' : 'ripe';
        if (state.mode !== 'Farm') await setMode('Farm'); else { await buildFields(); buildSkirt(); }
        cameraView('Over the crop');
      } else if (kind === 'garden') {
        await setMode('Garden');
      } else {
        state.forestType = key;
        if (nextForest) {
          const old = jungle;
          jungle = nextForest;
          old.dispose();
        }
        prepared = null;
        await setMode('Jungle'); // grows the forest here only if nothing was prepared
        env.ground.material.color.set(GROUND_TINT[state.forestType] ?? 0x8a7a5a);
        cameraView('Canopy flyover');
      }
    } catch (e) { console.error('saver scene failed', scenes[i], e); }
    fade.textContent = '';
    await fadeTo(0, first ? 700 : 1500);
    if (first) { first = false; window.__forestPost?.('ready', 'first scene up'); }
    // grow the next forest while this scene plays
    const next = warmingUp ? 0 : (i + 1) % scenes.length;
    const [nk, nkey] = scenes[next].split(':');
    if (nk === 'forest' && !prepared) prepared = prepareForest(nkey);
    if (warmingUp) {
      warmingUp = false;
      i = next;
      continue; // switch as soon as the first forest is ready
    }
    // keep the sun inside the daytime window
    const end = performance.now() + minutes * 60000;
    while (performance.now() < end) {
      await sleep(1000);
      if (state.hours > d1) { state.hours = d0; applyConditions(); }
    }
    i = next;
  }
}
if (SAVER) runSaver();

