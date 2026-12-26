// Grasses, herbs and field crops: procedural low-poly geometry with vertex
// colours and a per-vertex wind attribute (same layout the tree shader uses:
// x = bend amount, y = sway phase, z = flutter, w = flutter phase).
// Shrubs come from the tree generator itself (see SHRUBS below).
import * as THREE from 'three';
import { makeRng, hashSeed } from './rng.js';

const V3 = THREE.Vector3;
const TAU = Math.PI * 2;

// ── geometry builder ─────────────────────────────────────────
class GB {
  constructor(height) { this.p = []; this.n = []; this.c = []; this.w = []; this.i = []; this.H = Math.max(0.1, height); this.phase = 0; }
  get count() { return this.p.length / 3; }
  vert(pos, nrm, col, flex = 1, flutter = 0) {
    const h = Math.max(0, pos.y) / this.H;
    this.p.push(pos.x, pos.y, pos.z);
    this.n.push(nrm.x, nrm.y, nrm.z);
    this.c.push(col.r, col.g, col.b);
    this.w.push(h * h * flex * this.H * 0.35, this.phase, flutter, this.phase * 1.7);
    return this.count - 1;
  }
  tri(a, b, c) { this.i.push(a, b, c); }
  quad(a, b, c, d) { this.i.push(a, b, c, a, c, d); }
  // flat strip along a polyline: widths per point, folded slightly along the
  // midrib (fold > 0 raises the middle), `side` gives the blade's facing
  strip(pts, widths, side, colors, { fold = 0, flex = 1, flutter = 0 } = {}) {
    const n = pts.length, rows = [];
    for (let k = 0; k < n; k++) {
      const t = k === 0 ? pts[1].clone().sub(pts[0]) : k === n - 1 ? pts[k].clone().sub(pts[k - 1]) : pts[k + 1].clone().sub(pts[k - 1]);
      t.normalize();
      const s = side.clone().sub(t.clone().multiplyScalar(side.dot(t))).normalize();
      const nm = new V3().crossVectors(t, s).normalize();
      const hw = widths[k] / 2;
      const col = colors[k] || colors[colors.length - 1];
      if (fold > 0) {
        const up = nm.clone().multiplyScalar(hw * fold);
        rows.push([this.vert(pts[k].clone().addScaledVector(s, -hw), nm, col, flex, flutter), this.vert(pts[k].clone().add(up), nm, col, flex, flutter), this.vert(pts[k].clone().addScaledVector(s, hw), nm, col, flex, flutter)]);
      } else {
        rows.push([this.vert(pts[k].clone().addScaledVector(s, -hw), nm, col, flex, flutter), this.vert(pts[k].clone().addScaledVector(s, hw), nm, col, flex, flutter)]);
      }
    }
    for (let k = 0; k < n - 1; k++) {
      const a = rows[k], b = rows[k + 1];
      for (let j = 0; j < a.length - 1; j++) this.quad(a[j], a[j + 1], b[j + 1], b[j]);
    }
  }
  // a leaf with real thickness: a closed lens-shaped cross-section swept
  // along the midrib. `thick` is the blade thickness at each point, `rib`
  // how far the midrib bulges below it, `channel` how deep the upper surface
  // is grooved (aloe), `cup` how much the blade curls upward at its edges.
  // Cross-section, viewed down the leaf:  edge · upper (3) · edge · lower (3)
  thickStrip(pts, widths, side, colors, { thick, rib = null, channel = 0, cup = 0.2, flex = 1, flutter = 0 } = {}) {
    const n = pts.length, rings = [];
    // section shape: [x across (-1..1), y upper/lower] as fractions
    const sec = [[-1, 0], [-0.55, 1], [0, 1], [0.55, 1], [1, 0], [0.55, -1], [0, -1], [-0.55, -1]];
    for (let k = 0; k < n; k++) {
      const t = k === 0 ? pts[1].clone().sub(pts[0]) : k === n - 1 ? pts[k].clone().sub(pts[k - 1]) : pts[k + 1].clone().sub(pts[k - 1]);
      t.normalize();
      const sd = side.clone().sub(t.clone().multiplyScalar(side.dot(t))).normalize();
      const up = new V3().crossVectors(t, sd).normalize();
      const hw = Math.max(widths[k] / 2, 1e-4), ht = Math.max(thick[k] / 2, 1e-4), rb = rib ? rib[k] : 0;
      const cc = colors[k] || colors[colors.length - 1], under = cc.clone().multiplyScalar(0.82);
      const ring = [];
      for (const [x, y] of sec) {
        const lift = cup * hw * x * x; // edges curl up
        let yy = y * ht + lift;
        if (y > 0) yy -= channel * ht * 2 * (1 - x * x); // grooved upper face
        if (y < 0) yy -= rb * (1 - Math.min(1, Math.abs(x) * 2.2)); // midrib keel below
        const pos = pts[k].clone().addScaledVector(sd, x * hw).addScaledVector(up, yy);
        // normal of the lens: mostly up/down, tilting outward at the edges
        const nrm = sd.clone().multiplyScalar(x * (y === 0 ? 1 : 0.35) * (ht / hw + 0.15)).addScaledVector(up, y === 0 ? 0 : y).normalize();
        if (y === 0) nrm.copy(sd).multiplyScalar(Math.sign(x)).addScaledVector(up, cup * 0.5).normalize();
        ring.push(this.vert(pos, nrm, y < 0 ? under : cc, flex, flutter));
      }
      rings.push(ring);
    }
    const m = sec.length;
    for (let k = 0; k < n - 1; k++) for (let j = 0; j < m; j++) {
      const j2 = (j + 1) % m;
      this.quad(rings[k][j], rings[k + 1][j], rings[k + 1][j2], rings[k][j2]);
    }
    // close the base (the tip tapers to a point by its width/thickness)
    const r0 = rings[0];
    for (let j = 1; j < m - 1; j++) this.tri(r0[0], r0[j + 1], r0[j]);
  }
  // round tube along a polyline
  tube(pts, radii, colors, sides = 5, { flex = 1 } = {}) {
    const n = pts.length, rings = [];
    let N = new V3(1, 0, 0);
    for (let k = 0; k < n; k++) {
      const t = (k < n - 1 ? pts[k + 1].clone().sub(pts[k]) : pts[k].clone().sub(pts[k - 1])).normalize();
      N = N.clone().sub(t.clone().multiplyScalar(N.dot(t)));
      if (N.lengthSq() < 1e-6) N = new V3(0, 0, 1).sub(t.clone().multiplyScalar(t.z));
      N.normalize();
      const B = new V3().crossVectors(t, N);
      const ring = [];
      const col = colors[k] || colors[colors.length - 1];
      for (let j = 0; j < sides; j++) {
        const a = (j / sides) * TAU;
        const d = N.clone().multiplyScalar(Math.cos(a)).addScaledVector(B, Math.sin(a));
        ring.push(this.vert(pts[k].clone().addScaledVector(d, radii[k]), d, col, flex));
      }
      rings.push(ring);
    }
    for (let k = 0; k < n - 1; k++) for (let j = 0; j < sides; j++) {
      const j2 = (j + 1) % sides;
      this.quad(rings[k][j], rings[k][j2], rings[k + 1][j2], rings[k + 1][j]);
    }
  }
  // low-poly ellipsoid (grains, buds, bolls, flower heads)
  blob(c, r, col, { up = new V3(0, 1, 0), lat = 3, lon = 5, flex = 1 } = {}) {
    const q = new THREE.Quaternion().setFromUnitVectors(new V3(0, 1, 0), up.clone().normalize());
    const idx = [];
    for (let i = 0; i <= lat; i++) {
      const th = (i / lat) * Math.PI, row = [];
      for (let j = 0; j < lon; j++) {
        const ph = (j / lon) * TAU;
        const d = new V3(Math.sin(th) * Math.cos(ph), Math.cos(th), Math.sin(th) * Math.sin(ph));
        const pos = new V3(d.x * r.x, d.y * r.y, d.z * r.z).applyQuaternion(q).add(c);
        row.push(this.vert(pos, d.clone().applyQuaternion(q), col, flex));
      }
      idx.push(row);
    }
    for (let i = 0; i < lat; i++) for (let j = 0; j < lon; j++) {
      const j2 = (j + 1) % lon;
      this.quad(idx[i][j], idx[i][j2], idx[i + 1][j2], idx[i + 1][j]);
    }
  }
  // flat disc facing `n` (petal rings, flower heads)
  disc(c, n, r, colIn, colOut, segs = 8, { flex = 1 } = {}) {
    n = n.clone().normalize();
    const a = Math.abs(n.y) < 0.9 ? new V3(0, 1, 0) : new V3(1, 0, 0);
    const u = new V3().crossVectors(n, a).normalize(), v = new V3().crossVectors(n, u);
    const ci = this.vert(c, n, colIn, flex);
    const ring = [];
    for (let j = 0; j < segs; j++) {
      const t = (j / segs) * TAU;
      ring.push(this.vert(c.clone().addScaledVector(u, Math.cos(t) * r).addScaledVector(v, Math.sin(t) * r), n, colOut, flex));
    }
    for (let j = 0; j < segs; j++) this.tri(ci, ring[j], ring[(j + 1) % segs]);
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setAttribute('wind', new THREE.Float32BufferAttribute(this.w, 4));
    g.setIndex(this.count > 65535 ? new THREE.Uint32BufferAttribute(this.i, 1) : new THREE.Uint16BufferAttribute(this.i, 1));
    g.computeBoundingSphere();
    return g;
  }
}

