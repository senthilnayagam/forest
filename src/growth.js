// Self-organising tree growth, after Palubicki et al. 2009
// ("Self-organizing tree models for image synthesis").
//
// Every season:
//   1. each live bud casts a pyramid of shadow down into a voxel grid;
//   2. each bud reads how much light reaches it;
//   3. light is summed down to the root (basipetal pass);
//   4. the root's vigor is shared back up (acropetal pass) with apical
//      dominance deciding how much the leader gets vs. the side shoots;
//   5. buds with enough vigor grow new shoots, bending toward light,
//      up (gravitropism) or down (droop) as the species dictates;
//   6. side branches whose buds sit in deep shade are shed.
// Branch radii come from the pipe model at the end.
//
// Pure JS with no three.js dependency so it can run in a worker.

import { makeRng } from './rng.js';

const MAX_NODES = 36000;

export function seasonsForAge(p, age) {
  // Managed shrubs reach their clipped size much earlier than forest trees.
  const maturity = p.matureAge ?? 100;
  const fraction = Math.max(age, 1) / maturity;
  return Math.max(2, Math.round(p.stepsAt100 * Math.pow(p.matureAge ? Math.min(1, fraction) : fraction, 0.62)));
}

function norm(v) {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  v[0] /= l; v[1] /= l; v[2] /= l;
  return v;
}
function cross(a, b) {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
// rotate v about unit axis k by angle t (Rodrigues)
function rotate(v, k, t) {
  const c = Math.cos(t), s = Math.sin(t);
  const kv = cross(k, v);
  const d = k[0] * v[0] + k[1] * v[1] + k[2] * v[2];
  return [
    v[0] * c + kv[0] * s + k[0] * d * (1 - c),
    v[1] * c + kv[1] * s + k[1] * d * (1 - c),
    v[2] * c + kv[2] * s + k[2] * d * (1 - c),
  ];
}
function perpendicular(d) {
  const ref = Math.abs(d[1]) < 0.95 ? [0, 1, 0] : [1, 0, 0];
  return norm(cross(d, ref));
}

// ── shadow grid ───────────────────────────────────────────────
class ShadowGrid {
  constructor(cs, depth, falloff) {
    this.cs = cs;
    this.Q = depth;
    this.fall = [];
    for (let q = 0; q <= depth; q++) this.fall.push(Math.pow(falloff, -(q - 1)));
  }
  build(points) {
    const cs = this.cs, Q = this.Q;
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
    for (const p of points) {
      if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0];
      if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1];
      if (p[2] < z0) z0 = p[2]; if (p[2] > z1) z1 = p[2];
    }
    const pad = (Q + 2) * cs;
    this.ox = x0 - pad; this.oy = y0 - pad; this.oz = z0 - pad;
    this.nx = Math.ceil((x1 - x0 + 2 * pad) / cs) + 1;
    this.ny = Math.ceil((y1 - y0 + 2 * pad) / cs) + 1;
    this.nz = Math.ceil((z1 - z0 + 2 * pad) / cs) + 1;
    const n = this.nx * this.ny * this.nz;
    if (!this.g || this.g.length < n) this.g = new Float32Array(Math.ceil(n * 1.3));
    else this.g.fill(0, 0, n);
    const g = this.g, nx = this.nx, nz = this.nz, ny = this.ny;
    for (const p of points) {
      const i = Math.floor((p[0] - this.ox) / cs);
      const j = Math.floor((p[1] - this.oy) / cs);
      const k = Math.floor((p[2] - this.oz) / cs);
      for (let q = 1; q <= Q; q++) {
        const jj = j - q;
        if (jj < 0) break;
        const f = this.fall[q] * (p[3] ?? 1);
        for (let di = -q; di <= q; di++) {
          const ii = i + di;
          if (ii < 0 || ii >= nx) continue;
          const row = (jj * nz) * nx;
          for (let dk = -q; dk <= q; dk++) {
            const kk = k + dk;
            if (kk < 0 || kk >= nz) continue;
            g[row + kk * nx + ii] += f;
          }
        }
      }
    }
    this.ny = ny;
  }
  at(x, y, z) {
    const i = Math.floor((x - this.ox) / this.cs);
    const j = Math.floor((y - this.oy) / this.cs);
    const k = Math.floor((z - this.oz) / this.cs);
    if (i < 0 || j < 0 || k < 0 || i >= this.nx || j >= this.ny || k >= this.nz) return 0;
    return this.g[(j * this.nz + k) * this.nx + i];
  }
  // direction of least shadow around a point (biased upward a little)
  lightDir(x, y, z) {
    const c = this.cs;
    const gx = this.at(x - c, y, z) - this.at(x + c, y, z);
    const gy = this.at(x, y - c, z) - this.at(x, y + c, z);
    const gz = this.at(x, y, z - c) - this.at(x, y, z + c);
    const v = [gx, gy + 0.15, gz];
    const l = Math.hypot(v[0], v[1], v[2]);
    if (l < 1e-5) return [0, 1, 0];
    return [v[0] / l, v[1] / l, v[2] / l];
  }
}

