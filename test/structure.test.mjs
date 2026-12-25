import assert from 'node:assert/strict';
import test from 'node:test';
import { growTree, seasonsForAge } from '../src/growth.js';
import { speciesDefaults } from '../src/species.js';

// Broad silhouette bounds for the review seed and independent variations.
// Measure shoots directly, before mesh simplification and card placement.
const seeds = [1234, 1, 82];

function litShoots(p, sk) {
  const heights = [];
  for (let i = 1; i < sk.count; i++) {
    if (sk.seasons - sk.birth[i] < p.leaf.leafAge && sk.light[i] >= p.leaf.lightNeed)
      heights.push(sk.pos[3 * i + 1] / sk.height);
  }
  return heights;
}

test('bamboo emerges from separate bases with upright lower canes', () => {
  const p = speciesDefaults('bamboo');
  for (const seed of seeds) {
    const sk = growTree(p, 12, seed);
    const bases = new Set();
    for (let i = 1; i < sk.count; i++) {
      const y = sk.pos[3 * i + 1];
      if (sk.parent[i] === 0) {
        assert.ok(y < 0);
        bases.add([sk.pos[3 * i], sk.pos[3 * i + 2]].join(','));
      } else if (sk.order[i] === 1 && y < sk.height / 4) {
        assert.ok(sk.dir[3 * i + 1] > 0.97);
      }
    }
    assert.equal(bases.size, Math.round(p.culms * 0.95));
    assert.ok(sk.extent * 2 < sk.height);
  }
});

test('managed shrubs retain compact tea tables and leafy coffee side branches', () => {
  for (const key of ['tea', 'coffee']) {
    const p = speciesDefaults(key);
    assert.equal(seasonsForAge(p, 100), seasonsForAge(p, 12));
    for (const seed of seeds) {
      const sk = growTree(p, 12, seed);
      const shoots = litShoots(p, sk);
      assert.ok(shoots.length > 200);
      if (key === 'tea') {
        assert.ok(sk.height <= p.pruneHeight * 1.05 + 1e-6 && sk.extent * 2 > sk.height);
        assert.ok(shoots.filter(y => y > 0.75).length > shoots.length * 0.7);
      } else {
        assert.ok(sk.height < 3 && shoots.filter(y => y < 0.6).length > 100);
      }
    }
  }
});

test('teak and poplar keep substantial stems and leafy shoots below the crown tips', () => {
  for (const key of ['teak', 'poplar']) {
    const p = speciesDefaults(key);
    for (const seed of seeds) {
      const sk = growTree(p, 45, seed);
      assert.ok(sk.height / (sk.radius[0] * 2) < 55);
      assert.ok(litShoots(p, sk).filter(y => y < 0.72).length > 200);
      if (key === 'poplar') assert.ok(sk.extent * 2 < 0.6 * sk.height);
    }
  }
});
