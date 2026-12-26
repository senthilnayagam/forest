// Turns a grown skeleton into branch + leaf geometry at a given detail.
import { fruitSpacing, fruitStalks } from './fruit-spacing.js';
import { hangingFruit, hasHangingFruit } from './hanging-fruit.js';
import * as THREE from 'three';
import { makeRng, hashSeed } from './rng.js';

const TAU = Math.PI * 2;

// Skeleton → chains (each chain follows apical continuation).
function buildChains(sk) {
  const N = sk.count;
  const kids = Array.from({ length: N }, () => []);
  for (let i = 1; i < N; i++) if (sk.parent[i] >= 0) kids[sk.parent[i]].push(i);
  const chains = [];
  const chainOf = new Int32Array(N).fill(-1);
  const posAlong = new Float32Array(N);
  const stack = [[0, -1]];
  while (stack.length) {
    const [start, parentChain] = stack.pop();
    const ids = [];
    let cur = start;
    while (cur >= 0) {
      ids.push(cur);
      // continue along the apical child; if the leader was shed, the
      // thickest side shoot takes over (sympodial growth). Without this the
      // tube ended abruptly at full width and read as a flat plank.
      let next = -1;
      for (const c of kids[cur]) if (sk.apical[c]) { next = c; break; }
      if (next < 0) for (const c of kids[cur]) if (next < 0 || sk.radius[c] > sk.radius[next]) next = c;
      for (const c of kids[cur]) if (c !== next) stack.push([c, chains.length]);
      cur = next;
    }
    const ci = chains.length;
    for (let k = 0; k < ids.length; k++) { chainOf[ids[k]] = ci; posAlong[ids[k]] = k; }
    chains.push({ ids, parentChain, order: sk.order[start] });
  }
  return { chains, kids, chainOf, posAlong };
}