// Coarse "sky occlusion": how much foliage sits above a point, per m².
// Lower, inner branches end up dark and get shed → a clear trunk forms.
class CanopyGrid {
  constructor(cs) { this.cs = cs; }
  build(points) {
    const cs = this.cs;
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity, y1 = 0;
    for (const p of points) {
      x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]);
      z0 = Math.min(z0, p[2]); z1 = Math.max(z1, p[2]);
      y1 = Math.max(y1, p[1]);
    }
    this.ox = x0 - cs * 2; this.oz = z0 - cs * 2;
    this.nx = Math.ceil((x1 - x0) / cs) + 5; this.nz = Math.ceil((z1 - z0) / cs) + 5;
    this.ny = Math.ceil(y1 / cs) + 2;
    const n = this.nx * this.ny * this.nz;
    const c = new Float32Array(n);
    const nx = this.nx, nz = this.nz, ny = this.ny;
    for (const p of points) {
      const i = Math.floor((p[0] - this.ox) / cs), k = Math.floor((p[2] - this.oz) / cs);
      const j = Math.max(0, Math.min(ny - 1, Math.floor(p[1] / cs)));
      c[(j * nz + k) * nx + i] += 1;
    }
    // suffix sum from the top: count strictly above
    const a = new Float32Array(n);
    for (let k = 0; k < nz; k++)
      for (let i = 0; i < nx; i++) {
        let acc = 0;
        for (let j = ny - 1; j >= 0; j--) {
          const id = (j * nz + k) * nx + i;
          a[id] = acc;
          acc += c[id];
        }
      }
    // 3×3 horizontal blur → buds above per m²
    const b = new Float32Array(n);
    const area = cs * cs * 9;
    for (let j = 0; j < ny; j++)
      for (let k = 1; k < nz - 1; k++)
        for (let i = 1; i < nx - 1; i++) {
          let sum = 0;
          for (let dk = -1; dk <= 1; dk++) for (let di = -1; di <= 1; di++) sum += a[(j * nz + k + dk) * nx + i + di];
          b[(j * nz + k) * nx + i] = sum / area;
        }
    this.g = b;
  }
  at(x, y, z) {
    const cs = this.cs;
    const i = Math.floor((x - this.ox) / cs), k = Math.floor((z - this.oz) / cs), j = Math.floor(y / cs);
    if (i < 0 || k < 0 || i >= this.nx || k >= this.nz) return 0;
    const jj = Math.max(0, Math.min(this.ny - 1, j));
    return this.g[(jj * this.nz + k) * this.nx + i];
  }
}

