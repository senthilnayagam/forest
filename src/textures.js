// Procedural bark (albedo + normal, tileable) and leaf atlases per species.
import * as THREE from 'three';
import { makeRng, hashSeed } from './rng.js';

// ── periodic noise helpers ──────────────────────────────────
function lattice(seed, px, py) {
  const r = makeRng(seed);
  const a = new Float32Array(px * py);
  for (let i = 0; i < a.length; i++) a[i] = r.next();
  return { a, px, py };
}
const fade = (t) => t * t * (3 - 2 * t);
function vnoise(L, x, y) {
  const { a, px, py } = L;
  const xi = Math.floor(x), yi = Math.floor(y);
  const fx = fade(x - xi), fy = fade(y - yi);
  const x0 = ((xi % px) + px) % px, y0 = ((yi % py) + py) % py;
  const x1 = (x0 + 1) % px, y1 = (y0 + 1) % py;
  const v00 = a[y0 * px + x0], v10 = a[y0 * px + x1], v01 = a[y1 * px + x0], v11 = a[y1 * px + x1];
  return (v00 * (1 - fx) + v10 * fx) * (1 - fy) + (v01 * (1 - fx) + v11 * fx) * fy;
}
// fbm periodic over [0,1)^2 with base frequency (fx,fy)
function makeFbm(seed, fx, fy, oct = 5) {
  const layers = [];
  for (let o = 0; o < oct; o++) layers.push(lattice(seed + o * 101, fx << o, fy << o));
  return (u, v) => {
    let s = 0, amp = 0.5, tot = 0;
    for (let o = 0; o < oct; o++) {
      const L = layers[o];
      s += amp * vnoise(L, u * L.px, v * L.py);
      tot += amp;
      amp *= 0.5;
    }
    return s / tot;
  };
}
// periodic cellular noise: returns [F1, F2, cellId]
function makeCells(seed, cx, cy, jitter = 0.9) {
  const r = makeRng(seed);
  const pts = new Float32Array(cx * cy * 3);
  for (let i = 0; i < cx * cy; i++) {
    pts[i * 3] = 0.5 + (r.next() - 0.5) * jitter;
    pts[i * 3 + 1] = 0.5 + (r.next() - 0.5) * jitter;
    pts[i * 3 + 2] = r.next();
  }
  return (u, v) => {
    const x = u * cx, y = v * cy;
    const xi = Math.floor(x), yi = Math.floor(y);
    let f1 = 9, f2 = 9, id = 0;
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const gx = xi + dx, gy = yi + dy;
        const wx = ((gx % cx) + cx) % cx, wy = ((gy % cy) + cy) % cy;
        const k = (wy * cx + wx) * 3;
        const px = gx + pts[k], py = gy + pts[k + 1];
        const d = Math.hypot(px - x, (py - y));
        if (d < f1) { f2 = f1; f1 = d; id = pts[k + 2]; } else if (d < f2) f2 = d;
      }
    return [f1, f2, id];
  };
}

const hex = (h) => {
  const c = new THREE.Color(h);
  return [c.r, c.g, c.b];
};
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const clamp01 = (x) => Math.max(0, Math.min(1, x));
const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };


// ── species bark recipes ───────────────────────────────────
// Four parametric families, each tuned per species from reference photos.
// Colours here are the target sRGB albedo (no lift applied):
//   furrow – vertical ridges and fissures, optionally cut into blocks
//   plates – cracked scales / blocks (cellular)
//   smooth – thin bark with mottling, lenticels, wrinkles, spines
//   strips – fibrous bark peeling in long vertical strips
export const BARK_RECIPES = {
  sal:        { kind: 'furrow', fu: 14, fv: 2, warp: 0.10, cross: 0.25, dark: '#2e241c', lite: '#7a6a58', mid: '#56483a', depth: 0.9 },
  neem:       { kind: 'furrow', fu: 16, fv: 4, warp: 0.18, cross: 0.55, dark: '#2c2926', lite: '#77706a', mid: '#4f4943', depth: 0.8 },
  mahua:      { kind: 'furrow', fu: 15, fv: 3, warp: 0.12, cross: 0.6, dark: '#24201c', lite: '#655a50', mid: '#43392f', depth: 0.95 },
  deodar:     { kind: 'furrow', fu: 16, fv: 3, warp: 0.08, cross: 0.45, dark: '#231e1a', lite: '#6a5e52', mid: '#463c33', depth: 0.9 },
  shisham:    { kind: 'furrow', fu: 10, fv: 2, warp: 0.16, cross: 0.15, dark: '#3f352c', lite: '#9c8e7c', mid: '#6e6252', depth: 0.75 },
  sandalwood: { kind: 'furrow', fu: 18, fv: 5, warp: 0.1, cross: 0.7, dark: '#1c1714', lite: '#4e423a', mid: '#332a24', depth: 0.7 },
  khejri:     { kind: 'furrow', fu: 12, fv: 3, warp: 0.25, cross: 0.5, dark: '#2e2924', lite: '#7a7066', mid: '#524a42', depth: 0.85 },
  hoak:       { kind: 'furrow', fu: 12, fv: 4, warp: 0.2, cross: 0.6, dark: '#38342f', lite: '#8e887e', mid: '#605a52', depth: 0.75 },
  palash:     { kind: 'furrow', fu: 18, fv: 2, warp: 0.3, cross: 0.2, dark: '#3a332c', lite: '#857b6e', mid: '#5e554b', depth: 0.6 },
  cashew:     { kind: 'furrow', fu: 13, fv: 4, warp: 0.3, cross: 0.5, dark: '#332c26', lite: '#7e7266', mid: '#585046', depth: 0.7 },
  olive:      { kind: 'furrow', fu: 8, fv: 3, warp: 0.45, cross: 0.4, twist: 0.25, dark: '#3e3a33', lite: '#97928a', mid: '#6a665e', depth: 0.95 },
  tamarind:   { kind: 'furrow', fu: 12, fv: 3, warp: 0.15, cross: 1.0, dark: '#1e1a17', lite: '#6e655d', mid: '#4a423b', depth: 1.0 },
  mango:      { kind: 'furrow', fu: 18, fv: 4, warp: 0.2, cross: 0.85, dark: '#221d19', lite: '#6e655c', mid: '#4c443d', depth: 0.85 },
  jacaranda:  { kind: 'plates', cx: 16, cy: 10, jit: 0.9, crack: '#3e342c', plate: '#5e5246', top: '#7e7062', gap: 0.1, depth: 0.6 },
  kadam:      { kind: 'plates', cx: 14, cy: 8, jit: 0.9, crack: '#47413a', plate: '#6a645a', top: '#878074', gap: 0.08, depth: 0.55 },
  bael:       { kind: 'plates', cx: 12, cy: 8, jit: 0.9, crack: '#3a342e', plate: '#787064', top: '#968e80', gap: 0.07, depth: 0.5 },
  amla:       { kind: 'plates', cx: 10, cy: 8, jit: 0.95, crack: '#3a2e26', plate: '#6e5c4e', top: '#8c7866', gap: 0.07, flake: 0.5, depth: 0.5 },
  jackfruit:  { kind: 'plates', cx: 16, cy: 12, jit: 0.9, crack: '#3a332c', plate: '#665c52', top: '#7e746a', gap: 0.05, warts: 0.6, depth: 0.45 },
  rhododendron: { kind: 'plates', cx: 10, cy: 5, jit: 0.9, crack: '#3a261c', plate: '#7a5644', top: '#9a7058', gap: 0.06, flake: 0.7, depth: 0.55 },
  ficus:      { kind: 'smooth', a: '#8a867c', b: '#a6a196', mottle: 0.5, lent: 0.35, lentCol: '#5e5a52', wrinkle: 0.5, depth: 0.35 },
  peepal:     { kind: 'smooth', a: '#7e7a72', b: '#a39e94', mottle: 0.7, lent: 0.2, lentCol: '#5a564e', wrinkle: 0.7, patches: '#b8b4a8', depth: 0.4 },
  banyan:     { kind: 'smooth', a: '#827c72', b: '#a8a296', mottle: 0.6, lent: 0.4, lentCol: '#5c564e', wrinkle: 0.6, patches: '#bcb6a8', depth: 0.4 },
  rubber:     { kind: 'smooth', a: '#7c766c', b: '#9c968a', mottle: 0.4, lent: 0.6, lentCol: '#5a554c', wrinkle: 0.2, depth: 0.3 },
  gulmohar:   { kind: 'smooth', a: '#77726a', b: '#97918a', mottle: 0.4, lent: 0.5, lentCol: '#544f48', wrinkle: 0.3, depth: 0.3 },
  amaltas:    { kind: 'smooth', a: '#7e7a72', b: '#a09b92', mottle: 0.5, lent: 0.2, lentCol: '#57534c', wrinkle: 0.2, cracks: 0.5, depth: 0.4 },
  frangipani: { kind: 'smooth', a: '#7e7a6e', b: '#9e998c', mottle: 0.3, lent: 0.7, lentCol: '#5c584e', wrinkle: 0.8, depth: 0.45 },
  litchi:     { kind: 'smooth', a: '#55493f', b: '#74665a', mottle: 0.5, lent: 0.3, lentCol: '#3a3029', wrinkle: 0.2, cracks: 0.6, depth: 0.4 },
  curry:      { kind: 'smooth', a: '#4e4640', b: '#6a615a', mottle: 0.4, lent: 0.6, lentCol: '#8a8278', wrinkle: 0.2, depth: 0.3 },
  saraca:     { kind: 'smooth', a: '#3e342e', b: '#5a4e46', mottle: 0.5, lent: 0.2, lentCol: '#2a221e', warts: 0.8, depth: 0.55 },
  mangrove:   { kind: 'smooth', a: '#6a6056', b: '#887c70', mottle: 0.5, lent: 0.8, lentCol: '#b2a898', wrinkle: 0.3, depth: 0.35 },
  moringa:    { kind: 'smooth', a: '#8e877a', b: '#aaa294', mottle: 0.6, lent: 0.2, lentCol: '#6a6358', cracks: 0.35, corky: 0.6, depth: 0.5 },
  semal:      { kind: 'smooth', a: '#7a7468', b: '#9a9384', mottle: 0.4, lent: 0.2, lentCol: '#5a554c', spines: 1, depth: 0.7 },
  kapok:      { kind: 'smooth', a: '#828070', b: '#a4a18e', mottle: 0.5, lent: 0.2, lentCol: '#5e5b4e', spines: 0.6, depth: 0.55 },
  tea:        { kind: 'smooth', a: '#6e6458', b: '#8c8274', mottle: 0.6, lent: 0.3, lentCol: '#4e463e', wrinkle: 0.2, depth: 0.25 },
  coffee:     { kind: 'smooth', a: '#7a7266', b: '#988e80', mottle: 0.5, lent: 0.2, lentCol: '#5a534a', cracks: 0.3, depth: 0.3 },
  // rain tree: dark, rough, deeply fissured into long corky ridges
  raintree:   { kind: 'furrow', fu: 12, fv: 3, warp: 0.22, cross: 0.55, dark: '#28221d', lite: '#6e6458', mid: '#4a4139', depth: 1.0 },
  // Indian almond: grey-brown, shallow vertical fissures that flake
  badam:      { kind: 'furrow', fu: 14, fv: 2, warp: 0.14, cross: 0.3, dark: '#3a352f', lite: '#8a8378', mid: '#625b52', depth: 0.6 },
  // pungam: smooth grey-brown with raised lenticel bumps
  pungam:     { kind: 'smooth', a: '#6c665c', b: '#8a8378', mottle: 0.5, lent: 0.55, lentCol: '#4e4a42', warts: 0.35, wrinkle: 0.2, depth: 0.4 },
  // copper pod: smooth pale grey, finely wrinkled
  copperpod:  { kind: 'smooth', a: '#77726a', b: '#9a958c', mottle: 0.45, lent: 0.3, lentCol: '#57534c', wrinkle: 0.45, depth: 0.35 },
  teak:       { kind: 'strips', fu: 22, a: '#6e6252', b: '#9c8e7a', dark: '#3e3428', peel: 0.5, depth: 0.6 },
  casuarina:  { kind: 'strips', fu: 18, a: '#5c4c3e', b: '#867260', dark: '#2e241c', peel: 0.7, depth: 0.75 },
};