// ── helpers ─────────────────────────────────────────────────
const col = (h) => new THREE.Color(h);
const vary = (c, rng, k = 0.12) => c.clone().multiplyScalar(1 - k + rng.next() * 2 * k);
// a blade: quadratic curve from base, leaning out by `lean`, arching by `arch`
function bladePts(base, dir, h, lean, arch, steps = 5) {
  const pts = [];
  for (let k = 0; k <= steps; k++) {
    const t = k / steps;
    const out = lean * t + arch * t * t;
    const y = h * (t - arch * 0.55 * t * t);
    pts.push(new V3(base.x + dir.x * out, base.y + y, base.z + dir.z * out));
  }
  return pts;
}
const side90 = (d) => new V3(-d.z, 0, d.x);
const range = (n) => Array.from({ length: n }, (_, i) => i);

// grass-like clump
function grassClump(gb, rng, o) {
  const base = o.base || new V3();
  for (let b = 0; b < o.n; b++) {
    gb.phase = rng.next() * TAU;
    const a = rng.next() * TAU, d = new V3(Math.cos(a), 0, Math.sin(a));
    const r0 = rng.next() * (o.spread || 0.05);
    const p0 = base.clone().addScaledVector(d, r0);
    const h = o.h[0] + rng.next() * (o.h[1] - o.h[0]);
    const pts = bladePts(p0, d, h, h * (o.lean ?? 0.15), h * (o.arch ?? 0.25) * (0.5 + rng.next()), o.steps || 4);
    const w = o.w * (0.8 + rng.next() * 0.4);
    const widths = pts.map((_, k) => w * (k === pts.length - 1 ? 0.05 : 1 - (k / pts.length) * 0.6));
    const c0 = vary(o.c0, rng), c1 = vary(o.c1, rng);
    gb.strip(pts, widths, side90(d), pts.map((_, k) => c0.clone().lerp(c1, k / (pts.length - 1))), { fold: o.fold ?? 0.3, flex: o.flex ?? 1.2, flutter: 0.2 });
  }
}