// ── the simulation ────────────────────────────────────────────
export function growTree(p, age, seed) {
  if (p.form === 'palm') return growPalm(p, age, seed);
  if (p.form === 'bamboo') return growBamboo(p, age, seed);
  const rng = makeRng(seed);
  killSubtree.dead = 0;
  const seasons = seasonsForAge(p, age);
  const L = p.internode;
  const lambda = p.apical;
  const deg = Math.PI / 180;
  const grid = new ShadowGrid(L * (p.shadowCell ?? 1.05), p.shadowDepth ?? 5, p.shadowFall ?? 2.0);
  const C = p.shadeDensity ?? 0.12; // light = exp(-C * shadow)
  const canopy = new CanopyGrid(L * 4);
  const K2 = p.crownShade ?? 0.08;

  // node: internode ending at (x,y,z); start is the parent's end.
  const nodes = [];
  const buds = [];
  const lean = p.lean * deg;
  const leanAz = rng.next() * Math.PI * 2;
  const d0 = norm([Math.sin(lean) * Math.cos(leanAz), Math.cos(lean), Math.sin(lean) * Math.sin(leanAz)]);
  nodes.push({
    x: d0[0] * L, y: d0[1] * L, z: d0[2] * L, d: d0, parent: -1, children: [], apical: true,
    order: 0, birth: 0, axisIndex: 0, phase: rng.next() * 360, dead: false, Q: 0, v: 0, nb: 0,
  });
  buds.push({ node: 0, d: d0.slice(), apical: true, order: 0, age: 0, alive: true, light: 1 });
  nodes[0].budIdx = [0];

  const addLaterals = (ni, d) => {
    const n = nodes[ni];
    const order = n.order;
    let mode = p.phyllotaxis;
    if (mode === 'whorl' && order > 0) mode = 'planar';
    const angles = [];
    if (mode === 'whorl') {
      if (n.axisIndex % p.whorlEvery === 0) {
        const off = rng.next() * 360;
        for (let k = 0; k < p.whorlCount; k++) angles.push(off + (k * 360) / p.whorlCount + rng.signed() * 10);
      }
    } else if (mode === 'opposite') {
      angles.push(n.phase, n.phase + 180);
    } else if (mode === 'planar') {
      angles.push(n.phase + (n.axisIndex % 2 ? 0 : 180));
    } else {
      angles.push(n.phase);
    }
    if (!angles.length) return;
    const side0 = perpendicular(d);
    for (const a of angles) {
      // conifers: side buds get fewer chances the deeper the order
      const chance = p.lateralChance * (order >= 2 ? 0.8 : 1);
      if (!rng.chance(chance)) continue;
      const side = rotate(side0, d, a * deg);
      const ang = (p.branchAngle + rng.signed() * 8) * deg;
      const bd = norm([
        d[0] * Math.cos(ang) + side[0] * Math.sin(ang),
        d[1] * Math.cos(ang) + side[1] * Math.sin(ang),
        d[2] * Math.cos(ang) + side[2] * Math.sin(ang),
      ]);
      buds.push({ node: ni, d: bd, apical: false, order: order + 1, age: 0, alive: true, light: 0 });
    }
  };

  const tropism = (d, order, along, pos) => {
    const v = d.slice();
    // gravitropism: the leader pulls up hard, side shoots less so
    const g = 0.5 * p.gravitropism * (order === 0 ? 2.0 : 1 / (1 + 0.6 * order));
    v[1] += g;
    // droop: grows with order and with length along the shoot (weeping)
    if (p.droop > 0 && order > 0) {
      const w = p.droop * Math.min(1, order / 2) * (0.35 + Math.min(1, along / 6));
      // In weeping crowns the scaffold limbs remain upright while the
      // higher-order shoots turn down into hanging curtains.
      v[1] -= p.weeping && order < 3 ? w * (order === 1 ? 0.08 : 0.35) : w;
    }
    // plagiotropism: side branches flatten out (umbrella / layered crowns)
    if (p.plagio > 0 && order > 0) v[1] -= d[1] * p.plagio * 1.5;
    // twist: spiral around the vertical
    if (p.twist) {
      v[0] += -pos[2] * 0.08 * p.twist;
      v[2] += pos[0] * 0.08 * p.twist;
    }
    return v;
  };

  for (let s = 1; s <= seasons; s++) {
    // 1. shadow from live buds (and recent twigs, which hold the foliage)
    const pts = [];
    for (const b of buds) {
      if (!b.alive) continue;
      const n = nodes[b.node];
      pts.push([n.x, n.y, n.z, 1]);
    }
    if (!pts.length) break;
    grid.build(pts);
    canopy.build(pts);

    // 2. light at each bud
    const irr = p.irregularity;
    for (const b of buds) {
      if (!b.alive) continue;
      const n = nodes[b.node];
      const sh = grid.at(n.x, n.y, n.z);
      let q = Math.exp(-C * sh - K2 * canopy.at(n.x, n.y, n.z));
      q *= 1 + irr * rng.signed() * 0.6;
      b.light = Math.max(0, q);
    }

    // 3. basipetal: light gathered by each internode & its subtree
    for (const n of nodes) { n.Q = 0; n.nb = 0; n.lit = 0; }
    for (const b of buds) {
      if (!b.alive) continue;
      const n = nodes[b.node];
      n.Q += b.light; n.nb++;
    }
    for (let i = nodes.length - 1; i > 0; i--) {
      const n = nodes[i];
      if (n.dead) continue;
      const par = nodes[n.parent];
      par.Q += n.Q;
      par.nb += n.nb;
    }

    // 6a. clear bole: forest-grown trees lose their lowest limbs as the crown
    // rises, so the stem below a fraction of the height carries no branches
    if (p.clearBole > 0) {
      let hmax = 0;
      for (const n of nodes) if (!n.dead && n.y > hmax) hmax = n.y;
      const cut = p.clearBole * hmax;
      if (hmax > 3) for (let i = 1; i < nodes.length; i++) {
        const n = nodes[i];
        if (n.dead || n.apical || n.y > cut || s - n.birth < 2) continue;
        if (n.order === 1 && nodes[n.parent].order === 0) killSubtree(nodes, buds, i);
      }
    }
    // 6 (before growth). shed shaded side branches
    for (let i = 1; i < nodes.length; i++) {
      const n = nodes[i];
      if (n.dead || n.apical) continue;
      if (s - n.birth < 2) continue;
      const avg = n.nb ? n.Q / n.nb : 0;
      if (n.nb === 0 || avg < p.shed) killSubtree(nodes, buds, i);
    }

    // 4. acropetal: distribute vigor
    const root = nodes[0];
    root.v = p.vigor * root.Q;
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      if (n.dead) continue;
      // items at this node's end: child internodes + buds sitting here
      let sum = 0;
      const items = n._items || (n._items = []);
      items.length = 0;
      for (const ci of n.children) {
        const c = nodes[ci];
        if (c.dead) continue;
        const w = (c.apical ? lambda : 1 - lambda) * c.Q;
        items.push([c, w]); sum += w;
      }
      for (const bi of n.budIdx || []) {
        const b = buds[bi];
        if (!b.alive) continue;
        const w = (b.apical ? lambda : 1 - lambda) * b.light;
        items.push([b, w]); sum += w;
      }
      if (sum <= 0) continue;
      for (const [it, w] of items) it.v = (n.v * w) / sum;
    }

    // 5. grow
    if (nodes.length - killSubtree.dead < MAX_NODES) {
      const live = buds.filter((b) => b.alive);
      for (const b of live) {
        const v = (b.v || 0) * (1 + irr * rng.signed() * 0.5);
        if (v < 1) {
          b.age++;
          // the leader's bud never gives up
          if (b.age > p.budLife && !(b.order === 0 && b.apical)) b.alive = false;
          continue;
        }
        b.alive = false;
        const count = Math.min(p.maxShoot, Math.floor(v));
        const segLen = L * (0.75 + 0.25 * Math.min(1, v / count / 2)) * (b.order > 0 ? p.branchLength ?? 1 : 1);
        let parent = b.node;
        let d = b.d.slice();
        let apical = b.apical;
        const pn = nodes[parent];
        let axisIndex = apical ? pn.axisIndex + 1 : 0;
        let along = apical ? (pn.along || 0) : 0;
        let phase = apical ? pn.phase : rng.next() * 360;
        const seek = p.lightSeek * 0.45;
        for (let m = 0; m < count; m++) {
          const par = nodes[parent];
          const ld = grid.lightDir(par.x, par.y, par.z);
          const t = tropism(d, b.order, along, [par.x, par.y, par.z]);
          const nz = p.noise;
          d = norm([
            t[0] + ld[0] * seek + rng.signed() * nz,
            t[1] + ld[1] * seek + rng.signed() * nz,
            t[2] + ld[2] * seek + rng.signed() * nz,
          ]);
          let nx = par.x + d[0] * segLen, ny = par.y + d[1] * segLen, nzz = par.z + d[2] * segLen;
          if (ny < 0.15) { ny = Math.max(ny, 0.15); d[1] = Math.abs(d[1]) * 0.3; norm(d); }
          if (p.pruneHeight && ny > p.pruneHeight * (0.95 + 0.1 * rng.next())) break; // clipped (tea table)
          phase += p.phyllotaxis === 'opposite' ? 90 : p.divergence;
          along += segLen;
          const ni = nodes.length;
          nodes.push({
            x: nx, y: ny, z: nzz, d: d.slice(), parent, children: [], apical,
            order: b.order, birth: s, axisIndex, phase, dead: false, Q: 0, v: 0, nb: 0, along,
          });
          nodes[parent].children.push(ni);
          addLaterals(ni, d);
          parent = ni;
          apical = true;
          axisIndex++;
        }
        // (if pruning stopped the shoot before it grew, the bud keeps its own role)
        buds.push({ node: parent, d: d.slice(), apical: parent === b.node ? b.apical : true, order: b.order, age: 0, alive: true, light: 0 });
      }
      // index buds per node for the next season
      for (const n of nodes) if (n.budIdx) n.budIdx.length = 0;
      let w = 0;
      for (let i = 0; i < buds.length; i++) {
        const b = buds[i];
        if (!b.alive) continue;
        buds[w++] = b;
      }
      buds.length = w;
      for (let i = 0; i < buds.length; i++) {
        const n = nodes[buds[i].node];
        (n.budIdx || (n.budIdx = [])).push(i);
      }
    }
  }

  // final light field: from the live buds plus the leafy young twigs
  const pts = [];
  for (const n of nodes) {
    if (n.dead) continue;
    if (seasons - n.birth < (p.leaf?.leafAge ?? 2)) pts.push([n.x, n.y, n.z, 0.7]);
  }
  if (pts.length) { grid.build(pts); canopy.build(pts); }

  const out = compact(nodes, buds, p, seasons, grid, C, (x, y, z) => K2 * canopy.at(x, y, z));
  if (p.aerialRoots || p.stiltRoots) addRoots(out, p, rng);
  return out;
}