function recipeBark(R, seed) {
  const n1 = makeFbm(seed, 4, 2, 5);
  const fine = makeFbm(seed + 13, 32, 32, 3);
  const grain = makeFbm(seed + 17, 48, 6, 3);
  const col = (k) => hex(R[k]);
  // hex() returns linear values; convert our sRGB-authored colours back to sRGB
  const lin2s = (c) => c.map((x) => (x <= 0.0031308 ? 12.92 * x : 1.055 * Math.pow(x, 1 / 2.4) - 0.055));
  const S = (k) => lin2s(col(k));
  if (R.kind === 'furrow') {
    // Deep-furrowed bark is a network of interlacing vertical ridges: the
    // edges of tall, thin cells are the furrows. fu = ridges around the tile,
    // fv = how many times a ridge splits/merges along it.
    const warp = makeFbm(seed + 3, 3, 2, 3);
    const cells = makeCells(seed + 5, R.fu, R.fv, 0.95);
    const dark = S('dark'), mid = S('mid'), lite = S('lite');
    const wid = 0.16 + 0.1 * (1 - R.depth);
    return (u, v) => {
      const w = warp(u, v) - 0.5;
      // Bend the furrows back into register at each tile boundary.
      const twist = R.twist ? R.twist * Math.sin(v * 2 * Math.PI) / (2 * Math.PI) : 0;
      const uu = u + w * R.warp + twist;
      const vv = (((v + w * R.warp * 0.5) % 1) + 1) % 1;
      const [f1, f2, cid] = cells(uu, vv);
      // distance to furrow, measured mostly across (furrows are vertical)
      const e = f2 - f1;
      const mottling = n1(u, v);
      const g = grain(uu, v);
      const wv = wid * (0.5 + 0.65 * mottling + 0.35 * g);
      let ridge = smooth(0.0, wv, e);
      // ridge tops are rounded, flanks fall steeply into the furrow
      let h = Math.sqrt(ridge);
      // horizontal checks cut each ridge into blocks (tamarind, mango, neem)
      if (R.cross > 0) {
        const K = Math.round(R.fv * 1.8 * (0.7 + 0.6 * cid));
        const q = (vv * K + cid * 7.31 + mottling * 0.6) % 1;
        const chk = smooth(0.035, 0.0, Math.min(q, 1 - q)) * smooth(0.2, 0.6, cid + R.cross - 0.5) * smooth(0.3, 0.8, ridge);
        h *= 1 - chk * 0.75; ridge *= 1 - chk * 0.8;
      }
      // Narrow secondary splits run with the grain and taper out where
      // the grain fades. Cut the same mark in both the albedo and relief.
      const split = smooth(0.36, 0.19, g) * smooth(0.26, 0.58, mottling) * R.depth;
      ridge *= 1 - 0.65 * split;
      h *= 1 - 0.48 * split;
      h = h * (0.75 + 0.25 * g) + fine(u, v) * 0.02;
      let c = mix(dark, mid, smooth(0.0, 0.5, ridge));
      c = mix(c, lite, smooth(0.55, 1.0, ridge) * (0.45 + 0.55 * mottling));
      c = mix(c, lite, (g - 0.5) * 0.18 * ridge);
      return { h, c };
    };
  }
  if (R.kind === 'plates') {
    const warp = makeFbm(seed + 19, 4, 4, 3);
    const cells = makeCells(seed + 21, R.cx, R.cy, R.jit);
    const crack = S('crack'), plate = S('plate'), top = S('top');
    const wart = makeCells(seed + 29, R.cx * 3, R.cy * 3, 0.9);
    return (u, v) => {
      const w = warp(u, v) - 0.5;
      const uu = ((u + w * 0.1) % 1 + 1) % 1, vv = ((v + w * 0.08) % 1 + 1) % 1;
      const [f1, f2, id] = cells(uu, vv);
      const gap = R.gap * (0.6 + 0.8 * fine(u, v));
      const e = smooth(0.0, gap, f2 - f1);
      const dome = 1 - smooth(0.0, 0.8, f1);
      const g = grain(u, v);
      let h = Math.sqrt(e) * (0.72 + 0.06 * dome + 0.08 * id + 0.14 * g) + fine(u, v) * 0.03;
      let c = mix(crack, mix(plate, top, id * 0.55 + dome * 0.2 + (g - 0.5) * 0.4 + (fine(u, v) - 0.5) * 0.25), smooth(0, 0.6, e));
      if (R.flake) { // some plates have shed, showing fresher under-bark
        const fl = id > 1 - R.flake * 0.4 ? 1 : 0;
        c = mix(c, mix(top, [0.78, 0.68, 0.56], 0.35), fl * e * 0.6);
        h -= fl * 0.12;
      }
      if (R.warts) {
        const [w1, , wid] = wart(u, v);
        const k = wid > 1 - R.warts * 0.5 ? smooth(0.3, 0.05, w1) : 0;
        h += k * 0.2; c = mix(c, top, k * 0.4);
      }
      return { h, c };
    };
  }
  if (R.kind === 'smooth') {
    const a = S('a'), b = S('b'), lc = S('lentCol');
    const mot = makeFbm(seed + 31, 3, 4, 5);
    const lent = makeCells(seed + 33, 9, 40, 0.9);
    const wr = makeFbm(seed + 35, 6, 22, 3);
    const crk = makeFbm(seed + 37, 8, 3, 4);
    const spines = makeCells(seed + 39, 7, 9, 0.8);
    const wart = makeCells(seed + 41, 14, 18, 0.9);
    const patchC = R.patches ? S('patches') : null;
    return (u, v) => {
      const m = mot(u, v);
      let c = mix(a, b, smooth(0.25, 0.75, m) * R.mottle + (1 - R.mottle) * 0.5 + (fine(u, v) - 0.5) * 0.25);
      let h = 0.5 + (m - 0.5) * 0.12 + fine(u, v) * 0.04;
      if (R.patches) { const p = smooth(0.5, 0.58, mot(u + 0.3, v)); c = mix(c, patchC, p * 0.5); }
      if (R.lent) { // horizontal lenticel dashes
        const [f1, , id] = lent(u, v);
        const k = id < R.lent * 0.6 ? smooth(0.32, 0.12, f1) : 0;
        c = mix(c, lc, k * 0.85); h += k * 0.15;
      }
      if (R.wrinkle) { // horizontal folds (figs, frangipani)
        const k = smooth(0.06, 0.0, Math.abs(wr(u, v) - 0.5)) * R.wrinkle;
        c = mix(c, mix(c, a, 0.6), k); h -= k * 0.2;
      }
      if (R.cracks) { // sparse vertical cracks as the bark ages
        const k = smooth(0.035, 0.0, Math.abs(crk(u, v) - 0.5)) * R.cracks;
        c = mix(c, mix(a, hex('#000000'), 0.5), k * 0.8); h -= k * 0.4;
      }
      if (R.corky) { const k = smooth(0.55, 0.8, fine(u, v)) * R.corky; c = mix(c, b, k * 0.5); h += k * 0.15; }
      if (R.warts) {
        const [w1, , wid] = wart(u, v);
        const k = wid > 1 - R.warts * 0.5 ? smooth(0.35, 0.05, w1) : 0;
        c = mix(c, lc, k * 0.5); h += k * 0.3;
      }
      if (R.spines) { // conical prickles (semal / kapok)
        const [f1, , id] = spines(u, v);
        const k = id < 0.7 * R.spines ? smooth(0.28, 0.0, f1) : 0;
        h += Math.pow(k, 1.6) * 0.7; c = mix(c, mix(b, hex('#ffffff'), 0.15), Math.pow(k, 2) * 0.5);
        c = mix(c, a, smooth(0.32, 0.26, f1) * (id < 0.7 * R.spines ? 0.5 : 0));
      }
      return { h: clamp01(h), c };
    };
  }
  // strips: fibrous bark in long vertical shreds
  const st = makeFbm(seed + 43, R.fu, 1, 4);
  const st2 = makeFbm(seed + 45, Math.round(R.fu * 1.7), 3, 3);
  const pl = makeFbm(seed + 47, Math.max(2, Math.round(R.fu / 3)), 2, 4);
  const A = S('a'), B = S('b'), Dk = S('dark');
  return (u, v) => {
    const sv = st(u, v) * 0.6 + st2(u, v) * 0.4;
    const k = smooth(0.3, 0.7, sv);
    let c = mix(Dk, mix(A, B, k), smooth(0.1, 0.45, k));
    let h = k * 0.8 + grain(u, v) * 0.2;
    // long shreds lifting away: lighter, raised, dark shadow along the edge
    const p = pl(u, v), th = 0.62 - R.peel * 0.1;
    const lift = smooth(th, th + 0.03, p), edge = smooth(th - 0.03, th, p) - lift;
    c = mix(c, mix(B, [0.8, 0.76, 0.7], 0.25), lift * 0.55);
    c = mix(c, Dk, edge * 0.7);
    h += lift * 0.25 - edge * 0.2;
    return { h: clamp01(h), c };
  };
}

