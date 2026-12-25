// Shared helpers for the regression tests (node --test, no extra deps).
import crypto from 'node:crypto';
import { growTree } from '../src/growth.js';
import { SPECIES_LIST, speciesDefaults } from '../src/species.js';
import { meshTree, detailFromQuality, qualityForTarget } from '../src/mesher.js';

export { SPECIES_LIST };
// the CLI's LOD triangle targets
export const LOD_TARGETS = [Infinity, 30000, 9000, 2500];
export const AGE = 30, SEED = 1;

const grown = new Map();
export function tree(name) {
  if (!grown.has(name)) {
    const p = speciesDefaults(name);
    p.showLeaves = true; p.showFruit = true;
    grown.set(name, { p, sk: growTree(structuredClone(p), AGE, SEED) });
  }
  return grown.get(name);
}

export function lod(name, k) {
  const { p, sk } = tree(name);
  const t = LOD_TARGETS[k];
  const q = Number.isFinite(t) ? qualityForTarget(sk, p, t, { seed: SEED }).q : 1;
  return meshTree(sk, p, detailFromQuality(q), { seed: SEED });
}

// Hash of a mesh's geometry. Positions are quantised to 0.1 mm so the hash
// tracks real changes, not the last bit of a float.
export function meshHash(m) {
  const h = crypto.createHash('sha256');
  for (const part of ['branches', 'leaves', 'fruit']) {
    const g = m[part];
    const a = g?.attributes?.position;
    h.update(`${part}:${a ? a.count : 0}:`);
    if (!a) continue;
    const q = Int32Array.from(a.array, (x) => Math.round(x * 1e4));
    h.update(Buffer.from(q.buffer));
    if (g.index) h.update(Buffer.from(Uint32Array.from(g.index.array).buffer));
  }
  return h.digest('hex').slice(0, 16);
}

// Distance from each leaf card's stem (the midpoint of its two base
// vertices) to the bark surface. The bark is sampled at its vertices and
// every 15 cm along each triangle edge, so a long, single-segment twig
// counts as surface rather than as two rings of vertices.
export function leafStemDistances(m) {
  const V = m.branches.attributes.position.array, I = m.branches.index.array;
  const S = Array.from(V);
  for (let t = 0; t < I.length; t += 3) for (let e = 0; e < 3; e++) {
    const a = I[t + e] * 3, b = I[t + ((e + 1) % 3)] * 3;
    const L = Math.hypot(V[a] - V[b], V[a + 1] - V[b + 1], V[a + 2] - V[b + 2]), n = Math.floor(L / 0.15);
    for (let k = 1; k <= n; k++) { const f = k / (n + 1); S.push(V[a] + (V[b] - V[a]) * f, V[a + 1] + (V[b + 1] - V[a + 1]) * f, V[a + 2] + (V[b + 2] - V[a + 2]) * f); }
  }
  const cell = 0.5, grid = new Map();
  const key = (x, y, z) => `${x},${y},${z}`;
  for (let i = 0; i < S.length; i += 3) {
    const k = key(Math.floor(S[i] / cell), Math.floor(S[i + 1] / cell), Math.floor(S[i + 2] / cell));
    (grid.get(k) || grid.set(k, []).get(k)).push(i);
  }
  const near = (x, y, z) => {
    let best = Infinity;
    const cx = Math.floor(x / cell), cy = Math.floor(y / cell), cz = Math.floor(z / cell);
    for (let r = 0; r < 40 && best > (r - 1) * cell; r++)
      for (let dx = -r; dx <= r; dx++) for (let dy = -r; dy <= r; dy++) for (let dz = -r; dz <= r; dz++) {
        if (Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz)) !== r) continue;
        const l = grid.get(key(cx + dx, cy + dy, cz + dz));
        if (l) for (const i of l) best = Math.min(best, Math.hypot(S[i] - x, S[i + 1] - y, S[i + 2] - z));
      }
    return best;
  };
  const P = m.leaves.attributes.position?.array || [];
  const d = [];
  for (let v = 0; v + 11 < P.length; v += 12) d.push(near((P[v] + P[v + 3]) / 2, (P[v + 1] + P[v + 4]) / 2, (P[v + 2] + P[v + 5]) / 2));
  return d;
}

// a spread of habits: broadleaf domes, umbrella crowns, conifers, tiered,
// weeping, pinnate and bipinnate leaves, banyan roots
export const SAMPLE = ['oak', 'pine', 'willow', 'mango', 'peepal', 'tamarind', 'neem', 'gulmohar', 'kadam', 'banyan', 'raintree', 'badam', 'teak'];
export const pick = () => (process.env.FOREST_TEST_ALL ? SPECIES_LIST : SAMPLE);
