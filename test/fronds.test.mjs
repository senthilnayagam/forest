import test from 'node:test';
import assert from 'node:assert/strict';
import { tree } from './helpers.mjs';
import { meshTree, detailFromQuality } from '../src/mesher.js';

test('frond and fan meshes match their triangle estimates at each tessellation', () => {
  for (const name of ['coconut', 'banana', 'date', 'palm', 'areca', 'fern', 'papaya', 'palmyra']) {
    const { sk, p } = tree(name);
    for (const q of [0, 0.4, 1]) {
      const detail = detailFromQuality(q);
      const { leaves } = meshTree(sk, p, detail, { seed: 1234 });
      const estimate = meshTree(sk, p, detail, { seed: 1234, countOnly: true });
      assert.equal(leaves.index.count, estimate.leafTris * 3, name);
      for (const attr of Object.values(leaves.attributes)) {
        assert.ok(attr.array.every(Number.isFinite), name);
        assert.equal(attr.count, leaves.attributes.position.count, name);
      }
      assert.ok(leaves.index.array.every(i => i < leaves.attributes.position.count), name);
    }
  }
});

test('mature crowns have raised young leaves and hanging older leaves', () => {
  for (const name of ['coconut', 'banana', 'date', 'palm', 'areca', 'papaya', 'palmyra']) {
    const { sk, p } = tree(name);
    for (const seed of [1, 1234, 42]) {
      const { leaves } = meshTree(sk, p, detailFromQuality(1), { seed });
      leaves.computeBoundingBox();
      const { min, max } = leaves.boundingBox;
      assert.ok(max.y > sk.height + p.leaf.size * 0.4, name);
      assert.ok(min.y < sk.height - p.leaf.size * 0.15, name);
    }
  }
});