function killSubtree(nodes, buds, i) {
  // Shed wood is gone from the crown but its growth rings stay in the stem
  // below (pipe model with dead-wood memory). Count the lost tips (and any
  // dead wood they had already inherited) and hand them to the parent.
  const stack = [i];
  let lost = 0;
  while (stack.length) {
    const k = stack.pop();
    const n = nodes[k];
    if (n.dead) continue;
    n.dead = true;
    killSubtree.dead = (killSubtree.dead || 0) + 1;
    if (n.budIdx) for (const bi of n.budIdx) if (buds[bi]) buds[bi].alive = false;
    if (n.children.length === 0) lost += 1;
    lost += n.dw || 0;
    for (const c of n.children) stack.push(c);
  }
  const n = nodes[i];
  const par = nodes[n.parent];
  par.dw = (par.dw || 0) + lost;
  par.children = par.children.filter((c) => c !== i);
}

function compact(nodes, buds, p, seasons, grid, C, occ) {
  // drop dead nodes, re-index, compute pipe-model radii and light
  const map = new Int32Array(nodes.length).fill(-1);
  const live = [];
  for (let i = 0; i < nodes.length; i++) {
    if (nodes[i].dead) continue;
    map[i] = live.length;
    live.push(nodes[i]);
  }
  const N = live.length;
  const pos = new Float32Array(N * 3);
  const dir = new Float32Array(N * 3);
  const parent = new Int32Array(N);
  const order = new Uint8Array(N);
  const birth = new Uint16Array(N);
  const apical = new Uint8Array(N);
  const radius = new Float32Array(N);
  const light = new Float32Array(N);
  const hasBud = new Uint8Array(N);
  const childCount = new Uint16Array(N);
  for (let i = 0; i < N; i++) {
    const n = live[i];
    pos[i * 3] = n.x; pos[i * 3 + 1] = n.y; pos[i * 3 + 2] = n.z;
    dir[i * 3] = n.d[0]; dir[i * 3 + 1] = n.d[1]; dir[i * 3 + 2] = n.d[2];
    parent[i] = n.parent < 0 ? -1 : map[n.parent];
    order[i] = Math.min(255, n.order);
    birth[i] = n.birth;
    apical[i] = n.apical ? 1 : 0;
    const sh = grid.at(n.x, n.y, n.z);
    light[i] = Math.exp(-C * sh * 1.2 - occ(n.x, n.y, n.z) * 0.8);
  }
  for (const b of buds) if (b.alive && map[b.node] >= 0) hasBud[map[b.node]] = 1;
  for (let i = 1; i < N; i++) if (parent[i] >= 0) childCount[parent[i]]++;
  // pipe model, tips up to root
  const e = p.pipeExp;
  const acc = new Float32Array(N);
  const tipE = Math.pow(p.tipRadius, e);
  const dwK = p.deadWood ?? 0.85;
  for (let i = 0; i < N; i++) if (live[i].dw) acc[i] += live[i].dw * tipE * dwK;
  for (let i = N - 1; i >= 0; i--) {
    let r;
    if (childCount[i] === 0) r = Math.pow(tipE + acc[i], 1 / e);
    else r = Math.pow(acc[i], 1 / e);
    radius[i] = r;
    if (parent[i] >= 0) acc[parent[i]] += Math.pow(r, e);
  }
  // stem: extra secondary thickening that scales with wood size, so a
  // slender species can get a sturdier bole without fattening its twigs
  const stem = p.stem ?? 1, r0 = radius[0] || 1;
  for (let i = 0; i < N; i++) {
    const k = stem === 1 ? 1 : 1 + (stem - 1) * Math.sqrt(radius[i] / r0);
    radius[i] *= p.thickness * k;
  }
  let height = 0, ext = 0;
  for (let i = 0; i < N; i++) {
    height = Math.max(height, pos[i * 3 + 1]);
    ext = Math.max(ext, Math.hypot(pos[i * 3], pos[i * 3 + 2]));
  }
  return { count: N, pos, dir, parent, order, birth, apical, radius, light, hasBud, childCount, seasons, height, extent: ext };
}

