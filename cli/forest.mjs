#!/usr/bin/env node
// forest CLI: grow trees with the same generator as the web app and save them
// as local files (GLB or OBJ, with PNG textures), no browser needed.
//
//   node cli/forest.mjs list
//   node cli/forest.mjs gen mango --age 60 --seed 7 --out trees/
//   node cli/forest.mjs gen mango neem peepal --lods all --format glb
//   node cli/forest.mjs gen --all --age 40 --out trees/
//
// Run `node cli/forest.mjs help` for every option.
import { addFlowers, flowerColor } from '../src/flowers.js';
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { installCanvasShim } from './canvas2d.mjs';
installCanvasShim();
const { SPECIES, SPECIES_LIST, speciesDefaults, sp } = await import('../src/species.js');
const { PLANTS, SHRUBS } = await import('../src/plants.js');
const { poseTree, physicsControls, physicsOptions } = await import('../src/tree-physics.js');
const { growTree } = await import('../src/growth.js');
const { meshTree, detailFromQuality, qualityForTarget } = await import('../src/mesher.js');
const { fruitSkin, barkTextures, leafAtlas } = await import('../src/textures.js');
const { GLBWriter } = await import('./glb.mjs');
const { encodePNG } = await import('./png.mjs');

const HELP = `forest — procedural tree generator (CLI)

Usage
  forest list                         list trees, shrubs, grasses, herbs and crops
  forest gen <species...> [options]   grow trees or shrubs and write files
  forest gen --all [options]          every tree species
  forest plant <plant...> [options]   grasses, herbs and crops (wheat, rice, sugarcane…)

Options
  --age <years>        tree age, 1–100 (default 60)
  --seed <n>           random seed (default 1234); several trees: seed, seed+1, …
  --count <n>          instances per species, positive integer (default 1)
  --season <s>         spring | summer | autumn | winter (default summer)
  --lods <l>           0 (full detail, default), 1, 2 or 3; all = one GLB with LOD1–3 linked
                       to LOD0 through MSFT_lod (viewers without LOD support show LOD0 only);
                       split = one file per LOD (OBJ always splits)
  --tris <n>           cap the full-detail mesh at about n triangles
  --format <f>         glb (default) or obj (writes .obj + .mtl + PNGs)
  --tex <px>           bark texture size (default 512; leaf atlas is 2×)
  --physics            bake gravity and bending into all tree LODs
  --gravity <m/s²>     --density <kg/m³>    --stiffness <GPa>
  --reinforcement <0–100>  growth response to bending load (default 70)
  --leaf-mass <x>      --fruit-mass <x>     --rain <0–100>
  --no-leaves          bark only          --no-fruit   leave out fruit and flowers
  --out <dir>          output folder (default ./trees)
  --json               also write a .json with the tree's stats and parameters
  --quiet              less output
  --stage <s>          crops only: ripe (default) or green

Examples
  forest gen mango --age 40 --seed 7
  forest gen banyan peepal --lods all --out exports/
  forest gen coconut --count 5 --format obj
`;

// ── args ────────────────────────────────────────────────────
const argv = process.argv.slice(2);
const cmd = argv[0] && !argv[0].startsWith('-') ? argv.shift() : 'help';
const opt = { stage: 'ripe', ageSet: false, age: 60, seed: 1234, count: 1, season: 'summer', lods: '0', format: 'glb', tex: 512, out: 'trees', leaves: true, fruit: true, json: false, quiet: false, all: false, tris: 0 };
const names = [];
const physics = {};
const physicsFlags = Object.fromEntries(Object.keys(physicsControls).map(id=>['--'+id.replace('Mass','-mass'),id]));
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  const val = () => { const v = argv[++i]; if (v === undefined) fail(`${a} needs a value`); return v; };
  if (a === '--age') { opt.age = +val(); opt.ageSet = true; }
  else if (a === '--stage') opt.stage = val();
  else if (a === '--seed') opt.seed = +val();
  else if (a === '--count') {
    opt.count = +val();
    if (!Number.isSafeInteger(opt.count) || opt.count < 1) fail('--count must be a positive integer');
  }
  else if (a === '--season') opt.season = val();
  else if (a === '--lods' || a === '--lod') opt.lods = val();
  else if (a === '--tris') opt.tris = +val();
  else if (a === '--format') opt.format = val().toLowerCase();
  else if (a === '--tex') opt.tex = +val();
  else if (a === '--out' || a === '-o') opt.out = val();
  else if (a === '--physics') physics.enabled = true;
  else if (Object.hasOwn(physicsFlags,a)) {
    const id = physicsFlags[a], [,min,max] = physicsControls[id];
    const v = Number(val());
    if (!Number.isFinite(v) || v<min || v>max) fail(a+' must be between '+min+' and '+max);
    physics[id] = v;
    physics.enabled = true;
  }
  else if (a === '--no-leaves') opt.leaves = false;
  else if (a === '--no-fruit') opt.fruit = false;
  else if (a === '--json') opt.json = true;
  else if (a === '--quiet' || a === '-q') opt.quiet = true;
  else if (a === '--all') opt.all = true;
  else if (a === '-h' || a === '--help') { console.log(HELP); process.exit(0); }
  else if (a.startsWith('-')) fail(`unknown option ${a}`);
  else names.push(a.toLowerCase());
}
function fail(msg) { console.error(`forest: ${msg}\n\nRun "forest help" for usage.`); process.exit(1); }