// Each style returns {h, c} for (u,v): height 0..1 and sRGB-ish colour.
function barkStyle(style, seed) {
  if (BARK_RECIPES[style]) { const f = recipeBark(BARK_RECIPES[style], seed); f.raw = true; return f; }
  const n1 = makeFbm(seed, 4, 2, 5);
  const n2 = makeFbm(seed + 7, 16, 4, 4);
  const fine = makeFbm(seed + 13, 32, 32, 3);
  switch (style) {
    case 'oak': case 'acacia': case 'maple': case 'willow': {
      const fu = style === 'maple' ? 7 : style === 'willow' ? 6 : 9;
      const warp = makeFbm(seed + 3, 3, 2, 3);
      const rid = makeFbm(seed + 5, fu, style === 'willow' ? 3 : 2, 4);
      const dark = hex(style === 'acacia' ? '#2a211b' : style === 'maple' ? '#4a4640' : '#2b241e');
      const lite = hex(style === 'acacia' ? '#5f5246' : style === 'maple' ? '#8a8378' : style === 'willow' ? '#6d6253' : '#6f6455');
      return (u, v) => {
        const w = warp(u, v) - 0.5;
        let r = rid((u + w * 0.12 + (style === 'willow' ? v * 0.08 : 0)) % 1 + 1, v);
        r = 1 - Math.abs(r * 2 - 1);
        const furrow = smooth(0.35, 0.8, r);
        const h = furrow * (0.75 + 0.25 * n2(u, v)) + fine(u, v) * 0.08;
        const c = mix(dark, lite, furrow * 0.85 + fine(u, v) * 0.2);
        return { h, c };
      };
    }
    case 'pine': case 'spruce': case 'poplar': {
      // Layer interrupted, vertically elongated scales instead of a regular
      // polygon lattice. All warps repeat on the same tile boundaries.
      const pine = style === 'pine', poplar = style === 'poplar';
      const cells = makeCells(seed, poplar ? 17 : 13, poplar ? 4 : 8);
      const fibres = makeFbm(seed+81, 27, 4, 3);
      const plate = hex(pine ? '#725342' : poplar ? '#878779' : '#655444');
      const crack = hex(poplar ? '#605e52' : '#443329');
      const top = hex(pine ? '#a87858' : poplar ? '#b3b5a6' : '#91806d');
      return (u,v) => {
        const grain = fibres(u,v), n = n1(u,v), speck = fine(u,v);
        const [f1,f2,id] = cells(u + .13*n + .022*speck, v + .08*grain);
        const k = smooth(.01,.21,f2-f1 + .15*(speck-.5));
        const split = (1-k) * smooth(.22,.7,grain*.6+n*.4);
        const c = mix(mix(plate,top,id*.4+grain*.4+speck*.2),crack,split);
        return {h:.34+.35*grain+.16*speck-.34*split,c};
      };
    }
    case 'birch': {
      const len = makeCells(seed, 5, 22, 0.9);
      const patch = makeFbm(seed + 9, 3, 2, 4);
      return (u, v) => {
        const [f1, , id] = len(u, v);
        const dash = id > 0.55 ? smooth(0.45, 0.2, f1 * (1 + 0.5 * id)) : 0;
        const p = smooth(0.62, 0.75, patch(u, v));
        const base = mix(hex('#e9e4da'), hex('#d4cec2'), fine(u, v));
        let c = mix(base, hex('#1e1b19'), Math.max(dash * 0.9, p * 0.85));
        const h = 0.6 - dash * 0.4 - p * 0.3 + fine(u, v) * 0.05;
        return { h, c };
      };
    }
    case 'cherry': {
      const len = makeCells(seed, 4, 26, 0.8);
      return (u, v) => {
        const [f1, , id] = len(u, v);
        const dash = id > 0.4 ? smooth(0.35, 0.12, f1) : 0;
        const base = mix(hex('#543b34'), hex('#78594d'), n1(u, v) * 0.7 + fine(u, v) * 0.3);
        const c = mix(base, hex('#a88a70'), dash * 0.8);
        return { h: 0.5 + dash * 0.25 + fine(u, v) * 0.05, c };
      };
    }
    case 'beech': {
      const mot = makeFbm(seed + 21, 3, 3, 5);
      return (u, v) => {
        const m = mot(u, v);
        const c = mix(hex('#7d7c76'), hex('#a8a79f'), smooth(0.3, 0.7, m) * 0.8 + fine(u, v) * 0.2);
        return { h: 0.5 + (m - 0.5) * 0.25 + fine(u, v) * 0.05, c };
      };
    }
    case 'cypress': {
      const strips = makeFbm(seed + 4, 40, 1, 3);
      const strips2 = makeFbm(seed + 6, 24, 2, 3);
      return (u, v) => {
        const s = strips(u, v) * 0.34 + strips2(u, v) * 0.36 + n1(u,v)*.3;
        const k = smooth(0.35, 0.65, s);
        const c = mix(hex('#514439'), hex('#8d7963'), k * 0.72 + fine(u, v) * 0.28);
        return { h: k, c };
      };
    }
    case 'bamboo': {
      // green culm with a node ring once per tile
      const streak = makeFbm(seed + 41, 24, 2, 3);
      return (u, v) => {
        const d = Math.abs(v - 0.5);
        const node = smooth(0.03, 0.0, Math.abs(d - 0.47));
        const base = mix(hex('#5f8a2e'), hex('#87a843'), streak(u, v) * 0.6 + n1(u, v) * 0.4);
        const c = mix(base, hex('#c8b870'), node * 0.8);
        return { h: 0.6 + node * 0.4 - streak(u, v) * 0.05, c };
      };
    }
    case 'arjuna': {
      // smooth, pale, flaking in patches
      const patch = makeCells(seed + 3, 5, 7, 0.9);
      return (u, v) => {
        const [f1, f2, id] = patch(u, v);
        const edge = smooth(0.0, 0.06, f2 - f1);
        const c = mix(hex('#c9c2b2'), hex('#e6e0d2'), id * 0.6 + fine(u, v) * 0.4);
        return { h: 0.5 + edge * 0.2, c: mix(hex('#8a8070'), c, 0.7 + 0.3 * edge) };
      };
    }
    case 'eucalyptus': case 'guava': {
      // smooth bark shedding in long strips / patches
      const cells = style === 'eucalyptus' ? makeCells(seed + 51, 4, 9, 0.9) : makeCells(seed + 53, 5, 5, 0.9);
      const cols = style === 'eucalyptus'
        ? [hex('#e4ded2'), hex('#c8c2b0'), hex('#9aa08a'), hex('#d8c8a8')]
        : [hex('#a07a5a'), hex('#c09a78'), hex('#8a8a6a'), hex('#b08a68')];
      return (u, v) => {
        const [f1, f2, id] = cells(u, v);
        const edge = smooth(0.0, 0.05, f2 - f1);
        const c = mix(mix(cols[0], cols[1], id), mix(cols[2], cols[3], id), smooth(0.5, 0.9, n1(u, v)));
        return { h: 0.55 + edge * 0.15 + fine(u, v) * 0.05, c: mix(mix(c, hex('#6a6050'), 0.4), c, edge) };
      };
    }
    case 'papaya': {
      // Staggered oval leaf scars on a smooth green-grey stem.
      const base = hex('#859265'), pale = hex('#bdb899'), edge = hex('#62563f');
      return (u,v) => {
        const row = v*6, y = row%1-.5;
        const x = (u*3+Math.floor(row)*.5)%1-.5;
        const d = Math.hypot(x*2.9,(y+.8*x*x)*4.6);
        const scar = smooth(1.08,.82,d) * (.55+.4*n1(u,v));
        const c = mix(mix(base,pale,n1(u,v)*.65),mix(pale,edge,smooth(.4,.94,d)),scar);
        return {h:.5+.08*fine(u,v)+.19*scar,c};
      };
    }
    case 'date': {
      // diamond pattern of old leaf bases
      return (u, v) => {
        const drift = n1(u,v)*.58 + fine(u,v)*.18;
        const a = (u * 6 + v * 5 + drift) % 1, b = (u * 6 - v * 5 + 10 + drift) % 1;
        const d = Math.min(Math.abs(a - 0.5), Math.abs(b - 0.5));
        const k = .27 + .73*smooth(.01, .22, d + .1*(fine(u,v)-.5));
        const c = mix(hex('#3a2e22'), mix(hex('#7a6248'), hex('#9a7e5c'), n1(u, v)), k);
        return { h: k, c };
      };
    }
    case 'areca': case 'banana': {
      const streak = makeFbm(seed + 61, 20, 2, 3);
      const ring = makeFbm(seed + 63, 2, 12, 2);
      return (u, v) => {
        if (style === 'banana') {
          const s2 = streak(u, v);
          const c = mix(mix(hex('#5a7a32'), hex('#8a9a4a'), s2), hex('#6a5034'), smooth(0.55, 0.8, n1(u, v)));
          return { h: 0.5 + s2 * 0.3, c };
        }
        const band = (v * 10 + ring(u, v) * 0.3) % 1;
        const r = smooth(0.0, 0.06, band) * smooth(0.14, 0.06, band);
        const c = mix(mix(hex('#8a8e80'), hex('#a8ac9a'), fine(u, v)), hex('#4a4a40'), r * 0.7);
        return { h: 0.6 - r * 0.4, c };
      };
    }
    case 'coconut': case 'palmyra': {
      const ring = makeFbm(seed + 37, 2, 10, 3);
      const dark = style === 'palmyra' ? hex('#3a3530') : hex('#5d554a');
      const lite = style === 'palmyra' ? hex('#6a625a') : hex('#a49a88');
      return (u, v) => {
        const band = (v * (style === 'palmyra' ? 8 : 18) + ring(u, v) * 0.5) % 1;
        const scar = smooth(0.0, 0.08, band) * smooth(0.3, 0.12, band);
        const k = 1 - scar * 0.7;
        const c = mix(dark, lite, k * 0.8 + fine(u, v) * 0.2);
        return { h: k * 0.8 + fine(u, v) * 0.2, c };
      };
    }
    case 'palm': {
      const ring = makeFbm(seed + 31, 2, 10, 3);
      return (u, v) => {
        const band = (v * 14 + ring(u, v) * 0.6) % 1;
        const scar = smooth(0.0, 0.12, band) * smooth(0.45, 0.2, band);
        const k = 1 - scar * 0.8;
        const c = mix(hex('#4a4136'), hex('#8c8270'), k * 0.85 + fine(u, v) * 0.15);
        return { h: k * 0.8 + fine(u, v) * 0.2, c };
      };
    }
    case 'olive': default: {
      const warp = makeFbm(seed + 3, 3, 3, 4);
      const rid = makeFbm(seed + 5, 5, 3, 5);
      return (u, v) => {
        const w = warp(u, v) - 0.5;
        let r = rid(((u + w * 0.3 + v * 0.2) % 1 + 1) % 1, v);
        r = 1 - Math.abs(r * 2 - 1);
        const k = smooth(0.3, 0.85, r);
        const c = mix(hex('#3c3832'), hex('#9a958a'), k * 0.85 + fine(u, v) * 0.15);
        return { h: k * 0.9 + fine(u, v) * 0.1, c };
      };
    }
  }
}