// Palms (and ground ferns): a single unbranched, gently curving stem.
// The crown of fronds is built by the mesher.
export function growPalm(p, age, seed) {
  const rng = makeRng(seed);
  const H = Math.max(0.05, Math.min(p.palmHeight, age * p.palmGrowth * (0.85 + 0.3 * rng.next())));
  const segs = Math.max(2, Math.round(H / 0.5) + 1);
  const N = segs;
  const pos = new Float32Array(N * 3), dir = new Float32Array(N * 3);
  const parent = new Int32Array(N), order = new Uint8Array(N), birth = new Uint16Array(N);
  const apical = new Uint8Array(N).fill(1), radius = new Float32Array(N), light = new Float32Array(N).fill(1);
  const hasBud = new Uint8Array(N), childCount = new Uint16Array(N);
  const lean = (p.lean * Math.PI) / 180 * (0.5 + rng.next());
  const az = rng.next() * Math.PI * 2;
  let x = 0, y = 0, z = 0;
  const seasons = seasonsForAge(p, age);
  for (let i = 0; i < N; i++) {
    const t = (i + 1) / N;
    // lean at the base that curves back toward vertical (classic palm "S")
    const a = lean * (1 - t * p.palmCurve * 1.6);
    const dx = Math.sin(a) * Math.cos(az), dz = Math.sin(a) * Math.sin(az), dy = Math.cos(a);
    const l = H / N;
    x += dx * l; y += dy * l; z += dz * l;
    pos.set([x, y, z], i * 3);
    dir.set([dx, dy, dz], i * 3);
    parent[i] = i - 1;
    birth[i] = Math.floor(t * seasons);
    radius[i] = p.palmRadius * (1.25 - 0.3 * t) * (0.9 + 0.2 * rng.next());
    if (i < N - 1) childCount[i] = 1;
  }
  hasBud[N - 1] = 1;
  return { count: N, pos, dir, parent, order, birth, apical, radius, light, hasBud, childCount, seasons, height: y, extent: Math.hypot(x, z) + p.leaf.size * 0.8, palm: true };
}