if (cmd === 'help') { console.log(HELP); process.exit(0); }
if (cmd === 'list') {
  console.log('Trees (forest gen):');
  for (const k of SPECIES_LIST) console.log('  ' + k.padEnd(14), SPECIES[k].label);
  console.log('\nShrubs (forest gen):');
  for (const k of Object.keys(SHRUBS)) console.log('  ' + k.padEnd(14), SHRUBS[k].label);
  for (const [cat, title] of [['grass', 'Grasses'], ['herb', 'Herbs'], ['crop', 'Field crops']]) {
    console.log(`\n${title} (forest plant):`);
    for (const k of Object.keys(PLANTS).filter((x) => PLANTS[x].cat === cat)) console.log('  ' + k.padEnd(14), PLANTS[k].label);
  }
  process.exit(0);
}
if (cmd === 'plant') { fs.mkdirSync(opt.out, { recursive: true }); await plantCmd(); process.exit(0); }
if (cmd !== 'gen') fail(`unknown command "${cmd}"`);
const list = opt.all ? SPECIES_LIST : names;
if (!list.length) fail('name at least one species (see "forest list"), or use --all');
for (const n of list) if (!SPECIES[n] && !SHRUBS[n]) fail(PLANTS[n] ? `"${n}" is a plant: use "forest plant ${n}"` : `no species "${n}" (see "forest list")`);
if (!['glb', 'obj'].includes(opt.format)) fail('--format must be glb or obj');
if (!['spring', 'summer', 'autumn', 'winter'].includes(opt.season)) fail('--season must be spring, summer, autumn or winter');
// same range as the app's age slider; growth is tuned (stepsAt100) up to 100
if (!(opt.age >= 1 && opt.age <= 100)) fail('--age must be between 1 and 100');
if (!['0', '1', '2', '3', 'all', 'split'].includes(String(opt.lods))) fail('--lods must be 0, 1, 2, 3, all or split');
const lodSet = opt.lods === 'all' || opt.lods === 'split' ? [0, 1, 2, 3] : [Math.min(3, Math.max(0, +opt.lods | 0))];
fs.mkdirSync(opt.out, { recursive: true });

// ── same per-season tweaks as the web app ───────────────────
function meshParams(P) {
  const p = structuredClone(P);
  p.showLeaves = opt.leaves;
  p.leaf.blossom = flowerColor(P,opt.season==='autumn' ? 'summer' : opt.season);
  if (opt.season === 'spring' && p.leaf.type === 'broad') p.leaf.size *= 0.85;
  if (!opt.fruit) { p.fruit = null; p.leaf.blossom = null; }
  return p;
}
function seasonLeafColor(P) {
  const c = new THREE.Color(P.leaf.color);
  if (opt.season === 'spring' && P.leaf.type === 'broad') c.lerp(new THREE.Color('#a8c84a'), 0.35);
  if (opt.season === 'autumn' && P.leaf.type === 'broad') c.set('#d29a3a');
  return '#' + c.getHexString();
}
const LOD_TARGETS = [Infinity, 30000, 9000, 2500];
const pngOf = (canvas) => encodePNG(canvas.rgba(), canvas.width, canvas.height);