const barkCache = new Map();
export function barkTextures(style, tint = '#ffffff', depth = 1, size = 512) {
  const key = `${style}|${tint}|${depth}|${size}`;
  if (barkCache.has(key)) return barkCache.get(key);
  const seed = hashSeed('bark',style);
  const fn = barkStyle(style,seed);
  const variation = makeFbm(seed+271, 7, 3, 3);
  const fibres = makeFbm(seed+272, 53, 8, 2);
  const N = size;
  const H = new Float32Array(N * N);
  const col = new Uint8ClampedArray(N * N * 4);
  const t = hex(tint);
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const u = x/N, v = y/N;
      const mottling = variation(u,v)-.5, streak = fibres(u,v)-.5;
      const sample = fn((u+.038*mottling+.008*streak+1)%1, (v+.025*mottling+1)%1);
      const h = sample.h + .085*streak;
      const c = sample.c.map(channel=>channel*(1+.42*mottling+.28*streak));
      const i = y * N + x;
      H[i] = h;
      if (fn.raw) {
        // recipe styles are authored as final sRGB albedo
        // the scene's sky fill is strong, so photo-measured albedo renders
        // about twice as bright; 0.55 calibrates the recipes to the scene
        const ao2 = (0.78 + 0.22 * clamp01(h)) * 0.55;
        // warm bias: trunks are lit mostly by the blue sky fill, which
        // otherwise turns every brown bark slate-grey
        col[i * 4] = 255 * clamp01(c[0] * t[0] * ao2 * 1.16);
        col[i * 4 + 1] = 255 * clamp01(c[1] * t[1] * ao2 * 1.0);
        col[i * 4 + 2] = 255 * clamp01(c[2] * t[2] * ao2 * 0.8);
        col[i * 4 + 3] = 255;
        continue;
      }
      // crevices darker than ridges; the style palettes were authored too
      // dark (most barks averaged ~12% sRGB, which rendered near-black and
      // picked up the blue sky), so lift them toward measured bark albedo
      const ao = 0.62 + 0.38 * clamp01(h);
      // (slight warm bias offsets the cool sky fill that dominates trunks)
      col[i * 4] = 255 * clamp01(Math.pow(c[0] * t[0], 0.66) * ao * 1.14);
      col[i * 4 + 1] = 255 * clamp01(Math.pow(c[1] * t[1], 0.66) * ao * 1.08);
      col[i * 4 + 2] = 255 * clamp01(Math.pow(c[2] * t[2], 0.66) * ao * 0.98);
      col[i * 4 + 3] = 255;
    }
  normalizeAlbedo(col);
  const nrm = new Uint8ClampedArray(N * N * 4);
  const s = 6.5 * Math.sqrt(depth);
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const l = H[y * N + ((x - 1 + N) % N)], r = H[y * N + ((x + 1) % N)];
      const d = H[((y - 1 + N) % N) * N + x], u = H[((y + 1) % N) * N + x];
      let nx = (l - r) * s, ny = (d - u) * s, nz = 1;
      const len = Math.hypot(nx, ny, nz);
      const i = (y * N + x) * 4;
      nrm[i] = (nx / len * 0.5 + 0.5) * 255;
      nrm[i + 1] = (ny / len * 0.5 + 0.5) * 255;
      nrm[i + 2] = (nz / len * 0.5 + 0.5) * 255;
      nrm[i + 3] = 255;
    }
  const map = dataTex(col, N, true);
  const normalMap = dataTex(nrm, N, false);
  const out = { map, normalMap, colorData: col, size: N };
  barkCache.set(key, out);
  return out;
}

// Physically based renderers expect bark albedo of roughly 0.1–0.2 linear
// (measured bark: dark furrowed ~0.08, typical grey-brown ~0.15, birch ~0.5).
// The palettes above were tuned by eye against a strong sky fill and many
// averaged only ~0.04 linear, which reads as near-black under PBR lighting in
// other engines. Lift dark barks toward that band in linear space — a single
// multiplier, so pattern contrast and hue are kept — and leave light barks
// (birch, arjuna, eucalyptus, poplar…) alone.
export const BARK_ALBEDO = { floor: 0.15, keep: 0.35 };
const s2l = new Float32Array(256).map((_, i) => { const s = i / 255; return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4); });
const l2s = (x) => (x <= 0.0031308 ? 12.92 * x : 1.055 * Math.pow(x, 1 / 2.4) - 0.055);
export function barkLinearMean(col) {
  let m = 0;
  for (let i = 0; i < col.length; i += 4) m += 0.2126 * s2l[col[i]] + 0.7152 * s2l[col[i + 1]] + 0.0722 * s2l[col[i + 2]];
  return m / (col.length / 4);
}
function normalizeAlbedo(col) {
  const m = barkLinearMean(col);
  const { floor, keep } = BARK_ALBEDO;
  if (!(m > 0) || m >= floor) return;
  const k = (floor - (floor - m) * keep) / m;
  for (let i = 0; i < col.length; i += 4)
    for (let c = 0; c < 3; c++) col[i + c] = Math.round(255 * Math.min(1, l2s(s2l[col[i + c]] * k)));
}

function dataTex(arr, N, srgb) {
  // canvas-backed so GLTFExporter can write it as PNG
  const cv = document.createElement('canvas');
  cv.width = cv.height = N;
  cv.getContext('2d').putImageData(new ImageData(arr, N, N), 0, 0);
  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = 8;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  return tex;
}

// ── leaves ──────────────────────────────────────────────────
// A leaf outline along +y (base at 0, tip at len).
function leafOutline(shape, len, wid, rng) {
  const pts = [];
  const N = 48;
  const prof = (t) => {
    // half-width at t∈[0,1] along the blade
    switch (shape) {
      case 'willow': case 'olive':
        return wid * Math.pow(Math.sin(Math.PI * Math.pow(t, 0.8)), 1.1) * (shape === 'willow' ? 0.5 : 0.6);
      case 'poplar':
        return wid * (t < 0.3 ? Math.sin((t / 0.3) * Math.PI * 0.5) * 1.05 : (1 - t) / 0.7) ;
      case 'birch': {
        const b = Math.sin(Math.PI * Math.pow(t, 0.75)) * (1 - t * 0.25);
        const ser = 1 - 0.07 * Math.abs(Math.sin(t * 46)) - 0.04 * Math.abs(Math.sin(t * 13));
        return wid * b * ser;
      }
      case 'beech':
        return wid * Math.sin(Math.PI * Math.pow(t, 0.85)) * (1 - 0.04 * Math.sin(t * 40));
      case 'cherry':
        return wid * Math.sin(Math.PI * Math.pow(t, 0.7)) * (1 - 0.05 * Math.abs(Math.sin(t * 60)));
      case 'ficus':
        return wid * Math.pow(Math.sin(Math.PI * Math.pow(t, 0.62)), 0.8) * (t > 0.85 ? 1 - (t - 0.85) * 3.5 : 1);
      case 'mango': case 'bamboo':
        return wid * Math.pow(Math.sin(Math.PI * Math.pow(t, 0.78)), 0.9);
      case 'jamun': case 'arjuna': case 'sandal': case 'sal':
        return wid * Math.pow(Math.sin(Math.PI * Math.pow(t, shape === 'sal' ? 0.62 : 0.8)), shape === 'arjuna' ? 0.6 : 0.85);
      case 'peepal': {
        // cordate blade with a long drip-tip "tail"
        if (t > 0.72) return wid * 0.5 * Math.pow((1 - t) / 0.28, 1.6) * 0.5;
        const u = t / 0.72;
        return wid * (0.55 + 0.45 * Math.sin(Math.PI * Math.pow(u, 0.55))) * (u < 0.08 ? 0.75 + u * 3 : 1) * (1 - Math.pow(u, 4) * 0.75);
      }
      case 'teak': case 'kadam':
        return wid * Math.pow(Math.sin(Math.PI * Math.pow(t, 0.6)), 0.75) * (1 - 0.03 * Math.abs(Math.sin(t * 30)));
      case 'ashoka':
        return wid * Math.pow(Math.sin(Math.PI * Math.pow(t, 0.85)), 1.0) * (1 + 0.14 * Math.sin(t * 38));
      case 'leaflet':
        return wid * Math.pow(Math.sin(Math.PI * Math.pow(t, 0.8)), 0.9);
      case 'palash':
        return wid * Math.pow(Math.sin(Math.PI * Math.pow(t, 0.48)), 0.7);
      case 'badam':
        // obovate: narrow wedge base, broadest near the tip, blunt apex
        return wid * Math.pow(Math.sin(Math.PI * Math.pow(t, 1.9)), 0.75) * (0.35 + 0.65 * Math.min(1, t * 1.6));
      case 'poplar': {
        // Broad deltoid base, toothed margins and a fine point.
        const taper = t < 0.18 ? Math.pow(t / 0.18, 0.42) : (1 - t) / 0.82;
        return wid * taper * (1 - 0.055 * Math.abs(Math.sin(37 * t)));
      }
      case 'oak': {
        const base = Math.sin(Math.PI * Math.pow(t, 0.9)) * (0.55 + 0.45 * t);
        const lobes = 0.55 + 0.45 * Math.abs(Math.sin(t * Math.PI * 4.5));
        return wid * base * lobes;
      }
      default:
        return wid * Math.sin(Math.PI * t);
    }
  };
  for (let i = 0; i <= N; i++) { const t = i / N; pts.push([prof(t), t * len]); }
  for (let i = N; i >= 0; i--) { const t = i / N; pts.push([-prof(t) * (0.96 + 0.08 * rng.next()), t * len]); }
  return pts;
}

