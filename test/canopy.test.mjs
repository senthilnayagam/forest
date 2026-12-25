import test from 'node:test';
import assert from 'node:assert/strict';
import { tree } from './helpers.mjs';
import { detailFromQuality, meshTree } from '../src/mesher.js';

test('older shoots fill shaded crowns without bypassing foliage controls', () => {
  for (const key of ['neem', 'jamun', 'birch', 'mango']) {
    const { sk, p } = tree(key);
    const count = (leaf, season = 'summer') =>
      meshTree(sk, { ...p, leaf }, detailFromQuality(1), { countOnly: true, seed: 1, season }).leafTris;
    assert.ok(count(p.leaf) > count({ ...p.leaf, leafAge: p.leaf.fullSprayAge }), key);
    assert.equal(count(p.leaf, 'winter'), 0);
    assert.equal(count({ ...p.leaf, density: 0 }), 0);
  }
});

test('leaf budget matches emitted cards and retained stems stay put during thinning', () => {
  const { sk, p } = tree('neem');
  const stems = (keep) => {
    const detail = { ...detailFromQuality(1), leafKeep: keep };
    const estimate = meshTree(sk, p, detail, { countOnly: true, seed: 1 });
    const { leaves } = meshTree(sk, p, detail, { seed: 1 });
    assert.equal(estimate.leafTris * 3, leaves.index.count);
    const a = leaves.attributes.position.array;
    const keys = new Set();
    for (let i = 0; i < a.length; i += 12)
      keys.add([0, 1, 2].map(j => Math.round((a[i+j] + a[i+j+3]) * 500)).join(','));
    return keys;
  };
  const full = stems(1), partial = stems(0.35);
  assert.ok(partial.size > 0 && partial.size < full.size);
  // Float32 vertex rounding at millimetre cell boundaries can change a key.
  assert.ok([...partial].filter(k => full.has(k)).length > partial.size * 0.99);
});

test('banyan supporting roots use distinct attachments and never sprout leaves', () => {
  const { sk, p } = tree('banyan');
  const parents = Array.from(sk.parent.slice(sk.rootStart)).filter(i => i < sk.rootStart);
  assert.ok(parents.length > 0);
  assert.equal(new Set(parents).size, parents.length);
  const detail = detailFromQuality(1);
  const opts = { countOnly: true };
  const leafy = { ...p, leaf: { ...p.leaf, leafAge: sk.seasons + 1, lightNeed: 0 } };
  const count = meshTree(sk, leafy, detail, opts).leafTris;
  const light = sk.light.slice();
  light.fill(-1, sk.rootStart);
  assert.equal(meshTree({ ...sk, light }, leafy, detail, opts).leafTris, count);
});
