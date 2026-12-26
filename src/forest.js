// Forest preview: hundreds of copies of the current tree, each drawn at the
// LOD its distance calls for, with baked impostors beyond the last LOD.
import * as THREE from 'three';
import { makeRng } from './rng.js';
import { impostorMaterial, impostorGeometry } from './impostor.js';

export class Forest {
  constructor(scene) {
    this.scene = scene;
    this.group = new THREE.Group();
    this.group.name = 'forest';
    scene.add(this.group);
    this.trees = [];
    this.levels = [];
    this.stats = { counts: [], tris: 0 };
  }

  build(asset, { count, radius, seed = 3 }, materials, envShared) {
    this.dispose();
    const rng = makeRng(seed);
    const H = asset.height;
    const minGap = Math.max(3, asset.extent * 1.2);
    // jittered grid → no overlaps, natural look; keep the hero spot clear
    this.trees = [];
    const cell = minGap * 1.15;
    const n = Math.ceil((radius * 2) / cell);
    const cand = [];
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) {
        const x = -radius + (i + 0.5 + rng.signed() * 0.35) * cell;
        const z = -radius + (j + 0.5 + rng.signed() * 0.35) * cell;
        if (Math.hypot(x, z) > radius) continue;
        if (Math.hypot(x, z) < minGap * 1.5) continue;
        cand.push([x, z, rng.next()]);
      }
    cand.sort((a, b) => a[2] - b[2]);
    for (const [x, z] of cand.slice(0, count)) {
      const s = 0.8 + rng.next() * 0.4;
      const m = new THREE.Matrix4().compose(
        new THREE.Vector3(x, 0, z),
        new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rng.next() * Math.PI * 2),
        new THREE.Vector3(s, s, s),
      );
      this.trees.push({ m, p: new THREE.Vector3(x, 0, z), s });
    }
    const N = this.trees.length;
    this.levels = asset.lods.map((lod, k) => {
      const b = new THREE.InstancedMesh(lod.branches, materials.bark, N);
      const l = new THREE.InstancedMesh(lod.leaves, materials.leaf, N);
      b.castShadow = l.castShadow = k <= 1;
      b.receiveShadow = l.receiveShadow = true;
      b.customDepthMaterial = materials.barkDepth;
      l.customDepthMaterial = materials.leafDepth;
      b.frustumCulled = l.frustumCulled = false;
      b.count = l.count = 0;
      this.group.add(b, l);
      let f = null;
      if (lod.fruit?.attributes.position) {
        f = new THREE.InstancedMesh(lod.fruit, materials.fruit, N);
        f.customDepthMaterial = materials.barkDepth;
        f.receiveShadow = true;
        f.castShadow = k <= 1; f.frustumCulled = false; f.count = 0;
        this.group.add(f);
      }
      let flowers = null;
      if (lod.flowers) {
        flowers = new THREE.InstancedMesh(lod.flowers,materials.flowers,N);
        flowers.customDepthMaterial = materials.barkDepth;
        flowers.castShadow = flowers.receiveShadow = true;
        flowers.frustumCulled = false;
        flowers.count = 0;
        this.group.add(flowers);
      }
      return { b, l, f, flowers, tris: lod.tris };
    });
    if (asset.impostor) {
      const im = new THREE.InstancedMesh(impostorGeometry(asset.impostor), impostorMaterial(asset.impostor, envShared), N);
      im.frustumCulled = false;
      im.count = 0;
      this.group.add(im);
      this.imp = im;
    }
    this.H = H;
  }

  update(camera, distScale = 1) {
    if (!this.levels.length) return;
    const H = this.H;
    const th = [1.6, 3.5, 7, 13].map((x) => x * H * distScale);
    const counts = new Array(this.levels.length + 1).fill(0);
    const cam = camera.position;
    for (const t of this.trees) {
      const d = t.p.distanceTo(cam) / t.s;
      let k = 0;
      while (k < th.length && d > th[k]) k++;
      if (k >= this.levels.length) {
        if (!this.imp) k = this.levels.length - 1;
        else { this.imp.setMatrixAt(counts[this.levels.length]++, t.m); continue; }
      }
      const L = this.levels[k];
      const c = counts[k]++;
      L.b.setMatrixAt(c, t.m);
      L.l.setMatrixAt(c, t.m);
      L.f?.setMatrixAt(c, t.m); L.flowers?.setMatrixAt(c, t.m);
    }
    let tris = 0;
    this.levels.forEach((L, k) => {
      L.b.count = L.l.count = counts[k];
      L.b.instanceMatrix.needsUpdate = L.l.instanceMatrix.needsUpdate = true;
      if (L.f) { L.f.count = counts[k]; L.f.instanceMatrix.needsUpdate = true; }
      if (L.flowers) { L.flowers.count = counts[k]; L.flowers.instanceMatrix.needsUpdate = true; }
      tris += counts[k] * L.tris;
    });
    if (this.imp) {
      this.imp.count = counts[this.levels.length];
      this.imp.instanceMatrix.needsUpdate = true;
      tris += this.imp.count * 2;
    }
    this.stats = { counts, tris, total: this.trees.length };
  }

  dispose() {
    for (const o of [...this.group.children]) {
      this.group.remove(o);
      if (o === this.imp) { o.geometry.dispose(); o.material.dispose(); }
      o.dispose?.();
    }
    this.levels = [];
    this.imp = null;
  }
}