function drawBlade(ctx, x, y, ang, len, wid, shape, fill, vein, rng) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(ang);
  if (shape === 'maple') {
    // palmate, five pointed lobes
    ctx.beginPath();
    const R = len * 0.55;
    const cy = len * 0.45;
    for (let i = 0; i <= 200; i++) {
      const th = (i / 200) * Math.PI * 2;
      const a = th - Math.PI / 2;
      const lobe = Math.pow(Math.abs(Math.cos(th * 2.5)), 0.6);
      const notch = th > Math.PI * 0.85 && th < Math.PI * 1.15 ? 0.35 : 1;
      const r = R * (0.45 + 0.55 * lobe) * notch * (1 - 0.06 * Math.abs(Math.sin(th * 18)));
      const px = Math.cos(a) * r, py = cy - Math.sin(a) * r * -1;
      i ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
    }
    ctx.closePath();
  } else {
    const pts = leafOutline(shape, len, wid, rng);
    ctx.beginPath();
    pts.forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
    ctx.closePath();
  }
  const g = ctx.createLinearGradient(-wid, 0, wid, len);
  g.addColorStop(0, fill[0]);
  g.addColorStop(1, fill[1]);
  ctx.fillStyle = g;
  ctx.fill();
  // midrib + veins, clipped to the blade so they can never stick out past the edge
  ctx.save();
  ctx.clip();
  ctx.globalAlpha = 0.75;
  ctx.strokeStyle = vein;
  ctx.lineWidth = Math.max(1, wid * 0.06);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(0, len * (shape === 'maple' ? 0.9 : 0.97));
  ctx.stroke();
  ctx.lineWidth = Math.max(0.6, wid * 0.025);
  const nv = shape === 'willow' || shape === 'olive' ? 5 : 7;
  for (let i = 1; i < nv; i++) {
    const t = i / nv;
    for (const s of [-1, 1]) {
      ctx.beginPath();
      // curved secondary vein running out toward (not past) the margin
      ctx.moveTo(0, t * len * 0.9);
      ctx.quadraticCurveTo(s * wid * 0.35, t * len * 0.9 + len * 0.03, s * wid * 0.8, t * len * 0.9 + len * 0.11);
      ctx.stroke();
    }
  }
  ctx.restore();
  ctx.restore();
}

// Largest scale (≤1) at which a blade drawn at (x,y), rotated by ang, stays inside its S×S cell.
function fitScale(x, y, ang, len, wid, S, margin = 0.02) {
  const m = S * margin, c = Math.cos(ang), sn = Math.sin(ang);
  let k = 1;
  const pts = [[0, len], [wid, len * 0.3], [-wid, len * 0.3], [wid, len * 0.5], [-wid, len * 0.5], [wid, len * 0.7], [-wid, len * 0.7]];
  for (const [lx, ly] of pts) {
    const qx = lx * c - ly * sn, qy = lx * sn + ly * c;
    for (const [b, q] of [[x, qx], [y, qy]]) {
      if (q > 1e-6) k = Math.min(k, (S - m - b) / q);
      else if (q < -1e-6) k = Math.min(k, (b - m) / -q);
    }
  }
  return Math.max(0.2, k);
}

function shade(hexc, f, hueShift = 0) {
  const c = new THREE.Color(hexc);
  const hsl = {};
  c.getHSL(hsl);
  c.setHSL((hsl.h + hueShift + 1) % 1, Math.min(1, hsl.s * (0.9 + 0.2 * f)), Math.min(1, hsl.l * f));
  return '#' + c.getHexString();
}

// Draw a curved centre line and return its exact attachment points.
// The linear y coordinate keeps the spacing of opposite leaf pairs intact.
function sprigAxis(ctx, S, y0, y1, lean, bow) {
  const base = S * 0.5;
  ctx.beginPath();
  ctx.moveTo(base, S * y0);
  ctx.quadraticCurveTo(base + S * bow, S * (y0 + y1) / 2, base + S * lean, S * y1);
  ctx.stroke();
  return t => [base + S * t * (2 * (1 - t) * bow + t * lean), S * (y0 + (y1 - y0) * t)];
}