// ── generate ────────────────────────────────────────────────
const t00 = Date.now();
let written = 0;
for (const name of list) {
  for (let n = 0; n < opt.count; n++) {
    const seed = opt.seed + n;
    const t0 = Date.now();
    const shrub = SHRUBS[name];
    const P = shrub ? sp(name, shrub.label, structuredClone(shrub.over)) : speciesDefaults(name);
    if (shrub) P.leaf.blossom = P.leaf.flowers;
    const age = shrub && !opt.ageSet ? shrub.age : opt.age;
    if (physics.enabled) P.physics = physicsOptions(physics,name);
    const rest = growTree(structuredClone(P), age, seed);
    const p = meshParams(P);
    const mopts = { seed, season: opt.season };
    const sk = poseTree(rest,p,mopts);
    const lods = [];
    for (const k of lodSet) {
      const target = k === 0 && opt.tris > 0 ? opt.tris : LOD_TARGETS[k];
      const previous = lods.at(-1);
      // A capped LOD0 may already fit the next budget. Keep the level and
      // its switch distance, but never introduce a more expensive mesh.
      let mesh = previous;
      if (!previous || target < previous.tris) {
        const q = Number.isFinite(target) ? qualityForTarget(sk, p, target, mopts).q : 1;
        const candidate = meshTree(sk, p, detailFromQuality(q), mopts);
        if (k===0 && !opt.tris) addFlowers(candidate,p,seed);
        if (!previous || candidate.tris <= previous.tris) mesh = candidate;
      }
      lods.push({ ...mesh, k });
    }
    // textures (procedural, same code as the browser)
    const bark = barkTextures(P.bark.style, P.bark.tint, P.bark.depth, opt.tex);
    const blossom = p.leaf.blossom;
    const atlas = opt.leaves ? leafAtlas(P.leaf, seasonLeafColor(P), blossom, opt.tex * 2) : null;
    const base = `${name}_${seed}_${age}y${opt.season !== 'summer' ? '_' + opt.season : ''}${opt.lods === 'all' && opt.format === 'glb' ? '_lods' : ''}`;
    const skin = p.showFruit && p.fruit && fruitSkin(p.name);
    const tex = { fruit:skin ? pngOf(skin.image) : null, barkMap: pngOf(bark.map.image), barkNormal: pngOf(bark.normalMap.image), leaves: atlas ? pngOf(atlas.canvas) : null };
    // one file per LOD for 'split', and for OBJ (which has no way to mark
    // LODs, so a single file would show all four overlapping)
    const split = lods.length > 1 && (opt.lods === 'split' || opt.format === 'obj');
    const groups = split ? lods.map((l) => [`${base}_lod${l.k}`, [l]]) : [[base, lods]];
    const files = groups.flatMap(([b, ls]) => (opt.format === 'glb' ? writeGLB(b, ls, tex, { name, seed, sk, age }) : writeOBJ(b, ls, tex)));
    if (opt.json) {
      const stats = {
        species: name, label: P.label, seed, age, season: opt.season,
        height_m: +sk.height.toFixed(2), crown_diameter_m: +(sk.extent * 2).toFixed(2), trunk_diameter_cm: Math.round(sk.radius[0] * 200),
        internodes: sk.count, lods: lods.map((l) => ({ lod: l.k, triangles: l.tris, leafCards: l.leafCount, fruit: l.fruitCount || 0 })), params: P,
      };
      const f = path.join(opt.out, base + '.json');
      fs.writeFileSync(f, JSON.stringify(stats, null, 2));
      files.push(f);
    }
    written += files.length;
    if (!opt.quiet) {
      console.log(`${P.label.padEnd(26)} seed ${String(seed).padEnd(6)} ${sk.height.toFixed(1).padStart(5)} m  trunk ${String(Math.round(sk.radius[0] * 200)).padStart(3)} cm  ` +
        `${lods.map((l) => `L${l.k} ${(l.tris / 1000).toFixed(1)}k`).join(' ')} tris  ${((Date.now() - t0) / 1000).toFixed(1)} s  → ${files[0]}`);
    }
    for (const g of new Set(lods.flatMap((l) => [l.branches, l.leaves, l.fruit, l.flowers]))) g?.dispose();
  }
}
if (!opt.quiet) console.log(`\n${written} file(s) in ${path.resolve(opt.out)} (${((Date.now() - t00) / 1000).toFixed(1)} s)`);

