// Mesh regression tests:
//   - LOD0 (full detail) is unchanged unless the golden hashes are updated
//   - LOD1–3 stay under their triangle targets
//   - at every LOD, each leaf card's stem sits on bark (nothing floats)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { SPECIES_LIST, LOD_TARGETS, lod, tree, meshHash, leafStemDistances, pick } from './helpers.mjs';

// one golden file per CPU architecture (see update-golden.mjs)
const goldenUrl = new URL(`./golden/lod0-${process.arch}.json`, import.meta.url);
const golden = fs.existsSync(goldenUrl) ? JSON.parse(fs.readFileSync(goldenUrl, 'utf8')) : null;

test('LOD0 meshes match the golden hashes', { skip: golden ? false : `no golden hashes for ${process.arch}; run npm run test:golden` }, () => {
  const changed = [], missing = [];
  for (const n of SPECIES_LIST) {
    if (!golden.hashes[n]) { missing.push(n); continue; }
    if (meshHash(lod(n, 0)) !== golden.hashes[n]) changed.push(n);
  }
  assert.deepEqual(missing, [], `no golden hash for ${missing.join(', ')}; run npm run test:golden`);
  assert.deepEqual(changed, [], `full-detail mesh changed for ${changed.join(', ')}; if intended, run npm run test:golden`);
});

test('LOD1–3 triangle counts stay within 15% over their targets', () => {
  const over = [];
  for (const n of pick())
    for (let k = 1; k < 4; k++) {
      const m = lod(n, k);
      assert.ok(m.tris > 0, `${n} LOD${k} is empty`);
      if (m.tris > LOD_TARGETS[k] * 1.15) over.push(`${n} LOD${k} ${m.tris} > ${LOD_TARGETS[k]}`);
    }
  assert.deepEqual(over, []);
});

// 0.5 m: a stem can sit off its twig by the twig radius plus the card's own
// offset; leaves floating off culled twigs used to be 2–8 m out
const MAX_GAP = 0.5;
for (let k = 0; k < 4; k++) {
  test(`LOD${k}: every leaf stem is within ${MAX_GAP} m of bark`, () => {
    const bad = [];
    // palms, bananas and ferns build fronds, not four-vertex leaf cards
    for (const n of pick().filter((n) => tree(n).p.form !== 'palm')) {
      const d = leafStemDistances(lod(n, k));
      const worst = d.reduce((a, b) => Math.max(a, b), 0);
      if (worst > MAX_GAP) bad.push(`${n}: ${d.filter((x) => x > MAX_GAP).length}/${d.length} cards, worst ${worst.toFixed(2)} m`);
    }
    assert.deepEqual(bad, []);
  });
}