// Bamboo: a clump of arching, segmented culms with leafy side twigs.
export function growBamboo(p, age, seed) {
  const rng = makeRng(seed);
  const seasons = seasonsForAge(p, age);
  const N = [];
  const add = (x, y, z, d, parent, order, birth, apical, r, bud = 0) => {
    N.push({ x, y, z, d, parent, order, birth, apical, r, bud });
    return N.length - 1;
  };
  add(0, -0.12, 0, [0, 1, 0], -1, 0, 0, 1, p.culmRadius * 4);
  const nC = Math.max(1, Math.round(p.culms * Math.min(1, 0.15 + age / 15)));
  const ageF = Math.min(1, 0.25 + age / 10);
  const twigs = [];
  for (let c = 0; c < nC; c++) {
    const az = rng.next() * Math.PI * 2;
    const rr = Math.sqrt(rng.next()) * p.clumpRadius;
    const ox = Math.cos(az) * rr, oz = Math.sin(az) * rr;
    const H = p.culmHeight * (0.55 + 0.45 * rng.next()) * ageF;
    const lean = (0.5 + 6 * (rr / p.clumpRadius) + rng.next() * 2) * Math.PI / 180;
    const R = p.culmRadius * (0.6 + 0.4 * (H / p.culmHeight));
    const seg = 0.45;
    const n = Math.max(3, Math.round(H / seg));
    let x = ox, y = -0.08, z = oz;
    // Join the shared rhizome underground. Each cane emerges vertically
    // from its own base rather than fanning out from a single visible knot.
    let parent = add(x, y, z, [0, 1, 0], 0, 1, 0, 0, R);
    for (let i = 0; i < n; i++) {
      const t = i / n;
      const a = lean + p.culmArch * t * t * t * 1.3;
      const d = [Math.sin(a) * Math.cos(az), Math.cos(a), Math.sin(a) * Math.sin(az)];
      x += d[0] * seg; y += d[1] * seg; z += d[2] * seg;
      parent = add(x, y, z, d, parent, 1, 0, 1, R * (1 - 0.6 * t));
      if (t > 0.44 && rng.next() < 0.83) twigs.push([parent, az + rng.signed() * 1.6, t]);
    }
    N[parent].bud = 1;
  }
  for (const [id, az, t] of twigs) {
    const b = N[id];
    let { x, y, z } = b;
    let parent = id, apical = 0;
    const L = 0.28 + 0.2 * (1 - t);
    for (let k = 0; k < 3; k++) {
      const down = 0.2 + k * 0.25;
      const d = [Math.cos(az), -down + 0.25, Math.sin(az)];
      const l = Math.hypot(...d); d[0] /= l; d[1] /= l; d[2] /= l;
      x += d[0] * L; y += d[1] * L; z += d[2] * L;
      parent = add(x, y, z, d, parent, 2, seasons, apical, 0.006 * (1 - k * 0.2));
      apical = 1;
    }
    N[parent].bud = 1;
  }
  const M = N.length;
  const out = {
    count: M, pos: new Float32Array(M * 3), dir: new Float32Array(M * 3), parent: new Int32Array(M), order: new Uint8Array(M),
    birth: new Uint16Array(M), apical: new Uint8Array(M), radius: new Float32Array(M), light: new Float32Array(M).fill(1),
    hasBud: new Uint8Array(M), childCount: new Uint16Array(M), seasons, height: 0, extent: 0,
  };
  N.forEach((n, i) => {
    out.pos.set([n.x, n.y, n.z], i * 3); out.dir.set(n.d, i * 3);
    out.parent[i] = n.parent; out.order[i] = n.order; out.birth[i] = n.birth; out.apical[i] = n.apical;
    out.radius[i] = n.r; out.hasBud[i] = n.bud;
    if (n.parent >= 0) out.childCount[n.parent]++;
    out.height = Math.max(out.height, n.y);
    out.extent = Math.max(out.extent, Math.hypot(n.x, n.z));
  });
  return out;
}