async function plantCmd() {
  const { buildPlant } = await import('../src/plants.js');
  const list = names;
  if (!list.length) fail('name at least one plant (see "forest list")');
  for (const n of list) if (!PLANTS[n]) fail(SPECIES[n] || SHRUBS[n] ? `"${n}" is a tree or shrub: use "forest gen ${n}"` : `no plant "${n}" (see "forest list")`);
  if (!['ripe', 'green'].includes(opt.stage)) fail('--stage must be ripe or green');
  let written = 0;
  for (const name of list) for (let n = 0; n < opt.count; n++) {
    const seed = opt.seed + n;
    const g = buildPlant(name, { seed, stage: opt.stage });
    const stageTag = PLANTS[name].stages ? '_' + opt.stage : '';
    const base = `${name}_${seed}${stageTag}`;
    let f;
    if (opt.format === 'glb') {
      const w = new GLBWriter();
      const mat = w.material({ name: 'plant', pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, 1], metallicFactor: 0, roughnessFactor: 0.85 }, doubleSided: true });
      const m = w.mesh(name, g, mat);
      const root = w.node({ name: base, mesh: m, extras: { generator: 'forest plant generator', plant: name, seed, stage: opt.stage, height: PLANTS[name].h } });
      f = path.join(opt.out, base + '.glb');
      fs.writeFileSync(f, w.toBuffer([root]));
    } else {
      const a = g.attributes, P = a.position.array, N = a.normal.array, C = a.color.array, I = g.index.array, lines = [`# forest plant generator: ${PLANTS[name].label}`, `o ${name}`];
      for (let i = 0; i < a.position.count; i++) lines.push(`v ${P[i * 3].toFixed(4)} ${P[i * 3 + 1].toFixed(4)} ${P[i * 3 + 2].toFixed(4)} ${C[i * 3].toFixed(3)} ${C[i * 3 + 1].toFixed(3)} ${C[i * 3 + 2].toFixed(3)}`);
      for (let i = 0; i < a.normal.count; i++) lines.push(`vn ${N[i * 3].toFixed(4)} ${N[i * 3 + 1].toFixed(4)} ${N[i * 3 + 2].toFixed(4)}`);
      for (let t = 0; t < I.length; t += 3) lines.push(`f ${I[t] + 1}//${I[t] + 1} ${I[t + 1] + 1}//${I[t + 1] + 1} ${I[t + 2] + 1}//${I[t + 2] + 1}`);
      f = path.join(opt.out, base + '.obj');
      fs.writeFileSync(f, lines.join('\n') + '\n');
    }
    written++;
    if (!opt.quiet) console.log(`${PLANTS[name].label.padEnd(34)} seed ${String(seed).padEnd(6)} ${(g.index.count / 3 / 1000).toFixed(1)}k tris  → ${f}`);
    g.dispose();
  }
  if (!opt.quiet) console.log(`\n${written} file(s) in ${path.resolve(opt.out)}`);
}

function writeGLB(base, lods, tex, meta) {
  const w = new GLBWriter();
  const barkMat = w.material({
    name: 'bark', pbrMetallicRoughness: { baseColorTexture: { index: w.image(tex.barkMap, 'bark_albedo') }, metallicFactor: 0, roughnessFactor: 0.95 },
    normalTexture: { index: w.image(tex.barkNormal, 'bark_normal') },
  });
  const leafMat = tex.leaves ? w.material({
    name: 'leaves', pbrMetallicRoughness: { baseColorTexture: { index: w.image(tex.leaves, 'leaf_atlas') }, metallicFactor: 0, roughnessFactor: 0.88 },
    alphaMode: 'MASK', alphaCutoff: 0.5, doubleSided: true,
  }) : -1;
  const flowerMat = lods.some(l=>l.flowers) ? w.material({ name:'flowers', doubleSided:true, pbrMetallicRoughness:{metallicFactor:0,roughnessFactor:.67} }) : -1;
  const fruitMat = w.material({ name: 'fruit', pbrMetallicRoughness: { baseColorTexture: tex.fruit ? { index:w.image(tex.fruit,'fruit_skin') } : undefined, baseColorFactor: [1, 1, 1, 1], metallicFactor: 0, roughnessFactor: 0.5 } });
  const H = meta.sk.height;
  // switch distances in tree heights, and the matching MSFT_lod screen
  // coverage (bounding height / view height at a 60° vertical FOV)
  const DIST = [0, 1.6, 3.5, 7];
  const cover = (k) => (k < 3 ? +(1 / (2 * DIST[k + 1] * Math.tan(Math.PI / 6))).toFixed(4) : 0);
  const lodNodes = lods.map((l) => {
    const kids = [];
    const add = (part, g, mat) => { if (!g || mat < 0) return; const m = w.mesh(`LOD${l.k}_${part}`, g, mat); if (m !== null) kids.push(w.node({ name: `LOD${l.k}_${part}`, mesh: m })); };
    add('branches', l.branches, barkMat);
    add('leaves', l.leaves, leafMat);
    add('flowers', l.flowers, flowerMat);
    add('fruit', l.fruit, fruitMat);
    return w.node({ name: `LOD${l.k}`, children: kids, extras: { lodLevel: l.k, switchDistance: +(DIST[l.k] * H).toFixed(2), triangles: l.tris } });
  });
  // Several LODs in one file: only the first is in the scene. The others hang
  // off it through MSFT_lod, so viewers without LOD support show one tree
  // (not four overlapping copies) and engines that read MSFT_lod (Babylon.js,
  // three.js via plugin, Unity glTFast…) can switch between them.
  if (lodNodes.length > 1) {
    const n0 = w.json.nodes[lodNodes[0]];
    n0.extensions = { MSFT_lod: { ids: lodNodes.slice(1) } };
    n0.extras.MSFT_screencoverage = lods.map((l) => cover(l.k));
    (w.json.extensionsUsed ||= []).push('MSFT_lod');
  }
  const root = w.node({ name: base, children: [lodNodes[0]], extras: { generator: 'forest tree generator', species: meta.name, seed: meta.seed, age: meta.age, season: opt.season, height: +H.toFixed(2), lods: lods.map((l) => `LOD${l.k}`) } });
  const f = path.join(opt.out, base + '.glb');
  fs.writeFileSync(f, w.toBuffer([root]));
  return [f];
}