// broad leaf on a short petiole, lens-shaped, folded along the midrib
function broadLeaf(gb, rng, at, dir, len, wid, c, { droop = 0.3, petiole = 0, steps = 4, flex = 1, shape = 0.8 } = {}) {
  dir = dir.clone().normalize();
  let p0 = at.clone();
  if (petiole > 0) { gb.tube([at, at.clone().addScaledVector(dir, petiole)], [0.004, 0.003], [c.clone().multiplyScalar(0.8)], 3, { flex }); p0 = at.clone().addScaledVector(dir, petiole); }
  const pts = [], widths = [];
  for (let k = 0; k <= steps; k++) {
    const t = k / steps;
    pts.push(p0.clone().addScaledVector(dir, len * t).add(new V3(0, -droop * len * t * t, 0)));
    widths.push(wid * Math.pow(Math.sin(Math.PI * Math.min(0.98, t * 0.92 + 0.04)), shape));
  }
  const side = new V3(-dir.z, 0, dir.x);
  if (side.lengthSq() < 1e-4) side.set(1, 0, 0);
  const cc = vary(c, rng, 0.1);
  const colors = pts.map((_, k) => cc.clone().multiplyScalar(0.9 + 0.15 * (k / steps)));
  // leaves 15 cm and longer get a real blade thickness and a raised midrib
  // underneath (edge-on they show an edge instead of vanishing); small
  // leaves stay single surfaces, where thickness can't be seen
  if (len >= 0.15) {
    const thick = pts.map((_, k) => Math.max(0.0006, 0.003 * (1 - (k / steps) * 0.7)));
    const rib = pts.map((_, k) => Math.max(0, wid * 0.05 * (1 - k / steps)));
    gb.thickStrip(pts, widths, side, colors, { thick, rib, cup: 0.18, flex, flutter: 0.5 });
  } else {
    gb.strip(pts, widths, side, colors, { fold: 0.25, flex, flutter: 0.6 });
  }
}