// Draws one card: a short twig carrying several leaves / needles.
function drawSprig(ctx, S, shape, type, color, rng, variant) {
  const twig = '#4a3a2c';
  ctx.lineCap = 'round';
  if (type === 'needle' && shape === 'casuarina') {
    // drooping, jointed green strands hanging from a twig
    ctx.strokeStyle = twig; ctx.lineWidth = S * 0.012;
    ctx.beginPath(); ctx.moveTo(S * 0.5, S); ctx.lineTo(S * 0.5, S * 0.55); ctx.stroke();
    for (let i = 0; i < 46; i++) {
      const x0 = S * (0.5 + rng.signed() * 0.05), y0 = S * (0.55 + rng.next() * 0.4);
      const ang = rng.signed() * 0.5;
      const L = S * (0.45 + rng.next() * 0.4);
      ctx.strokeStyle = shade(color, 0.75 + rng.next() * 0.45);
      ctx.lineWidth = S * 0.006;
      ctx.beginPath(); ctx.moveTo(x0, y0);
      ctx.quadraticCurveTo(x0 + Math.sin(ang) * L * 0.6, y0 - L * 0.5, x0 + Math.sin(ang) * L, y0 - L * 0.95);
      ctx.stroke();
    }
    return;
  }
  if (type === 'needle') {
    const long = shape === 'pine' || shape === 'chir';
    // twig up the middle, needles around it
    ctx.strokeStyle = twig;
    ctx.lineWidth = S * 0.018;
    const axis = sprigAxis(ctx, S, 1, 0.06, rng.signed() * 0.085, rng.signed() * 0.075);
    const n = long ? 105 : 160;
    for (let i = 0; i < n; i++) {
      const t = Math.pow(rng.next(), 0.9);
      const [x, y] = axis(t);
      const side = rng.chance(0.5) ? 1 : -1;
      const ang = side * (long ? 0.35 + rng.next() * 0.5 : 0.7 + rng.next() * 0.6) - (long ? 0 : 0.2 * side);
      const L = Math.min(y - S * 0.02, S * (long ? 0.28 + rng.next() * 0.12 : 0.12 + rng.next() * 0.05) * (1 - t * 0.35));
      const tone = 0.75 + rng.next() * 0.45;
      ctx.strokeStyle = shade(color, tone, rng.signed() * 0.015);
      ctx.lineWidth = S * (long ? 0.012 : 0.011);
      ctx.beginPath();
      ctx.moveTo(x, y);
      const ex = x + Math.sin(ang) * L, ey = y - Math.cos(ang) * L;
      ctx.quadraticCurveTo(x + Math.sin(ang) * L * 0.5, y - Math.cos(ang) * L * 0.6 - S * 0.01, ex, ey);
      ctx.stroke();
    }
    return;
  }
  if (type === 'frond' && shape === 'fan') return drawFan(ctx, S, color, rng);
  if (type === 'frond' && shape === 'papaya') return drawPapaya(ctx, S, color, rng);
  if (type === 'frond' && shape === 'banana') return drawBanana(ctx, S, color, rng, variant);
  if (type === 'frond') {
    // whole frond in the cell: rachis bottom→top, leaflets / pinnae both sides
    const fern = shape === 'fern';
    ctx.strokeStyle = fern ? shade(color, 0.6) : '#6b6a3a';
    ctx.lineWidth = S * (fern ? 0.012 : 0.018);
    ctx.beginPath(); ctx.moveTo(S * 0.5, S); ctx.lineTo(S * 0.5, S * 0.02); ctx.stroke();
    const n = fern ? 26 : 34;
    for (let i = 1; i < n; i++) {
      const t = i / n;
      const y = S * (1 - t * 0.98);
      const half = S * 0.47 * Math.pow(Math.sin(Math.PI * Math.min(1, 0.08 + t * 0.95)), 0.6);
      for (const sg of [-1, 1]) {
        const tone = 0.8 + rng.next() * 0.4;
        if (fern) {
          // pinna with small lobes
          const len = half * (0.85 + rng.next() * 0.15);
          const steps = 7;
          for (let k = 0; k < steps; k++) {
            const q = (k + 0.5) / steps;
            const px = S * 0.5 + sg * len * q, py = y - len * q * 0.35;
            ctx.fillStyle = shade(color, tone * (1.05 - q * 0.2));
            ctx.beginPath();
            ctx.ellipse(px, py, len / steps * 0.62, S * 0.012 * (1 - q * 0.5) + 1, sg * -0.35, 0, Math.PI * 2);
            ctx.fill();
          }
        } else {
          // long strap leaflet, angled toward the tip, slight sag
          const len = half * (.74 + rng.next() * .32);
          const ang = sg * (1.04 + rng.signed() * .19);
          const ex = S * 0.5 + Math.sin(ang) * len, ey = y - Math.cos(ang) * len * 0.55;
          const g = ctx.createLinearGradient(S * 0.5, y, ex, ey);
          g.addColorStop(0, shade(color, tone * 0.85));
          g.addColorStop(1, shade(color, tone * 1.12, 0.01));
          const mid = (ex + S*.5)*.5, sag = len*rng.range(-.09,.1);
          const w = S*.021*(1-t*.51)*rng.range(.72,1.16);
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.moveTo(S*.5,y-.25*w);
          ctx.quadraticCurveTo(mid,(y+ey)*.5+sag-w,ex,ey);
          ctx.quadraticCurveTo(mid,(y+ey)*.5+sag+w,S*.5,y+.25*w);
          ctx.closePath(); ctx.fill();
        }
      }
    }
    return;
  }
  if (type === 'scale') {
    // flattened cypress-like sprays: recursive fronds of overlapping scales
    const frond = (x, y, ang, len, depth) => {
      const steps = Math.max(4, Math.floor(len / (S * 0.018)));
      let px = x, py = y;
      let nextFork = 3, sign = rng.next() < 0.5 ? -1 : 1;
      const drift = rng.signed() * 0.27;
      for (let i = 0; i < steps; i++) {
        const t = i / steps;
        ang += drift / steps;
        const w = S * 0.022 * (1 - t * 0.6) * (depth ? 0.8 : 1);
        ctx.fillStyle = shade(color, 0.8 + rng.next() * 0.4);
        ctx.beginPath();
        ctx.ellipse(px, py, w, w * 1.6, ang, 0, Math.PI * 2);
        ctx.fill();
        if (depth < 2 && i === nextFork) {
          const fork = ang + sign * rng.range(0.43, 0.91);
          const reach = len * rng.range(0.36, 0.56) * (1 - 0.76 * t);
          frond(px, py, fork, Math.min(reach, (py - S * 0.025) / Math.max(0.1, Math.cos(fork))), depth + 1);
          nextFork += 2 + Math.floor(rng.next() * 3);
          sign *= -1;
        }
        px += Math.sin(ang) * (len / steps);
        py -= Math.cos(ang) * (len / steps);
      }
    };
    frond(S * 0.5, S * 0.99, rng.signed() * 0.1, S * 0.9, 0);
    return;
  }
  if (shape === 'acacia' || shape === 'gulmohar' || shape === 'babool' || shape === 'khejri' || shape === 'jacaranda' || shape === 'raintree' || shape === 'copperpod') {
    // bipinnate: pinnae with many tiny leaflets (rain tree: fewer, larger)
    const big = shape === 'raintree' ? 1.7 : shape === 'copperpod' ? 1.15 : 1;
    const [leaflets, tiers, spread] = {
      raintree: [6, 4, 1.04], copperpod: [9, 6, 1.16], acacia: [8, 5, 1.25],
      gulmohar: [13, 8, 1.32], babool: [7, 4, 1.08], khejri: [8, 3, 0.92], jacaranda: [11, 7, 1.19],
    }[shape];
    ctx.strokeStyle = twig;
    ctx.lineWidth = S * 0.012;
    const axis = sprigAxis(ctx, S, 1, 0.2, rng.signed() * 0.095, rng.signed() * 0.12);
    const pairs = tiers + [0, -1, 1, 0][variant];
    for (let p = 0; p < pairs; p++) {
      const f = p / (pairs - 1);
      const [x0, y0] = axis(0.15 + 0.85 * f);
      for (const s of [-1, 1]) {
        const ang = s * (spread - 0.19 * f + rng.signed() * 0.15);
        // Reserve room for the upper leaflet of the last pair so the
        // adjacent atlas cell never clips a spray into a straight line.
        const room = y0 - S * (0.015 + 0.048 * big);
        const len = Math.min(S * 0.34 * (1 - 0.34 * f) * rng.range(0.9, 1.08), room / Math.cos(ang));
        ctx.strokeStyle = shade(color, 0.7);
        ctx.lineWidth = S * 0.005;
        ctx.beginPath(); ctx.moveTo(x0, y0);
        const ex = x0 + Math.sin(ang) * len, ey = y0 - Math.cos(ang) * len;
        ctx.lineTo(ex, ey); ctx.stroke();
        for (let k = 1; k < leaflets; k++) {
          const t = k / leaflets;
          const lx = x0 + Math.sin(ang) * len * t, ly = y0 - Math.cos(ang) * len * t;
          for (const s2 of [-1, 1]) {
            ctx.fillStyle = shade(color, 0.85 + rng.next() * 0.3);
            ctx.beginPath();
            ctx.ellipse(lx + Math.cos(ang) * s2 * S * 0.022 * big, ly + Math.sin(ang) * s2 * S * 0.022 * big, S * 0.011 * big, S * 0.026 * big, ang + s2 * 0.4, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
    }
    return;
  }
  if (PINNATE[shape]) return drawPinnate(ctx, S, PINNATE[shape], color, rng, variant);
  if (shape === 'bael' || shape === 'palash' || shape === 'rubber') return drawTrifoliate(ctx, S, shape, color, rng, variant);
  if (shape === 'semal' || shape === 'kapok') return drawPalmate(ctx, S, color, rng, variant, shape);
  // broadleaf sprig: twig with leaves alternating along it
  const cfg = BROAD[shape];
  const nLeaves = cfg ? (variant === 3 ? 1 : cfg.n + (variant % 2)) : shape === 'willow' ? 7 : shape === 'olive' ? 7 : variant === 3 ? 1 : 3 + (variant % 3);
  const single = nLeaves === 1;
  ctx.strokeStyle = twig;
  ctx.lineWidth = S * 0.014;
  const lean = single ? 0 : (variant - 1) * 0.075 + rng.signed() * 0.04;
  const axis = sprigAxis(ctx, S, 1, single ? 0.92 : 0.32, lean, single ? 0 : rng.signed() * 0.12);
  const big = cfg ? cfg.big : shape === 'maple' ? 0.42 : shape === 'oak' ? 0.4 : shape === 'poplar' ? 0.34 : 0.36;
  for (let i = 0; i < nLeaves; i++) {
    const isTip = i === nLeaves - 1;
    const t = isTip ? 1 : 0.15 + 0.85 * (i + rng.signed() * 0.16) / (nLeaves - 1);
    const [x, y] = axis(t);
    const side = (i + variant) % 2 ? 1 : -1;
    const ang = Math.PI + (isTip ? lean + rng.signed() * 0.15 : side * (0.8 - t * 0.28 + rng.next() * 0.48));
    const sizeF = (single ? 1.9 : 1) * (0.8 + rng.next() * 0.35) * (shape === 'willow' || shape === 'olive' ? 0.9 : 1);
    const len = S * big * sizeF * (shape === 'willow' ? 1.25 : 1);
    const wid = len * (cfg ? cfg.w : shape === 'willow' ? 0.18 : shape === 'olive' ? 0.2 : shape === 'poplar' ? 0.48 : shape === 'birch' ? 0.38 : shape === 'beech' ? 0.36 : 0.4);
    const tone = 0.85 + rng.next() * 0.3;
    const fill = shape === 'mango' && variant === 2 && i >= nLeaves - 2 ? [shade('#7a5a2a', tone), shade('#5a4a24', tone)] // bronze new flush at the tip
      : shape === 'badam' && variant === 1 && i === 0 ? [shade('#b0402a', tone), shade('#8a3020', tone)] // an old leaf turning red before it falls
      : shape === 'olive'
      ? [shade(color, tone * 1.0), shade('#7f8a6c', tone * 0.9)]
      : [shade(color, tone * 1.12, 0.01), shade(color, tone * 0.85, -0.01)];
    const k = shape === 'maple' ? 1 : fitScale(x, y, ang, len, wid, S);
    drawBlade(ctx, x, y, ang, len * k, wid * k, cfg?.o || shape, fill, shade(color, 1.25), rng);
  }
}

function drawBlossom(ctx, S, color, rng, shape) {
  if (shape === 'palash') {
    // flame-of-the-forest: clusters of curved orange "claws" on bare dark twigs
    ctx.strokeStyle = '#3a2a22'; ctx.lineWidth = S * 0.016;
    ctx.beginPath(); ctx.moveTo(S * 0.5, S); ctx.quadraticCurveTo(S * 0.45, S * 0.5, S * 0.55, S * 0.1); ctx.stroke();
    for (let i = 0; i < 22; i++) {
      const t = rng.next();
      const x = S * (0.5 + (0.05 - t * 0.05)) + rng.signed() * S * 0.06, y = S * (0.15 + t * 0.7);
      const a = rng.signed() * 1.4 - Math.PI / 2;
      const L = S * (0.1 + rng.next() * 0.05);
      ctx.strokeStyle = shade(color, 0.9 + rng.next() * 0.25);
      ctx.lineWidth = S * 0.028;
      ctx.beginPath(); ctx.moveTo(x, y);
      ctx.quadraticCurveTo(x + Math.cos(a) * L, y + Math.sin(a) * L * 0.4, x + Math.cos(a) * L * 0.8, y + Math.sin(a) * L + L * 0.5);
      ctx.stroke();
    }
    return;
  }
  if (shape === 'amaltas') {
    // golden shower: long pendant chains of yellow flowers
    for (let c = 0; c < 4; c++) {
      const x0 = S * (0.3 + c * 0.13 + rng.signed() * 0.03);
      ctx.strokeStyle = '#6a5a2a'; ctx.lineWidth = S * 0.006;
      ctx.beginPath(); ctx.moveTo(x0, S); ctx.lineTo(x0 + rng.signed() * S * 0.04, S * 0.04); ctx.stroke();
      for (let i = 0; i < 16; i++) {
        const t = i / 16, x = x0 + rng.signed() * S * 0.035, y = S * (0.95 - t * 0.9), r = S * (0.026 - t * 0.008);
        for (let k = 0; k < 5; k++) {
          const a = (k / 5) * Math.PI * 2;
          ctx.fillStyle = shade(color, 0.9 + rng.next() * 0.2);
          ctx.beginPath(); ctx.ellipse(x + Math.cos(a) * r * 0.6, y + Math.sin(a) * r * 0.6, r * 0.55, r * 0.4, a, 0, Math.PI * 2); ctx.fill();
        }
      }
    }
    return;
  }
  if (shape === 'semal') {
    // fleshy red cups on a bare twig
    ctx.strokeStyle = '#4a3a2c'; ctx.lineWidth = S * 0.02;
    ctx.beginPath(); ctx.moveTo(S * 0.5, S); ctx.quadraticCurveTo(S * 0.55, S * 0.5, S * 0.45, S * 0.1); ctx.stroke();
    for (let i = 0; i < 6; i++) {
      const x = S * (0.35 + rng.next() * 0.3), y = S * (0.15 + rng.next() * 0.7), r = S * (0.07 + rng.next() * 0.02);
      for (let k = 0; k < 5; k++) {
        const a = -Math.PI / 2 + (k - 2) * 0.45;
        ctx.fillStyle = shade(color, 0.85 + rng.next() * 0.25);
        ctx.beginPath(); ctx.ellipse(x + Math.cos(a) * r * 0.5, y + Math.sin(a) * r * 0.5, r * 0.32, r * 0.62, a + Math.PI / 2, 0, Math.PI * 2); ctx.fill();
      }
    }
    return;
  }
  if (shape === 'babool') {
    // small yellow puffballs among fine leaves
    for (let i = 0; i < 16; i++) {
      const x = S * (0.15 + rng.next() * 0.7), y = S * (0.15 + rng.next() * 0.7), r = S * (0.035 + rng.next() * 0.015);
      ctx.fillStyle = shade(color, 0.85 + rng.next() * 0.3);
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = shade(color, 1.2);
      for (let k = 0; k < 14; k++) { const a = rng.next() * 6.28; ctx.fillRect(x + Math.cos(a) * r, y + Math.sin(a) * r, S * 0.006, S * 0.006); }
    }
    return;
  }
  if (shape === 'kadam') {
    // golf-ball flower heads with radiating styles
    for (let i = 0; i < 4; i++) {
      const cx = S * (0.3 + rng.next() * 0.4), cy = S * (0.25 + rng.next() * 0.5), r = S * (0.09 + rng.next() * 0.03);
      ctx.fillStyle = shade(color, 0.85); ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
      for (let k = 0; k < 90; k++) {
        const a = rng.next() * Math.PI * 2, rr = r * Math.sqrt(rng.next());
        ctx.fillStyle = shade('#f4efd0', 0.9 + rng.next() * 0.2);
        ctx.fillRect(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr, S * 0.008, S * 0.008);
      }
    }
    return;
  }
  ctx.strokeStyle = '#4a3326';
  ctx.lineWidth = S * 0.014;
  ctx.beginPath(); ctx.moveTo(S * 0.5, S); ctx.lineTo(S * 0.5, S * 0.4); ctx.stroke();
  for (let i = 0; i < 9; i++) {
    const cx = S * (0.5 + rng.signed() * 0.3), cy = S * (0.25 + rng.next() * 0.55);
    const r = S * (0.06 + rng.next() * 0.035);
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2 + rng.next();
      ctx.fillStyle = shade(color, 0.92 + rng.next() * 0.12);
      ctx.beginPath();
      ctx.ellipse(cx + Math.cos(a) * r * 0.6, cy + Math.sin(a) * r * 0.6, r * 0.55, r * 0.42, a, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#e8c860';
    ctx.beginPath(); ctx.arc(cx, cy, r * 0.18, 0, Math.PI * 2); ctx.fill();
  }
}

// simple-leaf sprig configs: leaves per twig, size in the card, width ratio
const BROAD = {
  mango: { n: 6, big: 0.42, w: 0.24 },
  jamun: { n: 4, big: 0.34, w: 0.42 },
  arjuna: { n: 4, big: 0.34, w: 0.42 },
  sandal: { n: 5, big: 0.28, w: 0.38 },
  sal: { n: 3, big: 0.4, w: 0.55 },
  peepal: { n: 3, big: 0.42, w: 0.62 },
  teak: { n: 2, big: 0.5, w: 0.62 },
  kadam: { n: 3, big: 0.42, w: 0.58 },
  ashoka: { n: 5, big: 0.46, w: 0.15 },
  bamboo: { n: 6, big: 0.36, w: 0.16 },
  eucalyptus: { n: 5, big: 0.46, w: 0.15, o: 'mango' },
  guava: { n: 4, big: 0.36, w: 0.45, o: 'arjuna' },
  cashew: { n: 4, big: 0.4, w: 0.55, o: 'palash' },
  mahua: { n: 6, big: 0.38, w: 0.36, o: 'arjuna' },
  rhodo: { n: 6, big: 0.36, w: 0.32, o: 'jamun' },
  frangipani: { n: 6, big: 0.46, w: 0.3, o: 'mango' },
  tea: { n: 5, big: 0.3, w: 0.4, o: 'birch' },
  coffee: { n: 4, big: 0.38, w: 0.38, o: 'ashoka' },
  mangrove: { n: 4, big: 0.34, w: 0.48, o: 'jamun' },
  hoak: { n: 5, big: 0.34, w: 0.3, o: 'birch' },
  jackfruit: { n: 4, big: 0.36, w: 0.48, o: 'jamun' },
  banyan: { n: 4, big: 0.4, w: 0.6, o: 'jamun' },
  // Indian almond: big obovate leaves crowded at the twig tip
  badam: { n: 5, big: 0.46, w: 0.6 },
};
// compound (pinnate) leaves
const PINNATE = {
  neem: { pairs: 6, len: 0.15, w: 0.035, serr: true, terminal: true, rach: 0.85, ang: 0.95 },
  tamarind: { pairs: 13, len: 0.075, w: 0.026, rach: 0.85, ang: 1.35 },
  amla: { pairs: 20, len: 0.05, w: 0.019, rach: 0.9, ang: 1.45, twig: true },
  curry: { pairs: 9, len: 0.1, w: 0.045, terminal: true, rach: 0.85, ang: 1.15, alternate: true },
  moringa: { pairs: 7, len: 0.22, w: 0.0, sub: 6, rach: 0.9, ang: 1.0 },
  litchi: { pairs: 3, len: 0.22, w: 0.065, rach: 0.8, ang: 0.9 },
  shisham: { pairs: 3, len: 0.12, w: 0.1, terminal: true, rach: 0.8, ang: 1.1, alternate: true },
  saraca: { pairs: 5, len: 0.22, w: 0.055, rach: 0.88, ang: 0.7 },
  amaltas: { pairs: 5, len: 0.18, w: 0.075, rach: 0.86, ang: 1.0 },
  // pungam: 2–3 pairs of broad glossy leaflets and a terminal one
  pungam: { pairs: 3, len: 0.2, w: 0.1, terminal: true, rach: 0.8, ang: 0.85 },
};
function drawPalmate(ctx, S, color, rng, variant, shape) {
  const count = shape === 'kapok' ? [7,5,7,7][variant] : [5,7,5,5][variant];
  const petiole = S * rng.range(.31, .39);
  const lean = rng.signed() * .14;
  const spread = rng.range(2.35, 2.76);
  ctx.save();
  ctx.translate(S * .5, S);
  ctx.rotate(lean);
  ctx.strokeStyle = '#635235'; ctx.lineWidth = S * .012;
  ctx.beginPath(); ctx.moveTo(0,0); ctx.lineTo(0,-petiole); ctx.stroke();
  for (let i = 0; i < count; i++) {
    const offset = i / (count - 1) - .5;
    const angle = Math.PI + offset * spread + rng.signed() * .033;
    const len = S * rng.range(.49, .555) * (1 - Math.abs(offset) * .72);
    const width = len * (shape === 'kapok' ? .099 : .135);
    const tone = rng.range(.89, 1.13);
    drawBlade(ctx, 0, -petiole, angle, len, width, 'leaflet',
      [shade(color, tone * 1.16), shade(color, tone * .78)], shade(color, tone * 1.4), rng);
  }
  ctx.restore();
}
function drawBanana(ctx, S, color, rng, variant) {
  // one huge paddle blade along the card: midrib, parallel veins, wind tears
  const prof = (t) => (t < 0.12 ? 0.015 : Math.pow(Math.sin(Math.PI * Math.min(1, (t - 0.12) / 0.88)), 0.35) * 0.49);
  const g = ctx.createLinearGradient(0, 0, S, 0);
  g.addColorStop(0, shade(color, 0.85)); g.addColorStop(0.5, shade(color, 1.12)); g.addColorStop(1, shade(color, 0.85));
  ctx.fillStyle = g;
  ctx.beginPath();
  for (let i = 0; i <= 60; i++) { const t = i / 60; ctx.lineTo(S * (0.5 + prof(t)), S * (1 - t)); }
  for (let i = 60; i >= 0; i--) { const t = i / 60; ctx.lineTo(S * (0.5 - prof(t)), S * (1 - t)); }
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = shade(color, 0.7);
  ctx.lineWidth = 1;
  for (let i = 0; i < 70; i++) {
    const t = 0.13 + (i / 70) * 0.85;
    for (const sg of [-1, 1]) {
      ctx.beginPath(); ctx.moveTo(S * 0.5, S * (1 - t));
      ctx.quadraticCurveTo(S*(.5+sg*prof(t)*.45), S*(1-t-.033), S*(.5+sg*prof(t+.04)), S*(1-t-.045)); ctx.stroke();
    }
  }
  ctx.strokeStyle = '#c8d28a'; ctx.lineWidth = S * 0.018;
  ctx.beginPath(); ctx.moveTo(S * 0.5, S); ctx.lineTo(S * 0.5, S * 0.03); ctx.stroke();
  // tears from the edge toward the midrib
  ctx.globalCompositeOperation = 'destination-out';
  ctx.lineWidth = S * 0.006;
  const tears = 4 + variant * 5;
  for (let i = 0; i < tears; i++) {
    const t = 0.2 + rng.next() * 0.75, sg = rng.chance(0.5) ? 1 : -1;
    const depth = 0.3 + rng.next() * 0.65;
    ctx.beginPath(); ctx.moveTo(S * (0.5 + sg * 0.5), S * (1 - t - 0.04));
    ctx.lineTo(S * (0.5 + sg * prof(t) * (1 - depth)), S * (1 - t)); ctx.stroke();
  }
  ctx.globalCompositeOperation = 'source-over';
}
function drawPapaya(ctx, S, color, rng) {
  // deeply lobed palmate leaf, laid out in the same polar frame as fan leaves
  const cx = S * 0.5, cy = S * 0.5, R = S * 0.48;
  const lobes = 7;
  for (let k = 0; k < lobes; k++) {
    const a = -Math.PI * 0.8 + (k / (lobes - 1)) * Math.PI * 1.6;
    const len = R * (0.75 + 0.25 * Math.cos((k / (lobes - 1) - 0.5) * 2.2));
    ctx.fillStyle = shade(color, 0.9 + rng.next() * 0.2);
    ctx.beginPath(); ctx.moveTo(cx, cy);
    const steps = 14;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const w = 0.2 * Math.sin(Math.PI * t) * (1 + 0.5 * Math.abs(Math.sin(t * 18)));
      ctx.lineTo(cx + Math.sin(a + w) * len * t, cy - Math.cos(a + w) * len * t);
    }
    for (let i = steps; i >= 0; i--) {
      const t = i / steps;
      const w = 0.2 * Math.sin(Math.PI * t) * (1 + 0.5 * Math.abs(Math.sin(t * 18 + 1)));
      ctx.lineTo(cx + Math.sin(a - w) * len * t, cy - Math.cos(a - w) * len * t);
    }
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = shade(color, 1.32); ctx.lineWidth = S * 0.004;
    ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.sin(a) * len * 0.95, cy - Math.cos(a) * len * 0.95); ctx.stroke();
  }
}
function drawPinnate(ctx, S, c, color, rng, variant) {
  const count = variant === 3 ? 1 : 2;
  for (let leafN = 0; leafN < count; leafN++) {
    const bx = S * 0.5, by = S;
    const ang = count === 1 ? 0 : (leafN ? 0.28 : -0.28) + rng.signed() * 0.1;
    const L = S * c.rach * (count === 1 ? 1 : 0.92);
    ctx.save();
    ctx.translate(bx, by); ctx.rotate(ang);
    ctx.strokeStyle = shade(color, 0.6); ctx.lineWidth = S * 0.008;
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -L); ctx.stroke();
    for (let i = 0; i < c.pairs; i++) {
      const t = 0.12 + (i / c.pairs) * 0.85;
      for (const sg of [-1, 1]) {
        const y = -L * (t + (c.alternate && sg > 0 ? 0.4 / c.pairs : 0));
        const a = sg * c.ang + rng.signed() * 0.08;
        const len = S * c.len * (0.85 + 0.3 * rng.next()) * (1 - Math.abs(t - 0.55) * 0.35);
        if (c.sub) {
          // moringa: pinnae carrying small round leaflets
          ctx.strokeStyle = shade(color, 0.65); ctx.lineWidth = S * 0.004;
          const ex = Math.sin(a) * len, ey = y - Math.cos(a) * len * 0.5;
          ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(ex, ey); ctx.stroke();
          for (let k = 1; k <= c.sub; k++) {
            const q = k / (c.sub + 0.5);
            const lx = ex * q, ly = y + (ey - y) * q;
            for (const s2 of [-1, 1]) {
              ctx.fillStyle = shade(color, 0.85 + rng.next() * 0.3);
              ctx.beginPath();
              ctx.ellipse(lx + s2 * S * 0.018 * Math.cos(a), ly - s2 * S * 0.018 * Math.sin(a), S * 0.021, S * 0.014, a, 0, Math.PI * 2);
              ctx.fill();
            }
          }
          continue;
        }
        const tone = rng.range(.85, 1.15);
        drawBlade(ctx, 0, y, Math.PI - a, len, len * (c.w / c.len), c.serr ? 'birch' : 'leaflet',
          [shade(color, tone * 1.1), shade(color, tone * .83)], shade(color, tone * 1.23), rng);
      }
    }
    if (c.terminal) {
      drawBlade(ctx, 0, -L * .97, Math.PI, S * c.len, S * c.w, c.serr ? 'birch' : 'leaflet',
        [shade(color, 1.1), shade(color, .83)], shade(color, 1.23), rng);
    }
    ctx.restore();
  }
}
function drawTrifoliate(ctx, S, shape, color, rng, variant) {
  // A single junction for all three blades, with a longer central leaflet.
  const petiole = S * rng.range(.29, .38);
  const spread = [.98, 1.15, 1.04, 1.23][variant];
  ctx.save();
  ctx.translate(S * .5, S);
  ctx.rotate(rng.signed() * .11);
  ctx.strokeStyle = '#635235'; ctx.lineWidth = S * .013;
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -petiole); ctx.stroke();
  for (const side of [-1, 1, 0]) {
    const angle = Math.PI + side * spread + rng.signed() * .05;
    const len = S * (side ? rng.range(.32,.39) : rng.range(.46,.55));
    const wid = len * (shape === 'palash' ? .36 : shape === 'rubber' ? .18 : .24);
    const tone = rng.range(.88,1.12);
    drawBlade(ctx, 0, -petiole, angle, len, wid, shape === 'palash' ? 'palash' : 'leaflet',
      [shade(color, tone * 1.16), shade(color, tone * .78)], shade(color, tone * 1.38), rng);
  }
  ctx.restore();
}
function drawFan(ctx, S, color, rng) {
  // palmyra fan leaf seen face-on: pleated segments radiating from the centre
  const cx = S * 0.5, cy = S * 0.5, R = S * 0.48;
  const segs = 44;
  for (let i = 0; i < segs; i++) {
    const a0 = -Math.PI * 0.85 + (i / segs) * Math.PI * 1.7;
    const a1 = a0 + (Math.PI * 1.7) / segs * 0.92;
    const r = R * (0.88 + rng.next() * 0.12);
    const split = R * (0.62 + rng.next() * 0.2);
    ctx.fillStyle = shade(color, i % 2 ? 0.82 : 1.08);
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.sin(a0) * split, cy - Math.cos(a0) * split);
    ctx.lineTo(cx + Math.sin((a0 + a1) / 2) * r, cy - Math.cos((a0 + a1) / 2) * r);
    ctx.lineTo(cx + Math.sin(a1) * split, cy - Math.cos(a1) * split);
    ctx.closePath();
    ctx.fill();
  }
  ctx.fillStyle = shade(color, 0.7);
  ctx.beginPath(); ctx.arc(cx, cy, S * 0.03, 0, Math.PI * 2); ctx.fill();
}