function writeOBJ(base, lods, tex) {
  const files = [];
  const png = (key, buf) => { const f = path.join(opt.out, `${base}_${key}.png`); fs.writeFileSync(f, buf); files.push(f); return path.basename(f); };
  const barkA = png('bark', tex.barkMap), barkN = png('bark_normal', tex.barkNormal);
  const leafA = tex.leaves ? png('leaves', tex.leaves) : null;
  const mtl = [`newmtl bark\nKd 1 1 1\nmap_Kd ${barkA}\nnorm ${barkN}\nmap_Bump ${barkN}`];
  if (leafA) mtl.push(`newmtl leaves\nKd 1 1 1\nmap_Kd ${leafA}\nmap_d ${leafA}`);
  if (lods.some(l=>l.flowers)) mtl.push('newmtl flowers\nKd 1 1 1');
  mtl.push(tex.fruit ? 'newmtl fruit\nKd 1 1 1\nmap_Kd '+png('fruit',tex.fruit) : 'newmtl fruit\nKd 0.8 0.6 0.2');
  const mtlFile = path.join(opt.out, base + '.mtl');
  fs.writeFileSync(mtlFile, mtl.join('\n\n') + '\n');
  const out = [`# forest tree generator\nmtllib ${path.basename(mtlFile)}`];
  let vBase = 1;
  for (const l of lods) {
    for (const [part, g, mat] of [['branches', l.branches, 'bark'], ['leaves', leafA ? l.leaves : null, 'leaves'], ['flowers', l.flowers, 'flowers'], ['fruit', l.fruit, 'fruit']]) {
      const a = g?.attributes;
      if (!a?.position?.count) continue;
      out.push(`o LOD${l.k}_${part}\nusemtl ${mat}`);
      const P = a.position.array, N = a.normal?.array, U = a.uv?.array, C = a.color?.array, n = a.position.count, lines = [];
      for (let i = 0; i < n; i++) lines.push(C ? `v ${P[i * 3].toFixed(4)} ${P[i * 3 + 1].toFixed(4)} ${P[i * 3 + 2].toFixed(4)} ${C[i * 3].toFixed(3)} ${C[i * 3 + 1].toFixed(3)} ${C[i * 3 + 2].toFixed(3)}` : `v ${P[i * 3].toFixed(4)} ${P[i * 3 + 1].toFixed(4)} ${P[i * 3 + 2].toFixed(4)}`);
      if (U) for (let i = 0; i < n; i++) lines.push(`vt ${U[i * 2].toFixed(5)} ${U[i * 2 + 1].toFixed(5)}`);
      if (N) for (let i = 0; i < n; i++) lines.push(`vn ${N[i * 3].toFixed(4)} ${N[i * 3 + 1].toFixed(4)} ${N[i * 3 + 2].toFixed(4)}`);
      const I = g.index ? g.index.array : null, tri = I ? I.length / 3 : n / 3;
      for (let t = 0; t < tri; t++) {
        const f = [0, 1, 2].map((j) => (I ? I[t * 3 + j] : t * 3 + j) + vBase);
        lines.push('f ' + f.map((x) => (U && N ? `${x}/${x}/${x}` : N ? `${x}//${x}` : `${x}`)).join(' '));
      }
      out.push(lines.join('\n'));
      vBase += n;
    }
  }
  const f = path.join(opt.out, base + '.obj');
  fs.writeFileSync(f, out.join('\n') + '\n');
  return [f, mtlFile, ...files];
}
