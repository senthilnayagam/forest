import { addFlowers, flowerMaterial } from './flowers.js';
// Plants garden (a showcase of grasses, herbs, shrubs and crops in labelled
// beds) and farms (a whole field of one crop).
//
// Farms are drawn in three rings around the camera, dissolving into each
// other with the same dither fade the forest uses:
//   near  (< NEAR m)  full plant geometry
//   mid   (< MID m)   lighter plants (fewer stalks and leaves)
//   far               per-row "hedge" cards and a top carpet, both textured
//                     from orthographic bakes of the real plants
import * as THREE from 'three';
import { PLANTS, SHRUBS, CATEGORIES, buildPlant, plantMaterial } from './plants.js';
import { patchWind, windDepthMaterial } from './wind.js';
import { sp } from './species.js';
import { meshTree, detailFromQuality, qualityForTarget } from './mesher.js';
import { barkTextures, leafAtlas } from './textures.js';
import { makeRng, hashSeed } from './rng.js';

// crop layout: row spacing, plant spacing (m), field size, soil
export const FARMS = {
  wheat: { rs: 0.24, ps: 0.26, W: 130, D: 90, soil: '#9a7a52', label: 'Wheat field (Punjab)' },
  rice: { rs: 0.24, ps: 0.22, W: 110, D: 80, soil: '#5a5040', water: true, label: 'Rice paddy (Kerala)' },
  sugarcane: { rs: 1.1, ps: 0.8, W: 90, D: 70, soil: '#8a6a48', label: 'Sugarcane field (UP)' },
  maize: { rs: 0.7, ps: 0.3, W: 110, D: 80, soil: '#8a6a48', label: 'Maize field' },
  bajra: { rs: 0.5, ps: 0.4, W: 110, D: 80, soil: '#b89468', label: 'Pearl millet (Rajasthan)' },
  mustard: { rs: 0.32, ps: 0.28, W: 130, D: 90, soil: '#9a7a52', label: 'Mustard in bloom (Punjab)' },
  cotton: { rs: 0.8, ps: 0.55, W: 110, D: 80, soil: '#6a5a4a', label: 'Cotton field (Gujarat)' },
  sunflower: { rs: 0.6, ps: 0.4, W: 110, D: 80, soil: '#8a6a48', label: 'Sunflower field (Karnataka)' },
  chilli: { rs: 0.6, ps: 0.45, W: 100, D: 70, soil: '#8a5a3a', label: 'Chilli field (Andhra)' },
};

const BAND = 1.5;
const NEAR_TRIS = 1.1e6, MID_TRIS = 0.8e6; // per-frame budgets the ring radii are sized to
const VARIANTS = 4;

function labelSprite(text, sub) {
  const cv = document.createElement('canvas');
  cv.width = 512; cv.height = 128;
  const g = cv.getContext('2d');
  g.fillStyle = 'rgba(20,26,18,0.72)';
  g.beginPath(); g.roundRect?.(8, 8, 496, 112, 22) ?? g.rect(8, 8, 496, 112); g.fill();
  g.fillStyle = '#f4f7ee'; g.font = '600 40px system-ui, sans-serif'; g.textAlign = 'center';
  g.fillText(text, 256, sub ? 58 : 78);
  if (sub) { g.fillStyle = '#c8d4bc'; g.font = '28px system-ui, sans-serif'; g.fillText(sub, 256, 100); }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthWrite: false, transparent: true }));
  s.scale.set(2.2, 0.55, 1);
  s.renderOrder = 10;
  return s;
}