const leafCache = new Map();
// 2×2 atlas: cells 0..2 sprigs, cell 3 a single big leaf (or blossom).
export function leafAtlas(leaf, color, blossom, size = 1024) {
  const key = `${leaf.shape}|${leaf.type}|${color}|${blossom || ''}|${size}`;
  if (leafCache.has(key)) return leafCache.get(key);
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const ctx = cv.getContext('2d');
  const S = size / 2;
  for (let c = 0; c < 4; c++) {
    const rng = makeRng(hashSeed('leaf', leaf.shape, c));
    ctx.save();
    ctx.translate((c % 2) * S, Math.floor(c / 2) * S);
    ctx.beginPath(); ctx.rect(0, 0, S, S); ctx.clip();
    if (c === 3 && blossom) drawBlossom(ctx, S, blossom, rng, leaf.shape);
    else drawSprig(ctx, S, leaf.shape, leaf.type, color, rng, c);
    ctx.restore();
  }
  // bleed colour into transparent texels so mipmaps don't fringe dark
  const img = ctx.getImageData(0, 0, size, size);
  bleed(img.data, size);
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  const out = { map: tex, canvas: cv };
  leafCache.set(key, out);
  return out;
}

function bleed(d, N) {
  // two dilation passes of RGB into alpha=0 texels (alpha kept)
  for (let pass = 0; pass < 3; pass++) {
    const src = new Uint8ClampedArray(d);
    for (let y = 1; y < N - 1; y++)
      for (let x = 1; x < N - 1; x++) {
        const i = (y * N + x) * 4;
        if (src[i + 3] > 8) continue;
        let r = 0, g = 0, b = 0, n = 0;
        for (const o of [-4, 4, -N * 4, N * 4]) {
          if (src[i + o + 3] > 8 || (pass && (src[i + o] | src[i + o + 1] | src[i + o + 2]))) {
            r += src[i + o]; g += src[i + o + 1]; b += src[i + o + 2]; n++;
          }
        }
        if (n) { d[i] = r / n; d[i + 1] = g / n; d[i + 2] = b / n; }
      }
  }
}

// Single-tree viewers can release older texture sets after replacing their
// scene. Multi-tree scenes retain ownership of all their shared textures.
export function trimPortraitTextures(bark, atlas) {
  for (const [cache,current] of [[barkCache,bark],[leafCache,atlas]]) {
    for (const [key,item] of cache) {
      if (cache.size <= 3) break;
      if (item === current) continue;
      item.map.dispose();
      item.normalMap?.dispose();
      cache.delete(key);
    }
  }
}