// ── species ─────────────────────────────────────────────────
// each builder: (rng, opts) => GB ; opts.stage: 'green' | 'ripe' for crops
export const PLANTS = {
  // grasses
  lawn: { cat: 'grass', label: 'Doob grass (lawn)', h: 0.12, spacing: 0.12, build(rng) {
    const gb = new GB(0.12);
    grassClump(gb, rng, { n: 14, h: [0.06, 0.13], w: 0.006, c0: col('#4f7a2a'), c1: col('#9ab850'), spread: 0.06, lean: 0.3, arch: 0.3, steps: 3 });
    return gb;
  } },
  kans: { cat: 'grass', label: 'Kans grass (Saccharum spontaneum)', h: 2.2, spacing: 0.7, build(rng) {
    const gb = new GB(2.2);
    grassClump(gb, rng, { n: 26, h: [0.9, 1.5], w: 0.016, c0: col('#4e6a2a'), c1: col('#a8b060'), spread: 0.12, lean: 0.25, arch: 0.45 });
    for (let s = 0; s < 7; s++) {
      gb.phase = rng.next() * TAU;
      const a = rng.next() * TAU, d = new V3(Math.cos(a), 0, Math.sin(a));
      const h = 1.6 + rng.next() * 0.6;
      const stem = bladePts(d.clone().multiplyScalar(0.05), d, h, 0.15, 0.1, 5);
      gb.tube(stem, stem.map((_, k) => 0.006 * (1 - k / 6)), [col('#8a8a4a')], 3);
      // feathery plume: many fine silver strands around the top 40 cm
      const top = stem[stem.length - 1], t2 = stem[stem.length - 2];
      for (let f = 0; f < 14; f++) {
        const q = rng.next(), p = t2.clone().lerp(top, q);
        const fa = rng.next() * TAU, fd = new V3(Math.cos(fa) * 0.6 + d.x * 0.4, 0.7 + rng.next() * 0.5, Math.sin(fa) * 0.6 + d.z * 0.4).normalize();
        const L = 0.18 + rng.next() * 0.22;
        const pts = [p, p.clone().addScaledVector(fd, L * 0.5).add(new V3(0, -0.02, 0)), p.clone().addScaledVector(fd, L).add(new V3(0, -0.08, 0))];
        gb.strip(pts, [0.025, 0.03, 0.005], side90(fd), [col('#e8e4d8'), col('#f4f2ea'), col('#fbfaf4')], { fold: 0, flex: 1.6, flutter: 0.8 });
      }
    }
    return gb;
  } },
  lemongrass: { cat: 'grass', label: 'Lemongrass', h: 1.1, spacing: 0.5, build(rng) {
    const gb = new GB(1.1);
    grassClump(gb, rng, { n: 30, h: [0.7, 1.15], w: 0.018, c0: col('#7a9a48'), c1: col('#a8c870'), spread: 0.08, lean: 0.12, arch: 0.6, fold: 0.4 });
    return gb;
  } },
  napier: { cat: 'grass', label: 'Napier (elephant) grass', h: 2.6, spacing: 0.8, build(rng) {
    const gb = new GB(2.6);
    for (let s = 0; s < 6; s++) {
      gb.phase = rng.next() * TAU;
      const a = rng.next() * TAU, d = new V3(Math.cos(a), 0, Math.sin(a));
      const h = 2 + rng.next() * 0.6;
      const stem = bladePts(d.clone().multiplyScalar(0.06), d, h, 0.2, 0.05, 6);
      gb.tube(stem, stem.map((_, k) => 0.012 * (1 - k / 8)), [col('#6a8a3a')], 4);
      for (let l = 1; l < stem.length; l++) {
        const la = a + l * 2.4, ld = new V3(Math.cos(la), 0, Math.sin(la));
        const pts = bladePts(stem[l], ld, 0.35, 0.5, 0.45, 5);
        gb.strip(pts, pts.map((_, k) => 0.045 * (1 - k / 6)), side90(ld), [col('#3f6a22'), col('#6a9a38')], { fold: 0.3, flutter: 0.4 });
      }
    }
    return gb;
  } },
  fountain: { cat: 'grass', label: 'Purple fountain grass', h: 1.0, spacing: 0.7, build(rng) {
    const gb = new GB(1.0);
    grassClump(gb, rng, { n: 40, h: [0.5, 0.8], w: 0.008, c0: col('#5a3a3a'), c1: col('#9a5a6a'), spread: 0.08, lean: 0.35, arch: 0.6 });
    for (let s = 0; s < 9; s++) {
      gb.phase = rng.next() * TAU;
      const a = rng.next() * TAU, d = new V3(Math.cos(a), 0, Math.sin(a));
      const stem = bladePts(new V3(), d, 0.9, 0.35, 0.3, 5);
      gb.tube(stem, stem.map(() => 0.003), [col('#7a5a5a')], 3);
      const top = stem[stem.length - 1], dir = top.clone().sub(stem[stem.length - 2]).normalize();
      gb.blob(top.clone().addScaledVector(dir, 0.08), new V3(0.025, 0.11, 0.025), col('#b07a8a'), { up: dir, lat: 4, lon: 5, flex: 1.5 });
    }
    return gb;
  } },
  // herbs
  tulsi: { cat: 'herb', label: 'Tulsi (holy basil)', h: 0.6, spacing: 0.45, build(rng) {
    const gb = new GB(0.6);
    for (let s = 0; s < 6; s++) {
      gb.phase = rng.next() * TAU;
      const a = rng.next() * TAU, d = new V3(Math.cos(a), 0, Math.sin(a));
      const h = 0.4 + rng.next() * 0.2;
      const stem = bladePts(new V3(), d, h, 0.12, 0.05, 4);
      gb.tube(stem, stem.map((_, k) => 0.005 * (1 - k / 6)), [col('#5a3a4a')], 3);
      for (let l = 1; l < stem.length; l++) for (const sgn of [1, -1]) {
        const la = a + l * 1.57 + (sgn > 0 ? 0 : Math.PI), ld = new V3(Math.cos(la), 0.25, Math.sin(la));
        broadLeaf(gb, rng, stem[l], ld, 0.05, 0.03, col(rng.next() < 0.5 ? '#3e6a2a' : '#4a4a3a'), { droop: 0.2, steps: 3 });
      }
      // purple flower spike
      const top = stem[stem.length - 1];
      gb.blob(top.clone().add(new V3(0, 0.05, 0)), new V3(0.012, 0.06, 0.012), col('#7a4a7a'), { lat: 3, lon: 4 });
    }
    return gb;
  } },
  mint: { cat: 'herb', label: 'Pudina (mint)', h: 0.3, spacing: 0.3, build(rng) {
    const gb = new GB(0.3);
    for (let s = 0; s < 9; s++) {
      gb.phase = rng.next() * TAU;
      const a = rng.next() * TAU, d = new V3(Math.cos(a), 0, Math.sin(a));
      const stem = bladePts(d.clone().multiplyScalar(0.05), d, 0.2 + rng.next() * 0.12, 0.12, 0.05, 4);
      gb.tube(stem, stem.map(() => 0.003), [col('#4a6a2a')], 3);
      for (let l = 1; l < stem.length; l++) for (const sgn of [1, -1]) {
        const la = a + l * 1.57 + (sgn > 0 ? 0 : Math.PI);
        broadLeaf(gb, rng, stem[l], new V3(Math.cos(la), 0.2, Math.sin(la)), 0.045, 0.03, col('#4c8a2e'), { droop: 0.15, steps: 3 });
      }
    }
    return gb;
  } },
  aloe: { cat: 'herb', label: 'Aloe vera', h: 0.5, spacing: 0.6, build(rng) {
    // fleshy succulent leaves: ~2 cm thick at the base, a grooved upper face
    // and a rounded back, tapering to a point; pale spots on younger leaves
    const gb = new GB(0.5);
    for (let l = 0; l < 16; l++) {
      gb.phase = rng.next() * TAU;
      const a = l * 2.4 + rng.next() * 0.3, ring = l / 16;
      const d = new V3(Math.cos(a), 0, Math.sin(a));
      const pts = bladePts(d.clone().multiplyScalar(0.02), d, 0.48 * (1 - ring * 0.35), 0.06 + ring * 0.2, 0.08 + ring * 0.14, 7);
      const n = pts.length - 1;
      const widths = pts.map((_, k) => 0.075 * Math.pow(1 - k / n, 0.8) + 0.002);
      const thick = pts.map((_, k) => 0.024 * Math.pow(1 - k / n, 0.9) + 0.0015);
      const base = vary(col('#3f5e3c'), rng, 0.06), spot = col('#8a9a7a');
      const colors = pts.map((_, k) => base.clone().lerp(col('#6a8458'), k / n * 0.6).lerp(spot, ring < 0.5 && k % 2 ? 0.25 : 0));
      gb.thickStrip(pts, widths, side90(d), colors, { thick, channel: 0.35, cup: 0.35, flex: 0.25 });
    }
    return gb;
  } },
  marigold: { cat: 'herb', label: 'Genda (marigold)', h: 0.55, spacing: 0.4, build(rng) {
    const gb = new GB(0.55);
    for (let s = 0; s < 7; s++) {
      gb.phase = rng.next() * TAU;
      const a = rng.next() * TAU, d = new V3(Math.cos(a), 0, Math.sin(a));
      const stem = bladePts(new V3(), d, 0.35 + rng.next() * 0.15, 0.15, 0.05, 4);
      gb.tube(stem, stem.map(() => 0.004), [col('#3e6a28')], 3);
      for (let l = 1; l < stem.length - 1; l++) {
        const la = a + l * 2.1;
        broadLeaf(gb, rng, stem[l], new V3(Math.cos(la), 0.2, Math.sin(la)), 0.07, 0.025, col('#2f5a22'), { droop: 0.25, steps: 3, shape: 0.5 });
      }
      const top = stem[stem.length - 1];
      const fc = col(rng.next() < 0.6 ? '#f2861a' : '#f6b81a');
      gb.blob(top.clone().add(new V3(0, 0.02, 0)), new V3(0.035, 0.028, 0.035), fc, { lat: 4, lon: 7 });
    }
    return gb;
  } },
  turmeric: { cat: 'herb', label: 'Haldi (turmeric)', h: 1.0, spacing: 0.5, build(rng) {
    const gb = new GB(1.0);
    for (let l = 0; l < 7; l++) {
      gb.phase = rng.next() * TAU;
      const a = l * 2.5 + rng.next() * 0.4, d = new V3(Math.cos(a), 1.6, Math.sin(a)).normalize();
      const pet = new V3(Math.cos(a) * 0.05, 0.35 + rng.next() * 0.15, Math.sin(a) * 0.05);
      gb.tube([new V3(), pet], [0.012, 0.008], [col('#5a7a3a')], 4);
      broadLeaf(gb, rng, pet, d, 0.5, 0.15, col('#3f7a2a'), { droop: 0.5, steps: 5, shape: 0.7 });
    }
    return gb;
  } },
  // field crops
  wheat: { cat: 'crop', label: 'Gehun (wheat)', h: 0.95, spacing: 0.22, stages: ['green', 'ripe'], build(rng, o) {
    const ripe = o.stage !== 'green';
    const gb = new GB(1);
    const stemC = col(ripe ? '#c8a858' : '#6a9a3a'), leafC = col(ripe ? '#b89a4a' : '#4f8a2e'), earC = col(ripe ? '#d8b060' : '#8ab04a');
    for (let s = 0; s < (o.lite ? 3 : 9); s++) {
      gb.phase = rng.next() * TAU;
      const a = rng.next() * TAU, d = new V3(Math.cos(a), 0, Math.sin(a));
      const base = d.clone().multiplyScalar(rng.next() * 0.09);
      const h = 0.75 + rng.next() * 0.22;
      const stem = bladePts(base, d, h, 0.06, 0.04, 3);
      gb.tube(o.lite ? [stem[0], stem[stem.length - 1]] : stem, (o.lite ? [0, 1] : stem).map(() => 0.0025), [stemC], 3, { flex: 1.3 });
      if (!o.lite) for (let l = 0; l < 2; l++) {
        const la = a + l * 2.6, ld = new V3(Math.cos(la), 0, Math.sin(la));
        const pts = bladePts(stem[1 + l], ld, 0.22, 0.6, 0.5, 4);
        gb.strip(pts, pts.map((_, k) => 0.012 * (1 - k / 5)), side90(ld), [leafC, leafC.clone().multiplyScalar(1.1)], { fold: 0.3, flex: 1.3 });
      }
      // ear: a spike of grains with awns
      const top = stem[stem.length - 1], dir = top.clone().sub(stem[stem.length - 2]).normalize();
      gb.blob(top.clone().addScaledVector(dir, 0.04), new V3(0.009, 0.045, 0.012), vary(earC, rng, 0.08), { up: dir, lat: o.lite ? 2 : 3, lon: 4, flex: 1.3 });
      if (!o.lite) for (let w = 0; w < 4; w++) {
        const aw = top.clone().addScaledVector(dir, 0.02 + w * 0.018), wd = dir.clone().add(new V3(Math.cos(w * 1.7) * 0.35, 0, Math.sin(w * 1.7) * 0.35)).normalize();
        gb.strip([aw, aw.clone().addScaledVector(wd, 0.07)], [0.0025, 0.0005], side90(wd), [earC], { flex: 1.4 });
      }
    }
    return gb;
  } },
  rice: { cat: 'crop', label: 'Dhaan (rice paddy)', h: 0.9, spacing: 0.22, stages: ['green', 'ripe'], water: true, build(rng, o) {
    const ripe = o.stage === 'ripe';
    const gb = new GB(0.9);
    grassClump(gb, rng, { n: o.lite ? 8 : 18, h: [0.55, 0.85], w: 0.009, c0: col(ripe ? '#7a8a3a' : '#3f7a28'), c1: col(ripe ? '#b8b058' : '#7ab048'), spread: 0.05, lean: 0.12, arch: 0.4 });
    if (ripe || !o.lite) for (let p = 0; p < (o.lite ? 2 : 5); p++) {
      gb.phase = rng.next() * TAU;
      const a = rng.next() * TAU, d = new V3(Math.cos(a), 0, Math.sin(a));
      const pts = bladePts(new V3(), d, 0.85, 0.12, 0.5, 5);
      gb.tube(pts, pts.map(() => 0.002), [col(ripe ? '#a89a48' : '#6a9a3a')], 3);
      if (ripe) for (let g = 2; g < pts.length; g++) gb.blob(pts[g], new V3(0.012, 0.03, 0.012), col('#d0b458'), { up: pts[g].clone().sub(pts[g - 1]), lat: 2, lon: 4 });
    }
    return gb;
  } },
  sugarcane: { cat: 'crop', label: 'Ganna (sugarcane)', h: 3.4, spacing: 0.9, build(rng, o) {
    const gb = new GB(3.4);
    const n = o.lite ? 3 : 6;
    for (let s = 0; s < n; s++) {
      gb.phase = rng.next() * TAU;
      const a = rng.next() * TAU, d = new V3(Math.cos(a), 0, Math.sin(a));
      const h = 2.4 + rng.next() * 0.8;
      const segs = 10, stem = bladePts(d.clone().multiplyScalar(0.06 + rng.next() * 0.08), d, h, 0.18, 0.06, segs);
      const cane = col(rng.next() < 0.5 ? '#8a6a5a' : '#a8a050');
      gb.tube(stem, stem.map((_, k) => 0.016 * (1 - k / 16)), stem.map((_, k) => (k % 1 === 0 && k > 0 ? cane.clone().multiplyScalar(k % 2 ? 0.8 : 1.05) : cane)), o.lite ? 4 : 5);
      // dry leaves low, green arching crown at the top
      // long arching leaves from the upper third of the cane
      const L = o.lite ? 6 : 14;
      for (let l = 0; l < L; l++) {
        const k = segs - 5 + Math.floor((l / L) * 5);
        const la = a + l * 2.4, ld = new V3(Math.cos(la), 0, Math.sin(la));
        const pts = bladePts(stem[k], ld, 0.6 + rng.next() * 0.5, 0.9 + rng.next() * 0.4, 0.9, 6);
        const widths = pts.map((_, q) => 0.07 * Math.sin(Math.PI * Math.min(0.95, q / 6 + 0.08)));
        if (o.lite) gb.strip(pts, widths, side90(ld), [col('#3f7a26'), col('#6a9a3a')], { fold: 0.35, flex: 1.2, flutter: 0.5 });
        else gb.thickStrip(pts, widths, side90(ld), pts.map((_, q) => col('#3f7a26').lerp(col('#6a9a3a'), q / 6)), { thick: pts.map((_, q) => 0.002 * (1 - q / 8)), rib: pts.map((_, q) => 0.005 * (1 - q / 6)), cup: 0.15, flex: 1.2, flutter: 0.5 });
      }
      if (!o.lite) for (let l = 0; l < 3; l++) {
        const la = a + l * 2.1, ld = new V3(Math.cos(la), 0, Math.sin(la));
        const pts = bladePts(stem[2 + l * 2], ld, 0.3, 0.5, 0.9, 4);
        gb.strip(pts, pts.map(() => 0.035), side90(ld), [col('#b8a070'), col('#c8b48a')], { fold: 0.2 });
      }
    }
    return gb;
  } },
  maize: { cat: 'crop', label: 'Makka (maize)', h: 2.3, spacing: 0.35, build(rng, o) {
    const gb = new GB(2.3);
    gb.phase = rng.next() * TAU;
    const h = 1.9 + rng.next() * 0.4, segs = 8;
    const stem = bladePts(new V3(), new V3(1, 0, 0), h, 0.03, 0.02, segs);
    gb.tube(stem, stem.map((_, k) => 0.018 * (1 - k / 12)), [col('#6a9a3a')], o.lite ? 4 : 5);
    for (let l = 1; l < segs - 1; l++) {
      const la = (l % 2) * Math.PI + rng.signed() * 0.4, ld = new V3(Math.cos(la), 0, Math.sin(la));
      const pts = bladePts(stem[l], ld, 0.7 + rng.next() * 0.2, 0.55, 0.6, o.lite ? 3 : 6);
      const widths = pts.map((_, q) => 0.08 * Math.sin(Math.PI * Math.min(0.95, q / pts.length + 0.1)));
      if (o.lite) gb.strip(pts, widths, side90(ld), [col('#3f7a26'), col('#6a9a3a')], { fold: 0.35, flex: 1.1, flutter: 0.5 });
      else gb.thickStrip(pts, widths, side90(ld), pts.map((_, q) => col('#3f7a26').lerp(col('#6a9a3a'), q / 6)), { thick: pts.map((_, q) => 0.0025 * (1 - q / 8)), rib: pts.map((_, q) => 0.004 * (1 - q / 6)), cup: 0.15, flex: 1.1, flutter: 0.5 });
    }
    // tassel
    const top = stem[segs];
    for (let t = 0; t < (o.lite ? 3 : 7); t++) {
      const ta = t * 0.9, td = new V3(Math.cos(ta) * 0.6, 1, Math.sin(ta) * 0.6).normalize();
      const pts = [top, top.clone().addScaledVector(td, 0.12), top.clone().addScaledVector(td, 0.24).add(new V3(0, -0.06, 0))];
      gb.tube(pts, [0.003, 0.0025, 0.001], [col('#c8b468')], 3);
    }
    // cob in its husk with silk
    const ci = Math.floor(segs * 0.5), cd = new V3(0.5, 1, 0.2).normalize();
    gb.blob(stem[ci].clone().addScaledVector(cd, 0.1), new V3(0.03, 0.12, 0.03), col('#8ab04a'), { up: cd, lat: 4, lon: 6 });
    gb.blob(stem[ci].clone().addScaledVector(cd, 0.23), new V3(0.012, 0.03, 0.012), col('#b8783a'), { up: cd, lat: 2, lon: 4 });
    return gb;
  } },
  bajra: { cat: 'crop', label: 'Bajra (pearl millet)', h: 2.1, spacing: 0.4, build(rng, o) {
    const gb = new GB(2.1);
    for (let s = 0; s < (o.lite ? 2 : 3); s++) {
      gb.phase = rng.next() * TAU;
      const a = rng.next() * TAU, d = new V3(Math.cos(a), 0, Math.sin(a));
      const h = 1.6 + rng.next() * 0.5, stem = bladePts(d.clone().multiplyScalar(0.05), d, h, 0.08, 0.04, 6);
      gb.tube(stem, stem.map(() => 0.009), [col('#7a9a48')], 4);
      for (let l = 1; l < 5; l++) {
        const la = a + l * 2.5, ld = new V3(Math.cos(la), 0, Math.sin(la));
        const pts = bladePts(stem[l], ld, 0.5, 0.55, 0.5, 4);
        gb.strip(pts, pts.map((_, q) => 0.04 * (1 - q / 5)), side90(ld), [col('#4f8a2e'), col('#8ab048')], { fold: 0.3, flutter: 0.4 });
      }
      const top = stem[stem.length - 1];
      gb.blob(top.clone().add(new V3(0, 0.14, 0)), new V3(0.022, 0.15, 0.022), col('#9a8a5a'), { lat: 4, lon: 6 });
    }
    return gb;
  } },
  mustard: { cat: 'crop', label: 'Sarson (mustard in flower)', h: 1.3, spacing: 0.3, build(rng, o) {
    const gb = new GB(1.3);
    gb.phase = rng.next() * TAU;
    const h = 1.0 + rng.next() * 0.3, stem = bladePts(new V3(), new V3(1, 0, 0), h, 0.05, 0.02, 5);
    gb.tube(stem, stem.map(() => 0.005), [col('#6a9a3a')], 3);
    for (let l = 0; l < 3; l++) broadLeaf(gb, rng, stem[1].clone().multiplyScalar(0.5), new V3(Math.cos(l * 2.1), 0.3, Math.sin(l * 2.1)), 0.18, 0.08, col('#4a7a2e'), { droop: 0.3, steps: 3 });
    // racemes of yellow flowers on side branches
    for (let b = 0; b < (o.lite ? 3 : 6); b++) {
      const k = 2 + Math.floor(rng.next() * 3), ba = rng.next() * TAU;
      const bd = new V3(Math.cos(ba) * 0.5, 1, Math.sin(ba) * 0.5).normalize();
      const p0 = stem[k], p1 = p0.clone().addScaledVector(bd, 0.25 + rng.next() * 0.15);
      gb.tube([p0, p1], [0.003, 0.002], [col('#7aa848')], 3);
      for (let f = 0; f < (o.lite ? 3 : 7); f++) gb.blob(p1.clone().add(new V3(rng.signed() * 0.03, rng.next() * 0.05, rng.signed() * 0.03)), new V3(0.014, 0.01, 0.014), col(rng.next() < 0.8 ? '#f2d21a' : '#e8c010'), { lat: 2, lon: 4, flex: 1.3 });
    }
    gb.blob(stem[stem.length - 1].clone().add(new V3(0, 0.03, 0)), new V3(0.03, 0.04, 0.03), col('#f2d21a'), { lat: 3, lon: 5 });
    return gb;
  } },
  cotton: { cat: 'crop', label: 'Kapas (cotton, bolls open)', h: 1.2, spacing: 0.6, build(rng, o) {
    const gb = new GB(1.2);
    gb.phase = rng.next() * TAU;
    const stem = bladePts(new V3(), new V3(1, 0, 0), 1.0 + rng.next() * 0.2, 0.04, 0.02, 5);
    gb.tube(stem, stem.map((_, k) => 0.01 * (1 - k / 7)), [col('#6a4a3a')], 4);
    for (let b = 0; b < (o.lite ? 4 : 8); b++) {
      const k = 1 + Math.floor(rng.next() * 4), ba = b * 2.4;
      const bd = new V3(Math.cos(ba), 0.6, Math.sin(ba)).normalize();
      const p1 = stem[k].clone().addScaledVector(bd, 0.25 + rng.next() * 0.15);
      gb.tube([stem[k], p1], [0.005, 0.003], [col('#6a4a3a')], 3);
      for (let l = 0; l < (o.lite ? 2 : 4); l++) broadLeaf(gb, rng, p1.clone().lerp(stem[k], l * 0.25), new V3(Math.cos(ba + l * 1.6), 0.4, Math.sin(ba + l * 1.6)), 0.14, 0.14, col('#3a6a26'), { droop: 0.35, steps: 3, shape: 0.5 });
      gb.blob(p1.clone().add(new V3(0, 0.03, 0)), new V3(0.035, 0.03, 0.035), col('#f4f2ec'), { lat: 3, lon: 6 });
    }
    return gb;
  } },
  sunflower: { cat: 'crop', label: 'Surajmukhi (sunflower)', h: 1.8, spacing: 0.45, build(rng, o) {
    const gb = new GB(1.8);
    gb.phase = rng.next() * TAU;
    const h = 1.5 + rng.next() * 0.3, stem = bladePts(new V3(), new V3(0, 0, 1), h, 0.05, 0.04, 6);
    gb.tube(stem, stem.map(() => 0.012), [col('#6a9a3a')], 4);
    for (let l = 1; l < 6; l++) broadLeaf(gb, rng, stem[l], new V3(Math.cos(l * 2.4), 0.2, Math.sin(l * 2.4)), 0.2, 0.17, col('#3f7a28'), { droop: 0.4, steps: 4, petiole: 0.06, shape: 0.6 });
    // head faces east (+x), nodding a little
    const top = stem[stem.length - 1], face = new V3(-0.45 + rng.signed() * 0.2, -0.2, 1).normalize();
    const c = top.clone().addScaledVector(face, 0.04);
    // seed disc: a shallow dome, then a ring of separate, slightly cupped
    // petals, then the green bracts behind
    gb.blob(c.clone().addScaledVector(face, 0.0), new V3(0.09, 0.022, 0.09), col('#3e2c1a'), { up: face, lat: 3, lon: o.lite ? 6 : 12 });
    const a0 = Math.abs(face.y) < 0.9 ? new V3(0, 1, 0) : new V3(1, 0, 0);
    const u = new V3().crossVectors(face, a0).normalize(), v = new V3().crossVectors(face, u);
    const nP = o.lite ? 10 : 22;
    for (let k = 0; k < nP; k++) {
      const th = (k / nP) * TAU + (k % 2) * 0.12, rd = u.clone().multiplyScalar(Math.cos(th)).addScaledVector(v, Math.sin(th));
      const L = 0.075 + rng.next() * 0.02, r0 = 0.085;
      const p0 = c.clone().addScaledVector(rd, r0).addScaledVector(face, (k % 2) * -0.006);
      const pts = [p0, p0.clone().addScaledVector(rd, L * 0.5).addScaledVector(face, 0.008), p0.clone().addScaledVector(rd, L).addScaledVector(face, -0.004)];
      gb.strip(pts, [0.016, 0.026, 0.004], new V3().crossVectors(face, rd), [col('#e2a816'), col('#f6c81a'), col('#f8d23a')], { fold: 0.35, flex: 1, flutter: 0.3 });
    }
    gb.blob(c.clone().addScaledVector(face, -0.03), new V3(0.11, 0.025, 0.11), col('#4a7a2a'), { up: face, lat: 2, lon: 10 });
    return gb;
  } },
  chilli: { cat: 'crop', label: 'Mirchi (chilli)', h: 0.7, spacing: 0.45, build(rng, o) {
    const gb = new GB(0.7);
    for (let s = 0; s < (o.lite ? 3 : 5); s++) {
      gb.phase = rng.next() * TAU;
      const a = rng.next() * TAU, d = new V3(Math.cos(a), 0, Math.sin(a));
      const stem = bladePts(new V3(), d, 0.45 + rng.next() * 0.2, 0.18, 0.05, 4);
      gb.tube(stem, stem.map((_, k) => 0.006 * (1 - k / 6)), [col('#4a7a2e')], 3);
      for (let l = 1; l < stem.length; l++) for (let n2 = 0; n2 < (o.lite ? 1 : 3); n2++) {
        const la = a + l * 2.3 + n2 * 2.1;
        broadLeaf(gb, rng, stem[l], new V3(Math.cos(la), 0.25, Math.sin(la)), 0.11, 0.05, col('#2f6a22'), { droop: 0.25, steps: 3 });
        if (rng.next() < 0.55) {
          const pd = new V3(Math.cos(la + 1) * 0.3, -1, Math.sin(la + 1) * 0.3).normalize(), p0 = stem[l];
          gb.tube([p0, p0.clone().addScaledVector(pd, 0.05), p0.clone().addScaledVector(pd, 0.1)], [0.008, 0.007, 0.001], [col(rng.next() < 0.6 ? '#c81a1a' : '#3a8a22')], 4);
        }
      }
    }
    return gb;
  } },
};