function soilTexture(hex, furrowEvery = 0, water = false) {
  const S = 256, cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const g = cv.getContext('2d');
  const c = new THREE.Color(hex);
  g.fillStyle = '#' + c.getHexString(); g.fillRect(0, 0, S, S);
  const rng = makeRng(7);
  for (let i = 0; i < 2600; i++) {
    const k = 0.8 + rng.next() * 0.4;
    g.fillStyle = '#' + c.clone().multiplyScalar(k).getHexString();
    g.fillRect(rng.next() * S, rng.next() * S, 1 + rng.next() * 3, 1 + rng.next() * 3);
  }
  if (furrowEvery) for (let y = 0; y < S; y += furrowEvery) {
    g.fillStyle = '#' + c.clone().multiplyScalar(0.72).getHexString(); g.fillRect(0, y, S, furrowEvery * 0.35);
    g.fillStyle = '#' + c.clone().multiplyScalar(1.12).getHexString(); g.fillRect(0, y + furrowEvery * 0.55, S, furrowEvery * 0.2);
  }
  if (water) { g.globalAlpha = 0.25; g.fillStyle = '#4a5a48'; g.fillRect(0, 0, S, S); g.globalAlpha = 1; }
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

export class Fields {
  constructor({ scene, renderer, env, grow }) {
    this.scene = scene; this.renderer = renderer; this.env = env; this.grow = grow;
    this.group = new THREE.Group();
    this.group.visible = false;
    scene.add(this.group);
    this.kind = null; this.key = null;
    this.disposables = [];
    this.farm = null;
    this.spots = []; // garden plot centres for the camera tour
  }

  clear() {
    for (const o of [...this.group.children]) this.group.remove(o);
    for (const d of this.disposables) d.dispose?.();
    this.disposables = [];
    this.farm = null; this.spots = []; this.kind = null; this.key = null;
  }
  _keep(...xs) { this.disposables.push(...xs); return xs[0]; }

  _plantMats(H) {
    const treeH = { value: Math.max(0.3, H) };
    const mat = this._keep(plantMaterial(patchWind, treeH));
    const depth = this._keep(windDepthMaterial(null, treeH));
    return { mat, depth };
  }

  // instanced patch of a plant over a rectangle, in jittered rows
  _patch(key, cx, cz, w, d, { stage = 'ripe', spacing, rows } = {}) {
    const def = PLANTS[key];
    const rs = rows || spacing || def.spacing, ps = spacing || def.spacing;
    const { mat, depth } = this._plantMats(def.h);
    const rng = makeRng(hashSeed('patch', key, cx, cz));
    const geos = Array.from({ length: 3 }, (_, i) => this._keep(buildPlant(key, { seed: i + 1, stage })));
    const pts = [];
    for (let z = -d / 2 + rs / 2; z < d / 2; z += rs) for (let x = -w / 2 + ps / 2; x < w / 2; x += ps) pts.push([cx + x + rng.signed() * ps * 0.25, cz + z + rng.signed() * rs * 0.2]);
    const meshes = geos.map((g) => new THREE.InstancedMesh(g, mat, pts.length));
    const counts = [0, 0, 0], m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3();
    for (const [x, z] of pts) {
      const k = Math.floor(rng.next() * 3);
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rng.next() * Math.PI * 2);
      s.setScalar(0.85 + rng.next() * 0.3);
      m.compose(new THREE.Vector3(x, 0, z), q, s);
      meshes[k].setMatrixAt(counts[k]++, m);
    }
    meshes.forEach((im, k) => { im.count = counts[k]; im.castShadow = true; im.receiveShadow = true; im.customDepthMaterial = depth; this.group.add(im); });
    return meshes;
  }

  async _shrub(key, x, z) {
    const def = SHRUBS[key];
    const p = sp(key, def.label, structuredClone(def.over));
    p.showLeaves = true;
    p.leaf.blossom = p.leaf.flowers;
    const sk = await this.grow(p, def.age, 3);
    const opts = { seed: 3, season: 'summer' };
    const { q } = qualityForTarget(sk, p, 40000, opts);
    const lod = meshTree(sk, p, detailFromQuality(q), opts);
    addFlowers(lod,p,3,26000);
    const treeH = { value: Math.max(1, sk.height) };
    const bark = barkTextures(p.bark.style, p.bark.tint, p.bark.depth, 256);
    const atlas = leafAtlas(p.leaf, p.leaf.color, p.leaf.blossom);
    const bm = this._keep(patchWind(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, map: bark.map, normalMap: bark.normalMap }), { treeH }));
    const lm = this._keep(patchWind(new THREE.MeshStandardMaterial({ vertexColors: true, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.88, envMapIntensity: 0.45, map: atlas.map }), { leaf: true, treeH }));
    const b = new THREE.Mesh(this._keep(lod.branches), bm), l = new THREE.Mesh(this._keep(lod.leaves), lm);
    b.customDepthMaterial = this._keep(windDepthMaterial(null, treeH));
    l.customDepthMaterial = this._keep(windDepthMaterial(atlas.map, treeH));
    const parts = [b,l];
    if (lod.flowers) {
      const blooms = new THREE.Mesh(this._keep(lod.flowers),this._keep(flowerMaterial(treeH)));
      blooms.name = key+' flowers';
      blooms.userData.flowerTargets = lod.flowerTargets;
      blooms.customDepthMaterial = b.customDepthMaterial;
      parts.push(blooms);
    }
    for (const o of parts) { o.position.set(x, 0, z); o.castShadow = o.receiveShadow = true; this.group.add(o); }
    return sk.height;
  }

  // ── garden ────────────────────────────────────────────────
  async garden(onProgress) {
    this.clear();
    this.kind = 'garden';
    const plot = 3.6, gap = 2.2, step = plot + gap;
    const rows = CATEGORIES.map(([cat]) => (cat === 'shrub' ? Object.keys(SHRUBS) : Object.keys(PLANTS).filter((k) => PLANTS[k].cat === cat)));
    const bedMat = this._keep(new THREE.MeshStandardMaterial({ map: this._keep(soilTexture('#7a5a3c', 0)), roughness: 1 }));
    const waterMat = this._keep(new THREE.MeshStandardMaterial({ color: '#4a5a4a', roughness: 0.06, metalness: 0, transparent: true, opacity: 0.85 }));
    const bedGeo = this._keep(new THREE.BoxGeometry(plot, 0.16, plot));
    const total = rows.flat().length;
    let done = 0;
    for (let r = 0; r < rows.length; r++) {
      const z = (r - (rows.length - 1) / 2) * step * 1.25;
      const [cat, catLabel] = CATEGORIES[r];
      const head = labelSprite(catLabel);
      head.position.set(-((rows[r].length + 1) / 2) * step, 1.4, z);
      head.scale.multiplyScalar(1.3);
      this.group.add(head);
      for (let i = 0; i < rows[r].length; i++) {
        const key = rows[r][i];
        const x = (i - (rows[r].length - 1) / 2) * step;
        onProgress?.(done++, total, key);
        await new Promise((res) => setTimeout(res, 0));
        let h;
        if (cat !== 'grass') {
          const bed = new THREE.Mesh(bedGeo, bedMat);
          bed.position.set(x, 0.0, z); bed.receiveShadow = true;
          this.group.add(bed);
        }
        const y0 = cat !== 'grass' ? 0.08 : 0;
        if (cat === 'shrub') {
          h = await this._shrub(key, x, z);
        } else {
          const def = PLANTS[key];
          if (def.water) {
            const w = new THREE.Mesh(this._keep(new THREE.PlaneGeometry(plot - 0.1, plot - 0.1)), waterMat);
            w.rotation.x = -Math.PI / 2; w.position.set(x, y0 + 0.02, z);
            this.group.add(w);
          }
          const sp0 = Math.max(def.spacing, Math.sqrt((plot * plot) / 60));
          const meshes = this._patch(key, x, z, plot - 0.3, plot - 0.3, { spacing: sp0 });
          for (const m of meshes) m.position.y = y0;
          h = def.h;
        }
        const label = PLANTS[key]?.label || SHRUBS[key].label;
        const m = label.match(/^(.*?)\s*\((.*)\)$/);
        const s = labelSprite(m ? m[1] : label, m ? m[2] : null);
        s.position.set(x, h + 0.9, z + plot / 2 - 0.2);
        this.group.add(s);
        this.spots.push(new THREE.Vector3(x, Math.min(h, 2.5) * 0.5, z));
      }
    }
    this.bounds = { w: 12 * step, d: rows.length * step * 1.25 };
    onProgress?.(total, total, 'done');
  }

  // ── farm ─────────────────────────────────────────────────
  // orthographic albedo bake of plants for the far LOD cards
  _bake(objects, { w, h, res = 512, top = false }) {
    const r = this.renderer, sc = new THREE.Scene();
    const basic = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
    for (const o of objects) { const c = o.clone(); c.material = basic; sc.add(c); }
    const cam = top ? new THREE.OrthographicCamera(-w / 2, w / 2, h / 2, -h / 2, 0.1, 50) : new THREE.OrthographicCamera(-w / 2, w / 2, h, 0, 0.1, 50);
    if (top) { cam.position.set(0, 20, 0); cam.lookAt(0, 0, 0); cam.up.set(0, 0, -1); cam.lookAt(0, 0, 0); } else { cam.position.set(0, 0, 10); cam.lookAt(0, 0, 0); }
    const rt = new THREE.WebGLRenderTarget(res, top ? res : res / 2, { samples: 4 });
    rt.texture.generateMipmaps = true;
    rt.texture.minFilter = THREE.LinearMipmapLinearFilter;
    rt.texture.wrapS = THREE.RepeatWrapping;
    const prev = r.getRenderTarget(), pc = new THREE.Color(), pa = r.getClearAlpha();
    r.getClearColor(pc);
    r.setRenderTarget(rt);
    r.setClearColor(0x000000, 0); r.clear();
    r.render(sc, cam);
    r.setRenderTarget(prev); r.setClearColor(pc, pa);
    basic.dispose();
    this._keep(rt);
    return rt.texture;
  }

  async farmScene(key, stage = 'ripe', onProgress) {
    this.clear();
    this.kind = 'farm'; this.key = key;
    const F = FARMS[key], def = PLANTS[key];
    const H = def.h;
    onProgress?.(0, 3, 'plants');
    await new Promise((r) => setTimeout(r, 0));
    const { mat, depth } = this._plantMats(H);
    const near = Array.from({ length: VARIANTS }, (_, i) => this._keep(buildPlant(key, { seed: i + 1, stage })));
    const lite = Array.from({ length: VARIANTS }, (_, i) => this._keep(buildPlant(key, { seed: i + 1, stage, lite: true })));

    // ground: soil (or flooded paddy) inside the field
    const soil = this._keep(soilTexture(F.soil, F.water ? 0 : Math.max(4, Math.round(256 / (8 / Math.max(F.rs, 0.25)))), F.water));
    soil.repeat.set(F.W / 8, F.D / 8);
    const ground = new THREE.Mesh(this._keep(new THREE.PlaneGeometry(F.W + 6, F.D + 6)), this._keep(new THREE.MeshStandardMaterial({ map: soil, roughness: 1 })));
    ground.rotation.x = -Math.PI / 2; ground.position.y = 0.015; ground.receiveShadow = true;
    this.group.add(ground);
    if (F.water) {
      const water = new THREE.Mesh(this._keep(new THREE.PlaneGeometry(F.W, F.D)), this._keep(new THREE.MeshStandardMaterial({ color: '#56664e', roughness: 0.05, metalness: 0, transparent: true, opacity: 0.8 })));
      water.rotation.x = -Math.PI / 2; water.position.y = 0.06;
      this.group.add(water);
      // earthen bunds dividing the paddy into plots
      const bm = this._keep(new THREE.MeshStandardMaterial({ color: '#7a6a4a', roughness: 1 }));
      const bx = this._keep(new THREE.BoxGeometry(1, 0.25, 1));
      for (let x = -F.W / 2; x <= F.W / 2 + 0.1; x += F.W / 4) { const b = new THREE.Mesh(bx, bm); b.scale.set(0.5, 1, F.D); b.position.set(x, 0.1, 0); b.receiveShadow = true; this.group.add(b); }
      for (let z = -F.D / 2; z <= F.D / 2 + 0.1; z += F.D / 3) { const b = new THREE.Mesh(bx, bm); b.scale.set(F.W, 1, 0.5); b.position.set(0, 0.1, z); b.receiveShadow = true; this.group.add(b); }
    }
    // field boundary bund + a track along one side
    const edge = this._keep(new THREE.MeshStandardMaterial({ color: '#8a7a56', roughness: 1 }));
    const track = new THREE.Mesh(this._keep(new THREE.PlaneGeometry(F.W + 30, 4)), edge);
    track.rotation.x = -Math.PI / 2; track.position.set(0, 0.02, F.D / 2 + 5); track.receiveShadow = true;
    this.group.add(track);

    // plant positions: rows along x
    onProgress?.(1, 3, 'layout');
    const rng = makeRng(hashSeed('farm', key));
    const nR = Math.floor(F.D / F.rs), nP = Math.floor(F.W / F.ps);
    const N = nR * nP;
    const X = new Float32Array(N), Z = new Float32Array(N), R = new Float32Array(N), S = new Float32Array(N), Vt = new Uint8Array(N);
    const CH = 8, cx = Math.ceil(F.W / CH), cz = Math.ceil(F.D / CH);
    const chunks = Array.from({ length: cx * cz }, () => []);
    let n = 0;
    for (let r = 0; r < nR; r++) {
      const z = -F.D / 2 + (r + 0.5) * F.rs;
      for (let k = 0; k < nP; k++) {
        if (rng.next() < 0.03) continue; // the odd gap
        const x = -F.W / 2 + (k + 0.5) * F.ps + rng.signed() * F.ps * 0.25;
        X[n] = x; Z[n] = z + rng.signed() * F.rs * 0.12; R[n] = rng.next() * Math.PI * 2; S[n] = 0.85 + rng.next() * 0.3; Vt[n] = Math.floor(rng.next() * VARIANTS);
        const ci = Math.min(cx - 1, Math.floor((x + F.W / 2) / CH)) + Math.min(cz - 1, Math.floor((z + F.D / 2) / CH)) * cx;
        chunks[ci].push(n);
        n++;
      }
    }
    const chunkIdx = chunks.map((c) => Int32Array.from(c));

    // far LOD: bake a 3 m row segment from the side, and a 2 m patch from above
    onProgress?.(2, 3, 'bake');
    await new Promise((r) => setTimeout(r, 0));
    const SEG = 3, TILE = 2;
    const rowObjs = [], topObjs = [];
    for (let x = -SEG / 2 + F.ps / 2; x < SEG / 2; x += F.ps) {
      const m = new THREE.Mesh(near[Math.floor(rng.next() * VARIANTS)]);
      m.position.set(x, 0, 0); m.rotation.y = rng.next() * Math.PI * 2; m.scale.setScalar(0.9 + rng.next() * 0.2); m.updateMatrix();
      rowObjs.push(m);
    }
    for (let z = -TILE / 2 + F.rs / 2; z < TILE / 2; z += F.rs) for (let x = -TILE / 2 + F.ps / 2; x < TILE / 2; x += F.ps) {
      const m = new THREE.Mesh(near[Math.floor(rng.next() * VARIANTS)]);
      m.position.set(x, 0, z); m.rotation.y = rng.next() * Math.PI * 2; m.updateMatrix();
      topObjs.push(m);
    }
    const sideTex = this._bake(rowObjs, { w: SEG, h: H * 1.25, res: 512 });
    const topTex = this._bake(topObjs, { w: TILE, h: TILE, res: 512, top: true });
    topTex.wrapT = THREE.RepeatWrapping;

    // card geometry: vertical quad, wind on its top edge
    const card = this._keep(new THREE.PlaneGeometry(1, 1, 1, 2));
    card.translate(0, 0.5, 0);
    const cw = [];
    for (let i = 0; i < card.attributes.position.count; i++) { const y = card.attributes.position.getY(i); cw.push(y * y * 0.35, (i % 2) * 1.3, 0, 0); }
    card.setAttribute('wind', new THREE.Float32BufferAttribute(cw, 4));
    const carpet = this._keep(new THREE.PlaneGeometry(1, 1));
    carpet.rotateX(-Math.PI / 2);
    carpet.setAttribute('wind', new THREE.Float32BufferAttribute(new Array(16).fill(0), 4));
    const treeH = { value: Math.max(0.3, H) };
    const cardMat = this._keep(patchWind(new THREE.MeshStandardMaterial({ map: sideTex, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.9 }), { leaf: true, treeH }));
    const topMat = this._keep(patchWind(new THREE.MeshStandardMaterial({ map: topTex, alphaTest: 0.35, side: THREE.DoubleSide, roughness: 0.9 }), { leaf: true, treeH }));

    const mk = (geo, material, cap, cast = true) => {
      const fade = new THREE.InstancedBufferAttribute(new Float32Array(cap), 1);
      fade.setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute('aFade', fade);
      const im = new THREE.InstancedMesh(geo, material, cap);
      im.frustumCulled = false; im.count = 0; im.castShadow = cast; im.receiveShadow = true;
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      if (cast) im.customDepthMaterial = depth;
      im.userData.fade = fade;
      this.group.add(im);
      return im;
    };
    // size the rings to the crop: a dense wheat field gets small rings,
    // widely spaced maize or sugarcane larger ones (half the disc is in view)
    const rho = 1 / (F.rs * F.ps);
    const triOf = (gs) => gs.reduce((a, g) => a + g.index.count / 3, 0) / gs.length;
    const tN = triOf(near), tM = triOf(lite);
    const NEAR = Math.min(14, Math.max(4, Math.sqrt((NEAR_TRIS * 2) / (Math.PI * rho * tN))));
    const MID = Math.min(45, Math.max(NEAR + 6, Math.sqrt((MID_TRIS * 2) / (Math.PI * rho * tM) + NEAR * NEAR)));
    const capNear = Math.ceil(Math.PI * (NEAR + BAND) ** 2 * rho / VARIANTS * 1.4) + 64;
    const capMid = Math.ceil(Math.PI * (MID + BAND) ** 2 * rho / VARIANTS * 1.2) + 64;
    const nearMeshes = near.map((g) => mk(g, mat, capNear));
    const midMeshes = lite.map((g) => mk(g, mat, capMid));
    // cards: one per row segment; carpet: one per tile
    const segsX = Math.ceil(F.W / SEG), tilesX = Math.ceil(F.W / TILE), tilesZ = Math.ceil(F.D / TILE);
    const cards = mk(card, cardMat, nR * segsX, false);
    const tops = mk(carpet, topMat, tilesX * tilesZ, false);
    this.farm = { NEAR, MID, F, H, X, Z, R, S, Vt, n, CH, cx, cz, chunkIdx, nearMeshes, midMeshes, cards, tops, nR, segsX, tilesX, tilesZ, SEG, TILE };
    this.bounds = { w: F.W, d: F.D };
    onProgress?.(3, 3, 'done');
  }

  // per-frame LOD for the farm
  update(camera) {
    const f = this.farm;
    if (!f || !this.group.visible) return;
    const cam = camera.position;
    const fwd = new THREE.Vector3(); camera.getWorldDirection(fwd);
    const fx = fwd.x, fz = fwd.z, fl = Math.hypot(fx, fz) || 1;
    const visible = (x, z, r) => { const dx = x - cam.x, dz = z - cam.z; return (dx * fx + dz * fz) / fl > -r - 2 || dx * dx + dz * dz < (r + 3) * (r + 3); };
    const camY = Math.max(0, cam.y);
    const dist = (x, z) => Math.sqrt((x - cam.x) ** 2 + (z - cam.z) ** 2 + camY * camY * 0.5);
    const cN = new Array(VARIANTS).fill(0), cM = new Array(VARIANTS).fill(0);
    const M = (im, i, x, z, rot, s, sy = s) => {
      const a = im.instanceMatrix.array, o = i * 16, c = Math.cos(rot) * s, sn = Math.sin(rot) * s;
      a[o] = c; a[o + 1] = 0; a[o + 2] = -sn; a[o + 3] = 0;
      a[o + 4] = 0; a[o + 5] = sy; a[o + 6] = 0; a[o + 7] = 0;
      a[o + 8] = sn; a[o + 9] = 0; a[o + 10] = c; a[o + 11] = 0;
      a[o + 12] = x; a[o + 13] = 0; a[o + 14] = z; a[o + 15] = 1;
    };
    // near and mid plants from the chunks around the camera
    const { NEAR, MID } = f;
    const reach = MID + BAND;
    const ci0 = Math.max(0, Math.floor((cam.x - reach + f.F.W / 2) / f.CH)), ci1 = Math.min(f.cx - 1, Math.floor((cam.x + reach + f.F.W / 2) / f.CH));
    const cj0 = Math.max(0, Math.floor((cam.z - reach + f.F.D / 2) / f.CH)), cj1 = Math.min(f.cz - 1, Math.floor((cam.z + reach + f.F.D / 2) / f.CH));
    for (let cj = cj0; cj <= cj1; cj++) for (let ci = ci0; ci <= ci1; ci++) {
      const ccx = -f.F.W / 2 + (ci + 0.5) * f.CH, ccz = -f.F.D / 2 + (cj + 0.5) * f.CH;
      if (!visible(ccx, ccz, f.CH * 0.75)) continue;
      for (const i of f.chunkIdx[ci + cj * f.cx]) {
        const d = dist(f.X[i], f.Z[i]);
        if (d > reach) continue;
        const v = f.Vt[i];
        const put = (arr, cnt, a) => { const im = arr[v]; const c = cnt[v]; if (c >= im.instanceMatrix.count) return; M(im, c, f.X[i], f.Z[i], f.R[i], f.S[i]); im.userData.fade.array[c] = a; cnt[v]++; };
        if (d < NEAR - BAND) put(f.nearMeshes, cN, 0);
        else if (d < NEAR + BAND) { const t = (d - (NEAR - BAND)) / (2 * BAND); put(f.nearMeshes, cN, Math.max(0.001, 1 - t)); put(f.midMeshes, cM, -Math.max(0.001, t)); }
        else if (d < MID - BAND) put(f.midMeshes, cM, 0);
        else { const t = (d - (MID - BAND)) / (2 * BAND); put(f.midMeshes, cM, Math.max(0.001, 1 - t)); }
      }
    }
    // far: row cards and top carpet beyond MID, dissolving in across the band
    let cc = 0, tc = 0;
    const cards = f.cards, tops = f.tops;
    const rowStep = Math.max(1, Math.round(0.3 / f.F.rs)); // very dense crops: a card every few rows is enough
    for (let r = 0; r < f.nR; r += rowStep) {
      const z = -f.F.D / 2 + (r + 0.5) * f.F.rs;
      for (let s = 0; s < f.segsX; s++) {
        const x = -f.F.W / 2 + (s + 0.5) * f.SEG;
        if (!visible(x, z, f.SEG)) continue;
        const d = dist(x, z);
        if (d < MID - BAND) continue;
        M(cards, cc, x, z, 0, f.SEG, f.H * 1.25);
        cards.userData.fade.array[cc] = d < MID + BAND ? -Math.max(0.001, (d - (MID - BAND)) / (2 * BAND)) : 0;
        cc++;
      }
    }
    for (let j = 0; j < f.tilesZ; j++) for (let i = 0; i < f.tilesX; i++) {
      const x = -f.F.W / 2 + (i + 0.5) * f.TILE, z = -f.F.D / 2 + (j + 0.5) * f.TILE;
      if (!visible(x, z, f.TILE)) continue;
      const d = dist(x, z);
      if (d < MID - BAND) continue;
      const a = tops.instanceMatrix.array, o = tc * 16;
      // a quarter-turn per tile (hashed) hides the repeat of the baked patch
      const r = ((i * 73856093) ^ (j * 19349663)) >>> 0, q = r % 4, T = f.TILE;
      const c = [1, 0, -1, 0][q] * T, sn = [0, 1, 0, -1][q] * T, fl = (r >> 3) & 1 ? -1 : 1;
      a.set([c * fl, 0, -sn * fl, 0, 0, 1, 0, 0, sn, 0, c, 0, x, f.H * 0.78, z, 1], o);
      tops.userData.fade.array[tc] = d < MID + BAND ? -Math.max(0.001, (d - (MID - BAND)) / (2 * BAND)) : 0;
      tc++;
    }
    const fin = (im, c) => { im.count = c; im.instanceMatrix.needsUpdate = true; im.userData.fade.needsUpdate = true; };
    f.nearMeshes.forEach((im, k) => fin(im, cN[k]));
    f.midMeshes.forEach((im, k) => fin(im, cM[k]));
    fin(cards, cc); fin(tops, tc);
    this.stats = { near: cN.reduce((a, b) => a + b, 0), mid: cM.reduce((a, b) => a + b, 0), cards: cc, tiles: tc, plants: f.n };
  }
}