// Extra root systems appended after growth (they don't feed the pipe model):
//  • aerial roots (banyan): drop from horizontal limbs; some reach the ground
//    and thicken into pillar trunks, the rest hang as thin strands;
//  • stilt roots (mangrove): arch out from the lower trunk into the ground.
export function addRoots(out, p, rng) {
  const N0 = out.count;
  const add = [];
  const push = (x, y, z, parent, r, apical) => { add.push({ x, y, z, parent, r, apical }); return N0 + add.length - 1; };
  const P = (i) => [out.pos[i * 3], out.pos[i * 3 + 1], out.pos[i * 3 + 2]];
  if (p.aerialRoots) {
    const cand = [];
    for (let i = 1; i < N0; i++) {
      const y = out.pos[i * 3 + 1], r = out.radius[i], dy = out.dir[i * 3 + 1];
      if (out.order[i] >= 1 && y > 2.5 && r > 0.025 && Math.abs(dy) < 0.6) cand.push(i);
    }
    const n = Math.min(cand.length, Math.round(p.aerialRoots));
    for (let k = 0; k < n; k++) {
      // Give each aerial root its own attachment site.
      const pick = Math.floor(rng.next() * cand.length);
      const i = cand[pick];
      cand[pick] = cand[cand.length - 1];
      cand.pop();
      const [x, y, z] = P(i);
      const pillar = rng.next() < (p.pillarFrac ?? 0.35);
      const len = pillar ? y + 0.3 : y * (0.2 + rng.next() * 0.55);
      const r = pillar ? Math.min(out.radius[i] * 0.95, 0.06 + rng.next() * 0.15) : 0.006 + rng.next() * 0.012;
      const segs = Math.max(2, Math.round(len / 0.6));
      let parent = i, cx = x, cz = z;
      const wob = rng.next() * 6.28;
      for (let s = 1; s <= segs; s++) {
        const t = s / segs;
        cx += Math.sin(wob + t * 4) * 0.03; cz += Math.cos(wob + t * 3) * 0.03;
        parent = push(cx, y - len * t, cz, parent, r * (pillar ? 1 + 0.45 * t + 0.65 * t ** 6 : 1 - 0.4 * t), s > 1 ? 1 : 0);
      }
    }
  }
  // Mature banyans develop clusters of descending roots that thicken
  // against the bole. Anchor each cluster inside a real load-bearing limb.
  if (p.banyanColumns && out.radius[0] > .1) {
    const R = out.radius[0];
    const sites = [];
    for (let i = 1; i < N0; i++) {
      const [x,y,z] = P(i);
      if (y > 1.1 && y < 5 && Math.hypot(x,z) < 3.8*R && out.radius[i] > .09*R) sites.push(i);
    }
    const count = Math.min(14, Math.ceil(R*18));
    for (let k = 0; k < count && sites.length; k++) {
      const angle = (k + rng.signed()*.24) * Math.PI*2/count;
      const dx = Math.cos(angle), dz = Math.sin(angle);
      const spread = R*rng.range(.88,1.85);
      const height = rng.range(2.1,4.8);
      const cost = i => {
        const [x,y,z] = P(i);
        return Math.hypot(x-dx*spread,z-dz*spread,.55*(y-height)) - out.radius[i];
      };
      const site = sites.reduce((a,b)=>cost(a)<cost(b)?a:b);
      const [x,y,z] = P(site);
      const width = Math.min(out.radius[site]*.68,R*rng.range(.13,.32));
      const phase = rng.range(0,6.28);
      const strands = rng.int(2,4);
      for (let j = 0; j < strands; j++) {
        let parent = site;
        const radius = j ? width*rng.range(.18,.49) : width;
        const offset = j ? (j%2 ? 1 : -1)*width*rng.range(.88,1.8) : 0;
        const end = j && rng.chance(.22) ? y*rng.range(.12,.62) : -.28;
        const steps = Math.max(8,Math.ceil((y-end)/.16));
        for (let s = 1; s <= steps; s++) {
          const t = s/steps, h = y+(end-y)*t;
          const blend = 1-(1-t)**5;
          const side = blend*(offset + width*.42*Math.sin(phase+t*5+j*.5));
          const radial = spread + width*(.28*Math.cos(phase+t*8+j)+1.1*t**7);
          const r = radius*(end<0 ? 1+.52*t**5+.14*Math.cos(phase+6*t) : 1-.8*t);
          parent = push(x*(1-blend)+blend*dx*radial-dz*side,h,
            z*(1-blend)+blend*dz*radial+dx*side,parent,r,s>1?1:0);
        }
      }
    }
  }
  if (p.stiltRoots) {
    const trunk = [];
    for (let i = 0; i < N0; i++) if (out.order[i] === 0 && out.pos[i * 3 + 1] > 0.5 && out.pos[i * 3 + 1] < 2.6) trunk.push(i);
    if (trunk.length) {
      for (let k = 0; k < p.stiltRoots; k++) {
        const i = trunk[Math.floor(rng.next() * trunk.length)];
        const A = P(i);
        const az = (k / p.stiltRoots) * Math.PI * 2 + rng.signed() * 0.3;
        const dist = Math.min(1, out.height / 5) * (0.65 + rng.next() * 1.25 + A[1] * 0.3);
        const ox = Math.cos(az), oz = Math.sin(az);
        const reach = dist * rng.range(0.45, 0.86);
        const bend = dist * rng.signed() * 0.26;
        const C = [A[0] + ox * reach - oz * bend, A[1] * rng.range(0.72, 1.12), A[2] + oz * reach + ox * bend];
        const E = [ox * dist, -0.25, oz * dist];
        const r = Math.min(out.radius[i] * 0.7, rng.range(0.025, 0.085));
        let parent = i;
        for (let s = 1; s <= 7; s++) {
          const t = s / 7, u = 1 - t;
          const x = u * u * A[0] + 2 * u * t * C[0] + t * t * E[0];
          const y = u * u * A[1] + 2 * u * t * C[1] + t * t * E[1];
          const z = u * u * A[2] + 2 * u * t * C[2] + t * t * E[2];
          parent = push(x, y, z, parent, r * (1 + 0.4 * u * u - 0.25 * t), s > 1 ? 1 : 0);
        }
      }
    }
  }
  if (!add.length) return out;
  out.rootStart = N0; // appended roots never carry leaves
  const M = N0 + add.length;
  const grow = (a, T, k = 1) => { const b = new T(M * k); b.set(a); return b; };
  out.pos = grow(out.pos, Float32Array, 3); out.dir = grow(out.dir, Float32Array, 3);
  out.parent = grow(out.parent, Int32Array); out.order = grow(out.order, Uint8Array);
  out.birth = grow(out.birth, Uint16Array); out.apical = grow(out.apical, Uint8Array);
  out.radius = grow(out.radius, Float32Array); out.light = grow(out.light, Float32Array);
  out.hasBud = grow(out.hasBud, Uint8Array); out.childCount = grow(out.childCount, Uint16Array);
  add.forEach((n, k) => {
    const i = N0 + k;
    const [px, py, pz] = [out.pos[n.parent * 3], out.pos[n.parent * 3 + 1], out.pos[n.parent * 3 + 2]];
    let dx = n.x - px, dy = n.y - py, dz = n.z - pz; const l = Math.hypot(dx, dy, dz) || 1;
    out.pos.set([n.x, n.y, n.z], i * 3); out.dir.set([dx / l, dy / l, dz / l], i * 3);
    out.parent[i] = n.parent; out.order[i] = 5; out.birth[i] = 0; out.apical[i] = n.apical;
    out.radius[i] = n.r; out.light[i] = 0.5; out.childCount[n.parent]++;
    out.extent = Math.max(out.extent, Math.hypot(n.x, n.z));
  });
  out.count = M;
  return out;
}