// Shrubs reuse the tree generator: species parameters in the same format as
// species.js, grown young and low.
export const SHRUBS = {
  hibiscus: { label: 'Gudhal (hibiscus)', age: 6, over: {
    internode: 0.14, apical: 0.35, branchAngle: 45, lightSeek: 0.35, gravitropism: 0.1, noise: 0.25, shed: 0.12, tipRadius: 0.003, flare: 0, buttress: 0, stepsAt100: 40,
    bark: { style: 'maple', tint: '#8a7a6a', scale: 0.4, depth: 0.5 },
    leaf: { shape: 'tea', color: '#2c5e1e', size: 0.09, perBud: 6, colorVar: 0.18, flowers: '#d8141c', meshOnlyFlowers: true } } },
  bougainvillea: { label: 'Bougainvillea', age: 7, over: {
    internode: 0.16, apical: 0.3, branchAngle: 55, lightSeek: 0.3, gravitropism: 0.05, droop: 0.35, noise: 0.3, shed: 0.1, tipRadius: 0.003, flare: 0, buttress: 0, stepsAt100: 44,
    bark: { style: 'maple', tint: '#7a6a5a', scale: 0.4, depth: 0.5 },
    leaf: { shape: 'curry', color: '#3a6a22', size: 0.06, perBud: 6, colorVar: 0.2, flowers: '#d81a8a', flowerAmount: 0.8 } } },
  jasmine: { label: 'Mogra (jasmine)', age: 5, over: {
    internode: 0.12, apical: 0.3, branchAngle: 50, lightSeek: 0.3, gravitropism: 0.08, noise: 0.25, shed: 0.1, tipRadius: 0.0025, flare: 0, buttress: 0, stepsAt100: 40,
    bark: { style: 'maple', tint: '#8a8070', scale: 0.4, depth: 0.4 },
    leaf: { shape: 'coffee', color: '#2a5a1c', size: 0.06, perBud: 6, colorVar: 0.15, flowers: '#fbfaf2', flowerAmount: 0.5 } } },
  oleander: { label: 'Kaner (oleander)', age: 8, over: {
    internode: 0.18, apical: 0.55, branchAngle: 25, lightSeek: 0.3, gravitropism: 0.18, noise: 0.15, shed: 0.15, tipRadius: 0.003, flare: 0, buttress: 0, stepsAt100: 40,
    bark: { style: 'maple', tint: '#8a8a7a', scale: 0.4, depth: 0.4 },
    leaf: { type: 'needle', shape: 'pine', color: '#2f5a26', size: 0.14, perBud: 6, colorVar: 0.12, flowers: '#f07aa0', flowerAmount: 0.5 } } },
  lantana: { label: 'Lantana', age: 5, over: {
    internode: 0.13, apical: 0.3, branchAngle: 60, lightSeek: 0.25, gravitropism: 0.04, droop: 0.2, noise: 0.35, shed: 0.12, tipRadius: 0.0025, flare: 0, buttress: 0, stepsAt100: 40,
    bark: { style: 'maple', tint: '#7a6a58', scale: 0.4, depth: 0.5 },
    leaf: { shape: 'tea', color: '#3a6424', size: 0.06, perBud: 6, colorVar: 0.2, flowers: '#f2861a', flowerAmount: 0.6 } } },
};

export const CATEGORIES = [['grass', 'Grasses'], ['herb', 'Herbs'], ['shrub', 'Shrubs'], ['crop', 'Field crops']];

export function buildPlant(key, { seed = 1, stage = 'ripe', lite = false } = {}) {
  const def = PLANTS[key];
  const rng = makeRng(hashSeed('plant', key, seed));
  const gb = def.build(rng, { stage, lite });
  return gb.build();
}

// a material for plant geometry: vertex colours, double sided, wind + fade
export function plantMaterial(patchWind, treeH) {
  return patchWind(new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.85, envMapIntensity: 0.4 }), { leaf: true, treeH });
}