function catmull(p0, p1, p2, p3, t) {
  const t2 = t * t, t3 = t2 * t;
  return [0, 1, 2].map((k) =>
    0.5 * (2 * p1[k] + (-p0[k] + p2[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t2 + (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * t3));
}

export function detailFromQuality(q) {
  q = Math.max(0, Math.min(1, q));
  return {
    radialMax: Math.round(3 + 13 * Math.pow(q, 0.8)),
    minRadiusFrac: 0.3 * Math.pow(1 - q, 2.2), // fraction of trunk radius below which branches drop
    subdiv: q > 0.75 ? 2 : 1,
    pathSkip: q < 0.25 ? 3 : q < 0.5 ? 2 : 1,
    leafKeep: 0.025 + 0.975 * Math.pow(q, 1.6),
    tipCap: q > 0.5,
    quality: q,
  };
}

export function meshTree(sk, p, detail, opts = {}) {
  const countOnly = !!opts.countOnly;
  const { chains, chainOf, posAlong } = sk._chains || (sk._chains = buildChains(sk));
  const P = (i) => [sk.pos[i * 3], sk.pos[i * 3 + 1], sk.pos[i * 3 + 2]];
  const r0 = sk.radius[0];
  const banyan = p.name === 'banyan';
  const H = Math.max(1, sk.height);
  const minR = r0 * detail.minRadiusFrac;
  const barkScale = p.bark.scale || 1;
  const rng = makeRng(hashSeed('mesh', opts.seed || 0));

  // per-chain wind: phase from the first-order ancestor, bend accumulates
  const chainPhase = new Float32Array(chains.length);
  const chainBaseBend = new Float32Array(chains.length);
  const chainLen = new Float32Array(chains.length);
  const flex = (r) => Math.min(1, 0.025 / Math.max(r, 0.002));
  const bendAt = (c, along) => {
    const ch = chains[c];
    if (ch.parentChain < 0) return 0;
    const t = Math.min(1, along / Math.max(chainLen[c], 0.01));
    return chainBaseBend[c] + t * t * flex(sk.radius[ch.ids[0]]) * Math.min(1, chainLen[c] / 3);
  };

  for (let c = 0; c < chains.length; c++) {
    const ch = chains[c];
    let len = 0;
    for (const id of ch.ids) {
      const par = sk.parent[id];
      const a = par >= 0 ? P(par) : [0, 0, 0];
      const b = P(id);
      len += Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    }
    chainLen[c] = len;
    if (ch.parentChain < 0) { chainPhase[c] = 0; chainBaseBend[c] = 0; continue; }
    const pc = ch.parentChain;
    chainPhase[c] = chains[pc].order === 0 ? hashSeed(c) % 1000 / 1000 * TAU : chainPhase[pc];
    const k = posAlong[sk.parent[ch.ids[0]]];
    chainBaseBend[c] = bendAt(pc, (chainLen[pc] * (k + 1)) / chains[pc].ids.length);
  }
  // geometry buffers
  const pos = [], nrm = [], uv = [], col = [], wind = [], idx = [];
  let tris = 0;
  const tmp = new THREE.Vector3();
  // how many internodes of each chain are actually drawn at this detail
  // (thin chains are dropped and others cut short); leaves and fruit on
  // undrawn wood are re-anchored onto drawn wood below
  const leafPaths = !countOnly && detail.pathSkip === 1 && p.showLeaves ? [] : null;
  const fruitPaths = !countOnly && p.showFruit && hasHangingFruit(p.name) ? [] : null;
  const drawnK = new Int32Array(chains.length);

  for (let c = 0; c < chains.length; c++) {
    const ch = chains[c];
    const first = ch.ids[0];
    const rFirst = sk.radius[first];
    if (rFirst < minR) continue;
    // points & radii
    const par = sk.parent[first];
    // a side branch starts inside its parent; keep that first ring inside
    // the parent's wood (a co-dominant limb is as wide as its parent, and an
    // open ring poking through the bark read as a flat plank)
    let pts = [par >= 0 ? P(par) : [0, -0.35, 0]];
    if (par >= 0 && sk.parent[par] >= 0 && !(banyan && first >= sk.rootStart)) {
      // root the side branch a little way down inside the parent's axis so
      // thick forks blend into a crotch instead of sitting on a knob
      const gp = P(sk.parent[par]), pp = pts[0];
      const dx = pp[0] - gp[0], dy = pp[1] - gp[1], dz = pp[2] - gp[2];
      const dl = Math.hypot(dx, dy, dz) || 1;
      const back = Math.min(rFirst * 1.5, dl * 0.9);
      pts[0] = [pp[0] - dx / dl * back, pp[1] - dy / dl * back, pp[2] - dz / dl * back];
    }
    let rad = [par >= 0 ? Math.min(rFirst, sk.radius[par] * 0.8) : rFirst];
    let light = [sk.light[first]];
    for (let k = 0; k < ch.ids.length; k++) {
      const id = ch.ids[k];
      const nextR = k + 1 < ch.ids.length ? sk.radius[ch.ids[k + 1]] : sk.radius[id] * 0.35;
      if (nextR < minR * 0.5 && k > 0) break;
      pts.push(P(id));
      rad.push(nextR);
      light.push(sk.light[id]);
    }
    // Spread changes of girth over the stem length, including long sections
    // without forks where the pipe model otherwise makes a straight pole.
    if (!p.form && first < (sk.rootStart ?? sk.count) && rFirst > .018) {
      for (let k=0;k<rad.length;k++) {
        const t = k/(rad.length-1);
        rad[k] *= 1 + (c===0 ? .105 : .065)*(1-t)**2;
      }
    }
    if (pts.length < 2) continue;
    drawnK[c] = pts.length - 1;
    // decimate
    if (detail.pathSkip > 1 && pts.length > 3) {
      const nlen = pts.length;
      const keep = (i) => i === 0 || i === nlen - 1 || i % detail.pathSkip === 0;
      pts = pts.filter((_, i) => keep(i));
      rad = rad.filter((_, i) => keep(i));
      light = light.filter((_, i) => keep(i));
    }
    // thick wood: relax the centre line so a limb wider than its internodes
    // bends smoothly instead of folding its rings into each other (ribbons).
    // Each point may drift at most ~half its own radius, so side branches
    // that start at the original node stay buried inside the limb.
    if (pts.length > 2 && rFirst > 0.03) {
      const orig = pts.map((q) => q.slice());
      let seg = 0;
      for (let i = 1; i < pts.length; i++) seg += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1], pts[i][2] - pts[i - 1][2]);
      seg /= pts.length - 1;
      for (let it = 0; it < 4; it++) {
        const nx = pts.map((q) => q.slice());
        for (let i = 1; i < pts.length - 1; i++) {
          const w = Math.min(0.5, (rad[i] / Math.max(seg, 1e-3)) * 0.6);
          if (w < 0.02) continue;
          for (let a = 0; a < 3; a++) nx[i][a] = pts[i][a] + w * (0.5 * (pts[i - 1][a] + pts[i + 1][a]) - pts[i][a]);
          const dx = nx[i][0] - orig[i][0], dy = nx[i][1] - orig[i][1], dz = nx[i][2] - orig[i][2];
          const dl = Math.hypot(dx, dy, dz), lim = rad[i] * 0.55;
          if (dl > lim) { const k = lim / dl; nx[i] = [orig[i][0] + dx * k, orig[i][1] + dy * k, orig[i][2] + dz * k]; }
        }
        pts = nx;
      }
      // radii step down at every fork in the pipe model; ease the steps
      const rs = rad.slice();
      for (let i = 1; i < rad.length - 1; i++) rad[i] = Math.max(rs[i + 1], 0.25 * rs[i - 1] + 0.5 * rs[i] + 0.25 * rs[i + 1]);
    }
    // smooth (Catmull-Rom subdivision)
    if (detail.subdiv > 1 && pts.length > 2 && rFirst > r0 * 0.12) {
      const np = [], nr = [], nl = [];
      for (let i = 0; i < pts.length - 1; i++) {
        const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
        for (let s = 0; s < detail.subdiv; s++) {
          const t = s / detail.subdiv;
          np.push(s === 0 ? p1 : catmull(p0, p1, p2, p3, t));
          nr.push(rad[i] + (rad[i + 1] - rad[i]) * t);
          nl.push(light[i] + (light[i + 1] - light[i]) * t);
        }
      }
      np.push(pts[pts.length - 1]); nr.push(rad[rad.length - 1]); nl.push(light[light.length - 1]);
      pts = np; rad = nr; light = nl;
    }
    // Save the actual twig path after fork inset, relaxation and subdivision.
    // Subsequent decorative rings interpolate on these same segments.
    if ((leafPaths || fruitPaths) && first < (sk.rootStart ?? sk.count)) {
      const bends = new Float32Array(pts.length);
      let distance = 0;
      for (let k = 0; k < pts.length; k++) {
        const a = pts[k - 1], b = pts[k];
        if (k) distance += Math.hypot(b[0]-a[0], b[1]-a[1], b[2]-a[2]);
        bends[k] = bendAt(c, distance);
      }
      if (leafPaths) leafPaths[c] = { pts, bends, steps: (pts.length - 1) / drawnK[c] };
      if (fruitPaths) fruitPaths[c] = { pts, bends };
    }
    // trunk gets extra rings near the ground for the root flare
    const isTrunk = c === 0;
    if (isTrunk && p.flare > 0 && detail.quality > 0.3) {
      const np = [pts[0]], nr = [rad[0]], nl = [light[0]];
      const fl = Math.min(1.2, r0 * 6);
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1], b = pts[i];
        if (a[1] < fl) {
          const sub = 3;
          for (let s = 1; s < sub; s++) {
            const t = s / sub;
            np.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]);
            nr.push(rad[i - 1] + (rad[i] - rad[i - 1]) * t);
            nl.push(light[i]);
          }
        }
        np.push(b); nr.push(rad[i]); nl.push(light[i]);
      }
      pts = np; rad = nr; light = nl;
    }

    // radial segments follow relative size, with a floor by absolute size so
    // a 10 cm limb is never drawn as a triangular plank in close-up
    const segFloor = detail.quality > 0.3 ? (rFirst > 0.05 ? 8 : rFirst > 0.02 ? 6 : rFirst > 0.008 ? 4 : 3) : 3;
    let segs = Math.max(3, Math.min(detail.radialMax, Math.max(segFloor, Math.round(detail.radialMax * Math.pow(rFirst / r0, 0.45)))));
    // the trunk carries the buttress ridges: give it enough sides to show them
    if (c === 0 && detail.quality > 0.5) segs = Math.max(segs, Math.round(16 + 40 * detail.quality));
    if (banyan && detail.quality > .75) segs = Math.max(segs, isTrunk ? 96 : first >= sk.rootStart ? 14 : 0);
    // Optional portrait geometry. Culm joints and leaf scars need narrow
    // rings on either side of a node to catch light at grazing angles.
    const culm = p.form === 'bamboo' && sk.order[first] === 1;
    const ringed = (opts.cinematic || detail.quality > .9) && (culm || (isTrunk && p.form === 'palm' && !['banana','fern','papaya'].includes(p.name)));
    const sculpt = (opts.cinematic || detail.quality > .75) && !ringed && p.form !== 'palm' && p.form !== 'bamboo' && rFirst > 0.018;
    // Sample the collar at the surface of the parent instead of letting
    // short collars disappear between two widely spaced branch rings.
    const collarSite = sculpt && !isTrunk && first < (sk.rootStart ?? sk.count);
    const joinRadius = collarSite ? Math.max(rFirst,Math.min(3*rFirst,sk.radius[par])) : 0;
    if (collarSite && detail.quality > .75) {
      pts = pts.slice(); // Preserve the original spacing used for leaf attachment.
      const a=pts[0], b=pts[1], length=Math.hypot(b[0]-a[0],b[1]-a[1],b[2]-a[2]);
      const endRadius=rad[1], endLight=light[1];
      for (const fraction of [1.7,1,.5]) {
        const t = fraction*joinRadius/length;
        if (t>=.95) continue;
        pts.splice(1,0,a.map((v,k)=>v+(b[k]-v)*t));
        rad.splice(1,0,rad[0]+(endRadius-rad[0])*t);
        light.splice(1,0,light[0]+(endLight-light[0])*t);
      }
    }
    if (ringed) {
      segs = Math.max(segs, culm ? 12 : 36);
      const np = [], nr = [], nl = [];
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i], b = pts[i + 1];
        np.push(a); nr.push(rad[i]); nl.push(light[i]);
        if (!b || a[1] < 0 || b[1] - a[1] < 0.1) continue;
        const width = Math.min(0.07, rad[i] * 0.12 / (b[1] - a[1]));
        for (const t of [0.5 - width, 0.5, 0.5 + width]) {
          np.push(a.map((x, k) => x + (b[k] - x) * t));
          nr.push((rad[i] + (rad[i+1] - rad[i]) * t) * (t === 0.5 ? (culm ? 1.13 : 1.045) : 1));
          nl.push(light[i]);
        }
      }
      pts = np; rad = nr; light = nl;
    }
    const rings = pts.length;
    if (countOnly) {
      tris += (rings - 1) * segs * 2 + (detail.tipCap ? segs : 0) + (c > 0 && rad[0] > minR ? segs : 0);
      continue;
    }
    // parallel-transport frames
    const T = [], Nn = [], B = [];
    for (let i = 0; i < rings; i++) {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(rings - 1, i + 1)];
      T.push(new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize());
    }
    let n0 = new THREE.Vector3(0, 0, 1);
    if (Math.abs(T[0].z) > 0.9) n0.set(1, 0, 0);
    n0.sub(tmp.copy(T[0]).multiplyScalar(n0.dot(T[0]))).normalize();
    Nn.push(n0);
    B.push(new THREE.Vector3().crossVectors(T[0], n0));
    for (let i = 1; i < rings; i++) {
      const axis = new THREE.Vector3().crossVectors(T[i - 1], T[i]);
      const n = Nn[i - 1].clone();
      const s = axis.length();
      // full rotation angle (asin folds turns beyond 90° back on themselves)
      if (s > 1e-6) n.applyAxisAngle(axis.normalize(), Math.atan2(s, T[i - 1].dot(T[i])));
      n.sub(tmp.copy(T[i]).multiplyScalar(n.dot(T[i]))).normalize();
      Nn.push(n);
      B.push(new THREE.Vector3().crossVectors(T[i], n));
    }
    const circ = TAU * rFirst;
    const uRep = Math.max(1, Math.round(circ / barkScale * 1.5));
    const vScale = uRep / Math.max(circ, 1e-3);
    const phase = chainPhase[c];
    const base = pos.length / 3;
    let along = 0;
    // roots that reach the ground are pinned: their sway fades to zero at the soil
    const anchored = c > 0 && pts[pts.length - 1][1] < 0.05;
    let total = 0;
    if (anchored) for (let i = 1; i < rings; i++) total += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1], pts[i][2] - pts[i - 1][2]);
    const buttressN = 5 + (hashSeed(opts.seed || 0) % 3);
    for (let i = 0; i < rings; i++) {
      if (i > 0) along += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1], pts[i][2] - pts[i - 1][2]);
      const bend = bendAt(c, along) * (anchored ? Math.max(0, 1 - along / Math.max(total, 0.01)) : 1);
      const r = rad[i];
      const ao = 0.62 + 0.38 * Math.min(1, light[i] + 0.3);
      for (let j = 0; j <= segs; j++) {
        const th = (j / segs) * TAU;
        const cs = Math.cos(th), sn = Math.sin(th);
        let rr = r;
        let groundAO = 1;
        if (isTrunk) {
          const h = Math.max(0, pts[i][1]);
          // root flare: a shorter, steeper skirt split into buttress ridges
          // (the old profile rose ~2 m on big trees and read as a tent)
          const fl = Math.exp(-h / Math.max(0.15, Math.min(r0 * 1.3, 1.0)));
          const ridge = Math.pow(Math.abs(Math.sin(th * buttressN * 0.5 + 0.7 + .18*h)), 2.5);
          // Keep a continuous cylindrical core even on strongly buttressed species.
          const buttress = Math.min(1.6, p.buttress) * (p.name === 'kapok' ? .99 : .64);
          rr = r * (1 + p.flare * fl * (.28 + buttress * ridge));
          if (banyan) {
            // The supporting columns carry the outer spread. Keep the central
            // bole rounded instead of stretching the bark across tall fins.
            const folds = Math.sin(9*th + .8*h) + .5*Math.sin(15*th - h);
            rr = r * (1 + fl * p.flare * (.18 + .22 * ridge) + .052 * folds);
          }
          rr *= 1 + 0.04 * Math.sin(th * 3 + pts[i][1] * 2.1) * Math.min(1, r0 * 8);
          groundAO = 0.6 + 0.4 * Math.min(1, h / 0.6);
        }
        if (sculpt) {
          // Longitudinal fluting and a swollen collar where a limb joins
          // its parent. Keep the first ring buried inside the junction.
          const x = along / (joinRadius || rFirst);
          const collar = isTrunk || anchored ? 0 : (.21 - .09*(Nn[i].y*cs+B[i].y*sn)) * x*x * Math.exp(2-2*x);
          rr *= 1 + collar + 0.048 * Math.sin(3 * th + phase + along * 0.8)
            + 0.022 * Math.sin(5 * th - phase + along * 2.1);
        }
        const nx = Nn[i].x * cs + B[i].x * sn, ny = Nn[i].y * cs + B[i].y * sn, nz = Nn[i].z * cs + B[i].z * sn;
        pos.push(pts[i][0] + nx * rr, pts[i][1] + ny * rr, pts[i][2] + nz * rr);
        nrm.push(nx, ny, nz);
        uv.push((j / segs) * uRep, along * vScale * (1 / 1));
        const a = ao * groundAO;
        col.push(a, a, a);
        wind.push(bend, phase, 0, 0);
      }
    }
    // the trunk's flare and ridges bend the surface away from the ring
    // normals; recompute its normals from the actual surface so the
    // buttresses catch light instead of shading like a smooth cone
    if (isTrunk || sculpt || ringed) {
      const V = (i, j) => (base + Math.max(0, Math.min(rings - 1, i)) * (segs + 1) + ((j + segs) % segs)) * 3;
      for (let i = 0; i < rings; i++)
        for (let j = 0; j <= segs; j++) {
          const a = V(i, j + 1), b = V(i, j - 1), u = V(i + 1, j), d = V(i - 1, j);
          const tx = pos[a] - pos[b], ty = pos[a + 1] - pos[b + 1], tz = pos[a + 2] - pos[b + 2];
          const vx = pos[u] - pos[d], vy = pos[u + 1] - pos[d + 1], vz = pos[u + 2] - pos[d + 2];
          let nx = ty * vz - tz * vy, ny = tz * vx - tx * vz, nz = tx * vy - ty * vx;
          const k = (base + i * (segs + 1) + j) * 3;
          const ox = nrm[k], oy = nrm[k + 1], oz = nrm[k + 2];
          if (nx * ox + ny * oy + nz * oz < 0) { nx = -nx; ny = -ny; nz = -nz; }
          const l = Math.hypot(nx, ny, nz);
          if (l > 1e-9) { nrm[k] = nx / l; nrm[k + 1] = ny / l; nrm[k + 2] = nz / l; }
        }
    }
    // Step around the ring before advancing along the stem so faces point out.
    for (let i = 0; i < rings - 1; i++)
      for (let j = 0; j < segs; j++) {
        const a = base + i * (segs + 1) + j, b = a + segs + 1;
        idx.push(a, a + 1, b, b, a + 1, b + 1);
        tris += 2;
      }
    // close the start of a side branch with a cone pointing back into the
    // parent, so the tube is never open-ended (no see-through slabs)
    if (c > 0 && rad[0] > minR) {
      const capI = pos.length / 3;
      const s0 = pts[0];
      pos.push(s0[0] - T[0].x * rad[0], s0[1] - T[0].y * rad[0], s0[2] - T[0].z * rad[0]);
      nrm.push(-T[0].x, -T[0].y, -T[0].z);
      uv.push(0.5, 0);
      col.push(0.6, 0.6, 0.6);
      wind.push(chainBaseBend[c], phase, 0, 0);
      for (let j = 0; j < segs; j++) {
        const a = base + j;
        idx.push(a + 1, a, capI);
        tris++;
      }
    }
    // close the tip with a little cone
    if (detail.tipCap) {
      const last = rings - 1;
      const tipI = pos.length / 3;
      const tp = pts[last];
      pos.push(tp[0] + T[last].x * rad[last] * 2, tp[1] + T[last].y * rad[last] * 2, tp[2] + T[last].z * rad[last] * 2);
      nrm.push(T[last].x, T[last].y, T[last].z);
      uv.push(0.5, along * vScale + 0.1);
      col.push(1, 1, 1);
      wind.push(bendAt(c, along), phase, 0, 0);
      for (let j = 0; j < segs; j++) {
        const a = base + last * (segs + 1) + j;
        idx.push(a, a + 1, tipI);
        tris++;
      }
    }
  }

  // Stub twigs: where a chain is dropped (or cut short) but grows from drawn
  // wood, draw one straight 3-sided segment from its base to its far end.
  // Six triangles keep the crown's reach at low detail: foliage of the whole
  // dropped subtree is anchored onto the stub instead of collapsing onto the
  // big limbs (or floating in the air where the twigs used to be).
  const stubOf = new Int32Array(chains.length).fill(-1);
  const stubs = [];
  if (detail.quality < 1) {
    const drawnNode = new Uint8Array(sk.count);
    for (let c = 0; c < chains.length; c++) for (let k = 0; k < drawnK[c]; k++) drawnNode[chains[c].ids[k]] = 1;
    for (let c = 1; c < chains.length; c++) {
      const ids = chains[c].ids, k0 = drawnK[c];
      if (k0 >= ids.length) continue;
      const from = k0 > 0 ? ids[k0 - 1] : sk.parent[ids[0]];
      if (from < 0 || (k0 === 0 && !drawnNode[from])) continue;
      const last = ids[ids.length - 1];
      const a = P(from), b = P(last);
      const len = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
      if (len < 0.25) continue;
      stubOf[c] = stubs.length;
      stubs.push({ c, a, b, len, r: Math.max(Math.min(sk.radius[ids[k0]] * 0.7, minR * 0.45), 0.004), along0: k0 });
    }
    // aim each stub at the farthest point of everything that grew from its
    // chain (side twigs included), so the crown keeps its full reach
    const parentChain = (c) => { const pn = sk.parent[chains[c].ids[0]]; return pn >= 0 ? chainOf[pn] : -1; };
    for (let i = 1; i < sk.count; i++) {
      for (let c = chainOf[i], hop = 0; c > 0 && hop < 12; c = parentChain(c), hop++) {
        const si = stubOf[c];
        if (si < 0) continue;
        const st = stubs[si];
        const x = sk.pos[i * 3], y = sk.pos[i * 3 + 1], z = sk.pos[i * 3 + 2];
        const d = Math.hypot(x - st.a[0], y - st.a[1], z - st.a[2]);
        if (d > st.len) { st.len = d; st.b = [x, y, z]; }
      }
    }
    tris += stubs.length * 6;
    if (!countOnly) for (const st of stubs) {
      const { c, a, b, len } = st;
      const t = [(b[0] - a[0]) / len, (b[1] - a[1]) / len, (b[2] - a[2]) / len];
      const ref = Math.abs(t[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
      const u = [t[1] * ref[2] - t[2] * ref[1], t[2] * ref[0] - t[0] * ref[2], t[0] * ref[1] - t[1] * ref[0]];
      const ul = Math.hypot(...u); u[0] /= ul; u[1] /= ul; u[2] /= ul;
      const v = [t[1] * u[2] - t[2] * u[1], t[2] * u[0] - t[0] * u[2], t[0] * u[1] - t[1] * u[0]];
      const base = pos.length / 3;
      const along0 = (chainLen[c] * st.along0) / chains[c].ids.length;
      for (let e = 0; e < 2; e++) {
        const pt = e ? b : a, r = e ? st.r * 0.25 : st.r;
        const bend = bendAt(c, e ? chainLen[c] : along0);
        for (let j = 0; j < 3; j++) {
          const th = (j / 3) * TAU, cs = Math.cos(th), sn = Math.sin(th);
          const n = [u[0] * cs + v[0] * sn, u[1] * cs + v[1] * sn, u[2] * cs + v[2] * sn];
          pos.push(pt[0] + n[0] * r, pt[1] + n[1] * r, pt[2] + n[2] * r);
          nrm.push(n[0], n[1], n[2]);
          uv.push(j / 3, e * len * 2);
          col.push(0.75, 0.75, 0.75);
          wind.push(bend, chainPhase[c], 0, 0);
        }
      }
      for (let j = 0; j < 3; j++) {
        const j2 = (j + 1) % 3;
        idx.push(base + j, base + j2, base + 3 + j, base + j2, base + 3 + j2, base + 3 + j);
      }
    }
  }

  let branchTris = tris;
  const anchorOf = countOnly ? null : makeAnchors(sk, chains, chainOf, posAlong, drawnK, stubs, stubOf);
  const lctx = { fruitPaths, folded: opts.foldLeaves && detail.quality > .75, leafPaths, chains, chainOf, posAlong, chainLen, bendAt, chainPhase, rng, countOnly, seed: opts.seed || 0, season: opts.season || 'summer', anchorOf };
  const L = buildLeaves(sk, p, detail, lctx);
  tris += L.tris;
  if (!countOnly && p.showFruit && p.fruit && !hasHangingFruit(p.name))
    lctx.stalk = fruitStalks({pos,nrm,col,uv,wind,idx});
  const F = buildFruit(sk, p, detail, lctx);
  branchTris += F.stalkTris || 0;
  tris += F.stalkTris || 0;
  tris += F.tris;
  if (countOnly) return { tris, branchTris, leafTris: L.tris };

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('wind', new THREE.Float32BufferAttribute(wind, 4));
  g.setIndex(pos.length / 3 > 65535 ? new THREE.Uint32BufferAttribute(idx, 1) : new THREE.Uint16BufferAttribute(idx, 1));
  g.computeBoundingSphere();
  return { branches: g, leaves: L.geometry, fruit: F.geometry, tris, branchTris, leafTris: L.tris, leafCount: L.count, fruitCount: F.count, fruitTargets: F.targets };
}

// ── leaf cards ────────────────────────────────────────────────
// Leaves and fruit belong to internodes. At reduced detail the thinnest
// chains aren't drawn, so their foliage would float in mid-air. For an
// undrawn internode i this finds the nearest point on drawn wood of its
// nearest drawn ancestor's chain: { x, y, z } on the centre line, the wood
// radius there, the chain index and position along it (for wind), and the
// outward direction from that point to where the foliage originally was.
// Drawn internodes return null and keep their foliage exactly where it is.
function makeAnchors(sk, chains, chainOf, posAlong, drawnK, stubs = [], stubOf = null) {
  const N = sk.count;
  const drawn = new Uint8Array(N);
  for (let c = 0; c < chains.length; c++) for (let k = 0; k < drawnK[c]; k++) drawn[chains[c].ids[k]] = 1;
  const cache = new Map();
  return (i) => {
    if (drawn[i]) return null;
    if (cache.has(i)) return cache.get(i);
    const pi = sk.parent[i];
    const ox = (sk.pos[i * 3] + sk.pos[pi * 3]) / 2, oy = (sk.pos[i * 3 + 1] + sk.pos[pi * 3 + 1]) / 2, oz = (sk.pos[i * 3 + 2] + sk.pos[pi * 3 + 2]) / 2;
    // nearest stub up the ancestry (the dropped chain this foliage grew on)
    for (let j = i; j > 0 && !drawn[j]; j = sk.parent[j]) {
      const c = chainOf[j], si = stubOf ? stubOf[c] : -1;
      if (si < 0 || posAlong[j] < drawnK[c]) continue;
      const st = stubs[si];
      const dx = st.b[0] - st.a[0], dy = st.b[1] - st.a[1], dz = st.b[2] - st.a[2];
      const t = Math.max(0, Math.min(1, ((ox - st.a[0]) * dx + (oy - st.a[1]) * dy + (oz - st.a[2]) * dz) / (st.len * st.len)));
      const x = st.a[0] + dx * t, y = st.a[1] + dy * t, z = st.a[2] + dz * t;
      const dl = Math.hypot(ox - x, oy - y, oz - z);
      const res = { x, y, z, stub:true, r: st.r * (1 - 0.75 * t), ch: c, along: st.along0 + t * (chains[c].ids.length - st.along0), dir: dl > 1e-6 ? [(ox - x) / dl, (oy - y) / dl, (oz - z) / dl] : [0, 1, 0], moved: dl };
      cache.set(i, res);
      return res;
    }
    let a = sk.parent[i];
    while (a > 0 && !drawn[a]) a = sk.parent[a];
    const ca = chainOf[Math.max(0, a)], ids = chains[ca].ids, n = Math.max(1, drawnK[ca]);
    let best = null;
    for (let k = 0; k < n; k++) {
      const b = ids[k], s0 = sk.parent[b] >= 0 ? sk.parent[b] : b;
      const ax = sk.pos[s0 * 3], ay = sk.pos[s0 * 3 + 1], az = sk.pos[s0 * 3 + 2];
      const dx = sk.pos[b * 3] - ax, dy = sk.pos[b * 3 + 1] - ay, dz = sk.pos[b * 3 + 2] - az;
      const L2 = dx * dx + dy * dy + dz * dz || 1e-9;
      const t = Math.max(0, Math.min(1, ((ox - ax) * dx + (oy - ay) * dy + (oz - az) * dz) / L2));
      const x = ax + dx * t, y = ay + dy * t, z = az + dz * t;
      const d2 = (ox - x) ** 2 + (oy - y) ** 2 + (oz - z) ** 2;
      if (!best || d2 < best.d2) best = { d2, x, y, z, r: sk.radius[b], ch: ca, along: posAlong[b] - 1 + t };
    }
    const dl = Math.sqrt(best.d2);
    const out = dl > 1e-6 ? [(ox - best.x) / dl, (oy - best.y) / dl, (oz - best.z) / dl] : [0, 1, 0];
    const res = { x: best.x, y: best.y, z: best.z, r: best.r, ch: best.ch, along: Math.max(0, best.along), dir: out, moved: dl };
    cache.set(i, res);
    return res;
  };
}

// Sample the same attachments used at full detail, independent of display LOD.
export function attachmentCounts(sk, p, seed, season) {
  const detail = detailFromQuality(1);
  const leaves = new Uint32Array(sk.count), fruit = new Uint32Array(sk.count);
  const ctx = {seed,season,countOnly:true,chainOf:[],leaves,fruit};
  const sprays = buildLeaves(sk,p,detail,ctx);
  if (sk.palm) leaves[sk.count-1] = sprays.count;
  buildFruit(sk,p,detail,ctx);
  return {leaves,fruit};
}

function buildLeaves(sk, p, detail, ctx) {
  const lf = p.leaf;
  const out = { tris: 0, count: 0, geometry: null };
  if (!p.showLeaves || lf.density <= 0 || (ctx.season === 'winter' && lf.type === 'broad')) {
    if (!ctx.countOnly) out.geometry = new THREE.BufferGeometry();
    return out;
  }
  if (p.form === 'palm') return lf.shape === 'fan' || lf.shape === 'papaya' ? buildFans(sk, p, detail, ctx, out) : buildFronds(sk, p, detail, ctx, out);
  // Keep the rounding stream independent of the number of cards actually
  // drawn. Budget probes and different LODs must agree on every twig.
  const rounding = makeRng(hashSeed('leaf-count', ctx.seed));
  const rng = makeRng(ctx.seed);
  const N = sk.rootStart ?? sk.count;
  // crown centre for normal bending
  let cx = 0, cy = 0, cz = 0, cn = 0;
  for (let i = 0; i < N; i++) {
    if (sk.seasons - sk.birth[i] < lf.leafAge) { cx += sk.pos[i * 3]; cy += sk.pos[i * 3 + 1]; cz += sk.pos[i * 3 + 2]; cn++; }
  }
  if (cn) { cx /= cn; cy /= cn; cz /= cn; }
  const keep = detail.leafKeep;
  const comp = Math.min(4, 1 / Math.sqrt(keep));
  const card = lf.size * (lf.type === 'needle' ? 3.4 : lf.type === 'scale' ? 3.4 : 4.2);
  const pos = [], nrm = [], uv = [], col = [], wind = [], idx = [];
  const base = new THREE.Color(1, 1, 1);
  const c = new THREE.Color();
  const autumn = ctx.season === 'autumn' && lf.type === 'broad';
  const d = new THREE.Vector3(), side = new THREE.Vector3(), nn = new THREE.Vector3(), out2 = new THREE.Vector3(), tmpDir = new THREE.Vector3();
  const corner = [[-0.5, 0], [0.5, 0], [0.5, 1], [-0.5, 1]];
  // Keep the four original corners first for the cinematic blade sampler.
  //   3 7 2
  //   8 6 5
  //   0 4 1
  if (ctx.folded) corner.push([0,0], [.5,.5], [0,.5], [0,1], [-.5,.5]);
  const grid = [0,4,6, 0,6,8, 4,1,5, 4,5,6, 8,6,7, 8,7,3, 6,5,2, 6,2,7];
  for (let i = 1; i < N; i++) {
    const age = sk.seasons - sk.birth[i];
    if (age >= lf.leafAge) continue;
    const light = sk.light[i];
    if (light < lf.lightNeed) continue;
    if (sk.radius[i] > sk.radius[0] * 0.25 && sk.radius[i] > 0.03) continue;
    const older = Math.max(0, age + 1 - (lf.fullSprayAge ?? lf.leafAge));
    if (older && (!sk.order[i] || sk.radius[i] > p.tipRadius * 4)) continue;
    const retention = older ? 1 / (1 + 0.35 * older) : 1;
    // Keep older sprays on lateral shoots and give exposed live tips a flush.
    const tip = sk.hasBud[i] && sk.childCount[i]===0 ? 1.18 : 1;
    const want = tip * lf.perBud * lf.density * (0.35 + 0.65 * light) * (sk.hasBud[i] ? 1 : 0.55) * retention;
    const n = Math.floor(want) + (rounding.next() < want % 1 ? 1 : 0);
    const par = sk.parent[i];
    const a = [sk.pos[par * 3], sk.pos[par * 3 + 1], sk.pos[par * 3 + 2]];
    const b = [sk.pos[i * 3], sk.pos[i * 3 + 1], sk.pos[i * 3 + 2]];
    const anc = ctx.anchorOf ? ctx.anchorOf(i) : null;
    const ch = anc ? anc.ch : ctx.chainOf[i];
    for (let k = 0; k < n; k++) {
      // deterministic thinning for LODs
      const h = (hashSeed(i, k, 'k') % 10000) / 10000;
      if (h > keep) continue;
      if (ctx.leaves) ctx.leaves[i]++;
      out.count++;
      out.tris += ctx.folded ? 8 : 2;
      if (ctx.countOnly) continue;
      // A retained spray keeps its orientation and colour across LODs.
      rng.reset(hashSeed(ctx.seed, i, k, 'spray'));
      const t = rng.next();
      const path = !anc && ctx.leafPaths?.[ch];
      const u = path ? (ctx.posAlong[i] + t) * path.steps : 0;
      const j0 = Math.floor(u), fraction = u - j0;
      let px = a[0] + (b[0] - a[0]) * t, py = a[1] + (b[1] - a[1]) * t, pz = a[2] + (b[2] - a[2]) * t;
      // sprig direction: along the twig, splayed sideways, drooping
      d.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
      if (path) {
        const start = path.pts[j0], end = path.pts[j0 + 1];
        px = start[0] + (end[0] - start[0]) * fraction;
        py = start[1] + (end[1] - start[1]) * fraction;
        pz = start[2] + (end[2] - start[2]) * fraction;
      }
      if (anc) {
        // twig not drawn at this detail: sit on the drawn wood's surface,
        // spread a little along it, and point out toward the original spot
        const j = (t - 0.5) * card * 0.6;
        px = anc.x + anc.dir[0] * anc.r + d.x * j; py = anc.y + anc.dir[1] * anc.r + d.y * j; pz = anc.z + anc.dir[2] * anc.r + d.z * j;
        d.multiplyScalar(0.4).add(tmpDir.set(anc.dir[0], anc.dir[1], anc.dir[2]).multiplyScalar(0.6)).normalize();
      }
      side.set(rng.signed(), rng.signed() * 0.3, rng.signed()).normalize();
      const conifer = lf.type !== 'broad';
      d.multiplyScalar(conifer ? 1.0 : 0.6).addScaledVector(side, conifer ? 0.45 : 0.8);
      d.y -= lf.droop * (0.4 + 0.6 * rng.next());
      d.normalize();
      // card faces outward from crown & up
      out2.set(px - cx, (py - cy) * 0.5 + 0.6, pz - cz).normalize();
      if (conifer) out2.set(out2.x * 0.3, 1, out2.z * 0.3).normalize(); // flat, layered sprays
      side.crossVectors(d, out2);
      if (side.lengthSq() < 1e-4) side.set(1, 0, 0);
      side.normalize();
      const roll = rng.signed() * (conifer ? 0.35 : 0.6);
      side.applyAxisAngle(d, roll);
      nn.crossVectors(side, d).normalize();
      if (nn.dot(out2) < 0) nn.negate();
      const var1 = lf.colorVar;
      const s = card * comp * (1 - var1 * 0.35 + rng.next() * var1 * 0.7);
      // atlas cell
      let cell;
      const rr = rng.next();
      if (lf.type === 'broad' && rr > 0.86) cell = 3;
      else cell = Math.floor(rng.next() * 3);
      const u0 = (cell % 2) * 0.5, v0 = cell < 2 ? 0.5 : 0; // canvas row 0 is top → flipY
      // colour variation (hue/brightness), AO from light, autumn
      const ao = 0.28 + 0.72 * Math.pow(light, 0.8);
      c.copy(base);
      const vv = rng.signed() * var1;
      c.setRGB(1 + vv * 0.25, 1 + vv * 0.1, 1 - vv * 0.2);
      const flush = age === 0 ? .12 : -.04*Math.min(2,age);
      const warmth = flush + (light-.5)*.13 + .08*Math.sin(i*2.4);
      c.setRGB(c.r*(1+warmth),c.g*(1+.42*flush),c.b*(1-.45*warmth));
      if (autumn) {
        const k = rng.next();
        const m = k < 0.3 ? [1.15, 0.55, 0.35] : k < 0.6 ? [1.1, 0.95, 0.55] : k < 0.8 ? [0.95, 0.7, 0.45] : [0.62, 0.9, 0.45];
        c.setRGB(c.r * m[0], c.g * m[1], c.b * m[2]);
      }
      c.multiplyScalar(ao);
      // normal: bend toward crown-outward for soft canopy shading
      const bn = new THREE.Vector3().copy(nn).multiplyScalar(0.35).addScaledVector(out2, 0.65).normalize();
      const vb = pos.length / 3;
      const bend = path
        ? THREE.MathUtils.lerp(path.bends[j0], path.bends[j0 + 1], fraction)
        : ctx.bendAt(ch, (ctx.chainLen[ch] * (anc ? anc.along : ctx.posAlong[i] + t)) / ctx.chains[ch].ids.length);
      // Pin the stem to its twig. Curl only the outer edge of the spray,
      // with a slight twist so adjacent cards catch the light differently.
      const curl = rng.signed() * 0.12;
      const twist = rng.signed() * 0.18;
      const cup = ctx.folded ? rng.range(.055, .145) : 0;
      const arch = ctx.folded ? rng.range(.035, .105) : 0;
      const phase = ctx.folded ? rng.next() * TAU : 0;
      for (let q = 0; q < corner.length; q++) {
        const [cxq, cyq] = corner[q];
        // Parabolic midrib with downturned margins. The bottom row stays
        // straight so the painted stalk meets the twig at the exact centre.
        const slope = curl + cxq * twist - 4 * cup * cxq * cxq;
        const fold = cyq * s * (slope + 4 * arch * (1 - cyq));
        pos.push(
          px + side.x * cxq * s + d.x * cyq * s + nn.x * fold,
          py + side.y * cxq * s + d.y * cyq * s + nn.y * fold,
          pz + side.z * cxq * s + d.z * cyq * s + nn.z * fold,
        );
        // Shade the curled tip separately, preserving the stem position.
        const normal = bn.clone().addScaledVector(d, ctx.folded ? -slope - 4*arch*(1-2*cyq) : -cyq*slope)
          .addScaledVector(side, -cyq*(twist - 8*cup*cxq)).normalize();
        nrm.push(normal.x, normal.y, normal.z);
        uv.push(u0 + (cxq + 0.5) * 0.5, v0 + cyq * 0.5);
        const value = .81 + .27 * cyq;
        col.push(c.r*value, c.g*value, c.b*value);
        wind.push(bend + cyq * 0.15, ctx.chainPhase[ch], cyq * (0.6 + 0.4 * rng.next()), ctx.folded ? phase : rng.next() * TAU);
      }
      if (ctx.folded) for (const offset of grid) idx.push(vb + offset);
      else idx.push(vb, vb + 1, vb + 2, vb, vb + 2, vb + 3);
    }
  }
  if (ctx.countOnly) return out;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('wind', new THREE.Float32BufferAttribute(wind, 4));
  g.setIndex(pos.length / 3 > 65535 ? new THREE.Uint32BufferAttribute(idx, 1) : new THREE.Uint16BufferAttribute(idx, 1));
  g.computeBoundingSphere();
  out.geometry = g;
  return out;
}

// ── palm / fern fronds: arching, V-folded strips ──────────────
function buildFronds(sk, p, detail, ctx, out) {
  const lf = p.leaf;
  const rotation = makeRng(hashSeed('fronds', ctx.seed)).next() * Math.PI * 2;
  const top = sk.count - 1;
  const cp = new THREE.Vector3(sk.pos[top * 3], sk.pos[top * 3 + 1], sk.pos[top * 3 + 2]);
  const nAll = Math.max(3, Math.round(lf.perBud * lf.density));
  const nF = Math.max(3, Math.round(nAll * Math.max(0.35, detail.leafKeep)));
  const S = detail.quality > 0.5 ? 9 : detail.quality > 0.2 ? 5 : 3;
  const isFern = lf.shape === 'fern';
  const isBanana = lf.shape === 'banana';
  const isDate = p.name === 'date';
  const isCoconut = p.name === 'coconut';
  const isAreca = p.name === 'areca';
  // palm and banana leaves have a thick midrib (rachis) under the blade;
  // modelled as a tapering 5-sided keel at full detail
  const RIB = !isFern && detail.quality > 0.5 ? 5 : 0;
  out.count = nF;
  out.tris = nF * S * (4 + (RIB ? (RIB - 1) * 2 : 0));
  if (ctx.countOnly) return out;
  const pos = [], nrm = [], uv = [], col = [], wind = [], idx = [];
  const d = new THREE.Vector3(), side = new THREE.Vector3(), upv = new THREE.Vector3(), P = new THREE.Vector3();
  const UP = new THREE.Vector3(0, 1, 0);
  // Older blades start lower and bend farther under their own weight.
  // A date palm keeps a stiffer, more upright rosette than a coconut.
  const start = isFern ? 68 : isBanana ? 82 : 78;
  const spread = isFern ? 48 : isBanana ? 72 : isDate ? 96 : isCoconut ? 110 : 102;
  const width = isFern ? 0.32 : isBanana ? 0.21 : isDate ? 0.18 : isAreca ? 0.27 : 0.235;
  const radians = Math.PI / 180;
  for (let f = 0; f < nF; f++) {
    // Geometry tessellation must not change the random orientation of later leaves.
    const rng = makeRng(hashSeed('blade', ctx.seed, f));
    const a = f / (nF - 1);
    const az = rotation + f * 2.39996 + rng.signed() * 0.2;
    const e0 = (start - a * spread + rng.signed() * (isFern ? 14 : 8)) * radians;
    const sweep = rng.signed() * (isFern ? .52 : isBanana ? .23 : .31);
    const ripple = rng.range(0,TAU);
    const arch = lf.droop * (isFern ? 1.05 : isBanana ? 2.35 : 1.55) * (0.38 + a) * rng.range(0.84, 1.16);
    const twist = rng.signed() * (isBanana ? 0.85 : 0.42);
    const Lf = lf.size * (0.74 + 0.32 * Math.sin(Math.PI * a)) * rng.range(0.91, 1.09);
    const W = Lf * width * (isBanana && !f ? .23 : rng.range(.86,1.12));
    d.set(Math.cos(e0) * Math.cos(az), Math.sin(e0), Math.cos(e0) * Math.sin(az));
    P.copy(cp).addScaledVector(d, sk.radius[top] * 0.45);
    if (!isFern) P.y -= a * sk.radius[top];
    const cell = isBanana ? Math.min(2,Math.floor(3*a)) : f % 3;
    const u0 = (cell % 2) * 0.5, v0 = cell < 2 ? 0.5 : 0;
    const c = new THREE.Color(1, 1, 1);
    const vv = rng.signed() * lf.colorVar;
    c.setRGB(1 + vv * 0.25, 1 + vv * 0.1, 1 - vv * 0.2);
    if (!isFern && a > 0.82) c.setRGB(isBanana ? 1.1 : 1.5, isBanana ? 0.8 : 1.05, 0.55); // old, yellowing fronds
    c.multiplyScalar(isFern ? 0.75 : 0.9);
    const phase = az * 3.1;
    const base = pos.length / 3;
    const ribRings = [];
    for (let k = 0; k <= S; k++) {
      const t = k / S;
      if (k > 0) {
        const u = (k - 0.5) / S;
        const e = Math.max(-1.52, e0 - arch * Math.pow(u, isBanana ? 1.65 : 1.25));
        const heading = az+sweep*u*u;
        d.set(Math.cos(e)*Math.cos(heading),Math.sin(e),Math.cos(e)*Math.sin(heading));
        P.addScaledVector(d, Lf / S);
      }
      const heading = az+sweep*t*t;
      side.set(-Math.sin(heading),0,Math.cos(heading)).applyAxisAngle(d,twist*t);
      side.addScaledVector(d,-side.dot(d)).normalize();
      upv.crossVectors(side, d).normalize();
      // The atlas already tapers the tip and cuts the tears. Let the two
      // sides of older leaves hang down rather than forcing a uniform V.
      const w = W * (0.8 + 0.2 * Math.sin(Math.PI * t));
      const fold = radians * (isDate ? 32 - 18 * t : isFern ? 12 - 14 * t :
        isBanana ? 25 - 42 * a - 25 * t + 6 * Math.sin(15 * t + az) : 32 - 36 * a - 34 * t);
      const bend = 0.12 + Math.pow(t, 1.4) * (isFern ? 0.8 : 1.5);
      for (const sgn of [-1, 0, 1]) {
        const edge = fold + (isBanana ? .25 : .085)*t*Math.sin(16*t+ripple+sgn*1.6);
        const ox = side.x * sgn * w * Math.cos(edge) + upv.x * Math.abs(sgn) * w * Math.sin(edge);
        const oy = side.y * sgn * w * Math.cos(edge) + upv.y * Math.abs(sgn) * w * Math.sin(edge);
        const oz = side.z * sgn * w * Math.cos(edge) + upv.z * Math.abs(sgn) * w * Math.sin(edge);
        pos.push(P.x + ox, P.y + oy, P.z + oz);
        const n = upv.clone().addScaledVector(side, -sgn * Math.tan(edge)).addScaledVector(UP, 0.22).normalize();
        nrm.push(n.x, n.y, n.z);
        uv.push(u0 + (sgn + 1) * 0.25, v0 + t * 0.5);
        col.push(c.r, c.g, c.b);
        wind.push(bend, phase, t * 0.7 * Math.abs(sgn), rng.next() * 6.28);
      }
      if (RIB) {
        // keel below the blade's centre line, UV pinned to the opaque rachis texel
        const r = Lf * (isBanana ? 0.009 : 0.007) * (1 - t * 0.85);
        const ring = [];
        for (let j = 0; j < RIB; j++) {
          const th = Math.PI * (0.15 + 0.7 * (j / (RIB - 1))); // lower half-round
          const ox = Math.cos(th), oy = -Math.sin(th);
          const n = side.clone().multiplyScalar(ox).addScaledVector(upv, oy).normalize();
          pos.push(P.x + n.x * r, P.y + n.y * r, P.z + n.z * r);
          nrm.push(n.x, n.y, n.z);
          uv.push(u0 + 0.25, v0 + t * 0.5);
          col.push(c.r * 0.85, c.g * 0.9, c.b * 0.7);
          wind.push(bend, phase, 0, 0);
          ring.push(pos.length / 3 - 1);
        }
        ribRings.push(ring);
      }
    }
    for (let k = 0; k < S; k++) {
      const r0 = base + k * (3 + RIB), r1 = r0 + 3 + RIB;
      idx.push(r0, r1, r0 + 1, r0 + 1, r1, r1 + 1, r0 + 1, r1 + 1, r0 + 2, r0 + 2, r1 + 1, r1 + 2);
      if (RIB) for (let j = 0; j < RIB - 1; j++) {
        const a0 = ribRings[k][j], a1 = ribRings[k][j + 1], b0 = ribRings[k + 1][j], b1 = ribRings[k + 1][j + 1];
        idx.push(a0, b0, a1, a1, b0, b1);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('wind', new THREE.Float32BufferAttribute(wind, 4));
  g.setIndex(idx);
  g.computeBoundingSphere();
  out.geometry = g;
  return out;
}

// ── palmyra-style fan leaves on long petioles ────────────────
function buildFans(sk, p, detail, ctx, out) {
  const lf = p.leaf;
  const rotation = makeRng(hashSeed('fans', ctx.seed)).next() * Math.PI * 2;
  const pap = lf.shape === 'papaya';
  const top = sk.count - 1;
  const cp = new THREE.Vector3(sk.pos[top * 3], sk.pos[top * 3 + 1], sk.pos[top * 3 + 2]);
  const nF = Math.max(4, Math.round(lf.perBud * lf.density * Math.max(0.4, detail.leafKeep)));
  const K = detail.quality > 0.5 ? 18 : 8;
  out.count = nF;
  out.tris = nF * (K + K * 2 + 2);
  if (ctx.countOnly) return out;
  const pos = [], nrm = [], uv = [], col = [], wind = [], idx = [];
  const UP = new THREE.Vector3(0, 1, 0);
  const d = new THREE.Vector3(), a1 = new THREE.Vector3(), a2 = new THREE.Vector3(), nn = new THREE.Vector3(), P = new THREE.Vector3();
  const push = (v, n, u, vv, c, w) => { pos.push(v.x, v.y, v.z); nrm.push(n.x, n.y, n.z); uv.push(u, vv); col.push(c.r, c.g, c.b); wind.push(...w); return pos.length / 3 - 1; };
  for (let f = 0; f < nF; f++) {
    const rng = makeRng(hashSeed('fan', ctx.seed, f));
    const a = f / (nF - 1);
    const az = rotation + f * 2.39996 + rng.signed() * 0.2;
    const e0 = ((pap ? 61 - a * 66 : 75 - a * 95) + rng.signed() * 7) * Math.PI / 180;
    d.set(Math.cos(e0) * Math.cos(az), Math.sin(e0), Math.cos(e0) * Math.sin(az));
    const Lp = lf.size * (pap ? rng.range(0.5, 0.64) : rng.range(0.47, 0.59));
    const R = lf.size * (pap ? rng.range(0.34, 0.42) : rng.range(0.41, 0.5));
    const base = cp.clone().addScaledVector(d, sk.radius[top] * 0.35);
    base.y -= a * sk.radius[top] * (pap ? 4 : 1.6);
    P.copy(base).addScaledVector(d, Lp);
    P.y -= Lp * lf.droop * (pap ? 0.65 : 0.25) * (0.5 + a);
    a1.crossVectors(d, UP); if (a1.lengthSq() < 1e-4) a1.set(1, 0, 0); a1.normalize();
    // Papaya blades flatten toward the light. Palmyra fans open outwards
    // with a slight roll around each stalk, revealing gaps between fans.
    const tilt = (pap ? 0.48 * e0 + 0.41 : e0 + 0.49) + rng.signed() * 0.18;
    a2.set(Math.cos(tilt) * Math.cos(az), Math.sin(tilt), Math.cos(tilt) * Math.sin(az));
    a1.applyAxisAngle(a2, rng.signed() * (pap ? 0.22 : 0.48));
    nn.crossVectors(a1, a2).normalize();
    const c = new THREE.Color(1, 1, 1);
    const vv = rng.signed() * lf.colorVar;
    c.setRGB(1 + vv * 0.2, 1 + vv * 0.1, 1 - vv * 0.15);
    if (a > 0.85) c.setRGB(1.4, 1.0, 0.55);
    c.multiplyScalar(0.9);
    const cell = f % 3, cu = (cell % 2) * 0.5 + 0.25, cv = (cell < 2 ? 0.5 : 0) + 0.25;
    const ph = az * 3.1;
    // petiole: thin quad
    const pw = sk.radius[top] * (pap ? .09 : .16) + (pap ? .006 : .014);
    const i0 = push(base.clone().addScaledVector(a1, -pw), nn, cu - 0.005, cv, c, [0.15, ph, 0, 0]);
    const i1 = push(base.clone().addScaledVector(a1, pw), nn, cu + 0.005, cv, c, [0.15, ph, 0, 0]);
    const i2 = push(P.clone().addScaledVector(a1, pw * 0.6), nn, cu + 0.005, cv, c, [0.7, ph, 0, 0]);
    const i3 = push(P.clone().addScaledVector(a1, -pw * 0.6), nn, cu - 0.005, cv, c, [0.7, ph, 0, 0]);
    idx.push(i0, i1, i2, i0, i2, i3);
    // fan disc
    const ctr = push(P, nn, cu, cv, c, [0.7, ph, 0, 0]);
    const ring = (r) => {
      const ids = [];
      for (let k = 0; k <= K; k++) {
        const th = -Math.PI * 0.85 + (k / K) * Math.PI * 1.7;
        const pleat = (k % 2 ? 1 : -1) * (pap ? .025 : .095) * r * R;
        const v = P.clone().addScaledVector(a1, Math.sin(th) * r * R).addScaledVector(a2, Math.cos(th) * r * R).addScaledVector(nn, pleat - r * r * R * 0.12);
        const face = nn.clone().addScaledVector(a1, (k % 2 ? 1 : -1) * (pap ? .12 : .34) * Math.cos(th))
          .addScaledVector(a2,.28*r).normalize();
        ids.push(push(v, face, cu + Math.sin(th) * r * 0.24, cv + Math.cos(th) * r * 0.24, c, [0.7 + r * 0.7, ph, r * 0.5, rng.next() * 6.28]));
      }
      return ids;
    };
    const r1 = ring(0.5), r2 = ring(1);
    for (let k = 0; k < K; k++) {
      idx.push(ctr, r1[k], r1[k + 1]);
      idx.push(r1[k], r2[k], r2[k + 1], r1[k], r2[k + 1], r1[k + 1]);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('wind', new THREE.Float32BufferAttribute(wind, 4));
  g.setIndex(idx);
  g.computeBoundingSphere();
  out.geometry = g;
  return out;
}

// ── fruit, pods and flower balls ─────────────────────────────
const TEMPLATES = {};
function template(kind, hi) {
  const key = kind + (hi ? 'h' : 'l');
  if (TEMPLATES[key]) return TEMPLATES[key];
  let g;
  if (kind === 'pod') {
    g = new THREE.CylinderGeometry(0.1, 0.05, 1, hi ? 6 : 4, hi ? 6 : 2, false);
    g.translate(0, -0.5, 0);
    // gentle curve
    const pa = g.attributes.position;
    for (let i = 0; i < pa.count; i++) { const y = pa.getY(i); pa.setX(i, pa.getX(i) + y * y * 0.18); }
  } else {
    g = new THREE.SphereGeometry(0.5, hi ? 9 : 5, hi ? 7 : 4);
    g.translate(0, -0.5, 0);
    if (kind==='banana') {
      const a=g.attributes.position;
      for (let i=0;i<a.count;i++) {
        const t=-a.getY(i);
        a.setX(i,a.getX(i)+.68*(t*t-t));
      }
    }
  }
  if (kind !== 'round') g.computeVertexNormals();
  g = g.toNonIndexed();
  TEMPLATES[key] = g;
  return g;
}
function buildFruit(sk, p, detail, ctx) {
  const fr = p.fruit;
  const out = { tris: 0, count: 0, geometry: null };
  const none = () => { if (!ctx.countOnly) out.geometry = new THREE.BufferGeometry(); return out; };
  const hanging = hasHangingFruit(p.name);
  if (!fr || !p.showFruit || (!hanging && detail.quality < 0.2) || ctx.season === 'winter') return none();
  const rng = makeRng(hashSeed('fruit', ctx.seed));
  const sites = [];
  if (fr.layout === 'bunch') {
    // banana: one hanging bunch of upturned fingers in "hands", plus the purple bud
    const top = sk.count - 1;
    const az = rng.next() * Math.PI * 2;
    const bx = sk.pos[top * 3] + Math.cos(az) * 0.45, by = sk.pos[top * 3 + 1] - 0.5, bz = sk.pos[top * 3 + 2] + Math.sin(az) * 0.45;
    const hands = fr.hands || 6;
    for (let h = 0; h < hands; h++)
      for (let k = 0; k < 9; k++) {
        // Stagger successive hands by half a finger. Rotate the local
        // downward axis out from the rachis, then curl the tip upward.
        const a = (k + h*.5) * TAU/9;
        const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0,-a,2.26,'YXZ'));
        sites.push([bx + Math.cos(a) * .073, by - h * .145, bz + Math.sin(a) * .073, top, q]);
      }
    sites.push([bx, by - hands * .145 - .13, bz, top, new THREE.Quaternion(), fr.budColor || '#5a1e3a', 2.6]);
  } else if (fr.layout === 'trunk') {
    // jackfruit: cauliflory — big fruit straight on the trunk and main limbs
    for (let i = 1; i < sk.count; i++) {
      const y = sk.pos[i * 3 + 1];
      if (sk.order[i] > 1 || sk.radius[i] < 0.06 || y < 1.0 || y > sk.height * 0.75) continue;
      if (rng.next() > fr.chance) continue;
      const a = rng.next() * Math.PI * 2, r = sk.radius[i] * 1.05 + fr.size * 0.35;
      sites.push([sk.pos[i * 3] + Math.cos(a) * r, y - 0.05, sk.pos[i * 3 + 2] + Math.sin(a) * r, i]);
    }
  } else if (p.form === 'palm') {
    const top = sk.count - 1;
    const n = Math.round(fr.cluster * (fr.chance ?? 1));
    for (let i = 0; i < n; i++) {
      const a = rng.next() * Math.PI * 2, r = sk.radius[top] * 1.4 + rng.next() * 0.15;
      sites.push([sk.pos[top * 3] + Math.cos(a) * r, sk.pos[top * 3 + 1] - 0.25 - rng.next() * 0.5, sk.pos[top * 3 + 2] + Math.sin(a) * r, top]);
    }
  } else {
    for (let i = 1; i < sk.count; i++) {
      if (sk.seasons - sk.birth[i] >= Math.max(2, p.leaf.leafAge)) continue;
      if (sk.light[i] < 0.3 || !sk.hasBud[i]) continue;
      if (rng.next() > fr.chance) continue;
      const n = 1 + Math.floor(rng.next() * fr.cluster);
      const anc = ctx.anchorOf ? ctx.anchorOf(i) : null;
      for (let k = 0; k < n; k++) {
        const ox = rng.signed() * fr.size, oy = -fr.hang * (0.5 + rng.next()), oz = rng.signed() * fr.size;
        if (anc) sites.push([anc.x + anc.dir[0] * (anc.r + fr.size) + ox, anc.y + oy, anc.z + anc.dir[2] * (anc.r + fr.size) + oz, i, null, null, null, anc]);
        else sites.push([sk.pos[i * 3] + ox, sk.pos[i * 3 + 1] + oy, sk.pos[i * 3 + 2] + oz, i]);
      }
    }
  }
  if (ctx.fruit) for (const site of sites) ctx.fruit[site[3]]++;
  if (hanging) return hangingFruit(sk,p,detail.quality,ctx,sites);
  const bunch = fr.layout==='bunch';
  const tpl = template(bunch ? 'banana' : fr.shape === 'pod' ? 'pod' : 'round', detail.quality > .6);
  const tp = tpl.attributes.position, tn = tpl.attributes.normal;
  out.count = sites.length;
  out.tris = sites.length * (tp.count / 3);
  out.stalkTris = 8*(sites.length+(bunch ? 1 : 0));
  if (ctx.countOnly) return out;
  const pos = [], nrm = [], col = [], wind = [], uv = [];
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), v = new THREE.Vector3(), n = new THREE.Vector3();
  const nm = new THREE.Matrix3();
  out.targets=[];
  const place=fruitSpacing(fr.size);
  const anchor=new THREE.Vector3(), attachment=new THREE.Vector3();
  const axis=bunch ? sites[sites.length-1] : null;
  const c1 = new THREE.Color(fr.color), c2 = new THREE.Color(fr.color2 || fr.color), c = new THREE.Color();
  for (const [x, y, z, node, quat, colOver, sizeMul, anc] of sites) {
    const s = fr.size * (0.8 + rng.next() * 0.4) * (sizeMul || 1);
    if (quat) { if (colOver) sc.set(s * 0.8, s * 1.3, s * 0.8); else sc.set(s * .87, s * (fr.length || 6), s * .84); q.copy(quat); }
    else if (fr.shape === 'pod') { sc.set(s * 0.45, s * (fr.length || 6), s * 0.45); q.setFromAxisAngle(new THREE.Vector3(rng.signed(), 0, rng.signed()).normalize(), rng.signed() * 0.25); }
    else if (fr.shape === 'ovoid') { sc.set(s * 0.8, s * 1.25, s * 0.85); q.setFromAxisAngle(new THREE.Vector3(1, 0, 0), rng.signed() * 0.5); }
    else { sc.set(s, s, s); q.identity(); }
    m.compose(new THREE.Vector3(x, y + fr.hang * 0.3, z), q, sc);
    nm.getNormalMatrix(m);
    c.copy(c1).lerp(c2, rng.next());
    if (colOver) c.set(colOver);
    const ch = anc ? anc.ch : ctx.chainOf ? ctx.chainOf[node] : 0;
    const bend = ctx.bendAt && ch >= 0 ? ctx.bendAt(ch, anc ? (ctx.chainLen[ch] * anc.along) / ctx.chains[ch].ids.length : ctx.chainLen[ch]) + 0.15 : 0.2;
    const ph = ctx.chainPhase ? ctx.chainPhase[ch] || 0 : 0;
    const first=pos.length/3;
    for (let i = 0; i < tp.count; i++) {
      v.fromBufferAttribute(tp, i).applyMatrix4(m);
      n.fromBufferAttribute(tn, i).applyMatrix3(nm).normalize();
      pos.push(v.x, v.y, v.z); nrm.push(n.x, n.y, n.z); col.push(c.r, c.g, c.b); uv.push(0, 0);
      wind.push(bend, ph, -1, 0);
    }
    anchor.fromArray(sk.pos,3*node);
    if (anc) anchor.set(anc.x,anc.y,anc.z);
    attachment.set(0,-.06,0).applyMatrix4(m);
    let radius=Math.max(.00065,Math.min(.012,s*.052));
    if (bunch) {
      if (colOver) {
        const joint=new THREE.Vector3(axis[0],sites[0][1],axis[2]);
        ctx.stalk(anchor,joint,.021,bend-.15,ph);
        anchor.copy(joint);
        radius=.017;
      } else anchor.set(axis[0],y,axis[2]);
    } else {
      const shift=place(pos,first,anchor);
      attachment.add(shift);
      const center=new THREE.Vector3(0,-.5,0).applyMatrix4(m).add(shift);
      out.targets.push({center,length:sc.y,palm:p.form==='palm' ? anchor.clone() : null});
    }
    ctx.stalk(anchor,attachment,radius,bend-.15,ph,bunch);
    if (colOver) {
      const center=new THREE.Vector3(axis[0],(sites[0][1]+axis[1])*.5,axis[2]);
      out.targets.push({center,length:sites[0][1]-axis[1],palm:new THREE.Vector3().fromArray(sk.pos,3*node)});
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('wind', new THREE.Float32BufferAttribute(wind, 4));
  g.computeBoundingSphere();
  out.geometry = g;
  return out;
}

// Find the quality whose triangle count is closest to (≤) a target.
export function qualityForTarget(sk, p, target, opts = {}) {
  const full = meshTree(sk, p, detailFromQuality(1), { ...opts, countOnly: true }).tris;
  if (target >= full) return { q: 1, tris: full };
  let lo = 0, hi = 1, best = { q: 0, tris: meshTree(sk, p, detailFromQuality(0), { ...opts, countOnly: true }).tris };
  for (let it = 0; it < 12; it++) {
    const mid = (lo + hi) / 2;
    const t = meshTree(sk, p, detailFromQuality(mid), { ...opts, countOnly: true }).tris;
    if (t <= target) { best = { q: mid, tris: t }; lo = mid; } else hi = mid;
  }
  return best;
}
