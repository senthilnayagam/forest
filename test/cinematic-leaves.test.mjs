import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { lod, tree } from './helpers.mjs';
import { cinematicLeaves } from '../src/cinematic-leaves.js';

test('cinematic foliage is bounded, indexed and finite on every benchmark', () => {
  for (const key of ['mango', 'banyan', 'tamarind', 'raintree', 'neem', 'bamboo', 'teak', 'coconut', 'palmyra', 'banana']) {
    const mesh = lod(key, 0);
    const { geometry, material, dispose } = cinematicLeaves(mesh, tree(key).p, 1234);
    assert.equal(material.side, THREE.DoubleSide);
    assert.ok(geometry.index.count > 0 && geometry.index.count <= 151200 * 3, key);
    const n = geometry.attributes.position.count;
    assert.ok(geometry.index.array.every(i => i < n), key);
    for (const attr of Object.values(geometry.attributes)) {
      assert.equal(attr.count, n);
      assert.ok(attr.array.every(Number.isFinite), key);
    }
    dispose();
  }
});

test('detail is deterministic, attached at the stem and independent of its source mesh', () => {
  const { p } = tree('mango');
  const mesh = lod('mango', 0);
  const original = mesh.leaves.attributes.position.array.slice();
  const a = cinematicLeaves(mesh, p, 7);
  const b = cinematicLeaves(mesh, p, 7);
  assert.deepEqual(a.geometry.attributes.position.array, b.geometry.attributes.position.array);
  assert.deepEqual(original, mesh.leaves.attributes.position.array);
  const midpoint = (attr, i) => new THREE.Vector3().fromBufferAttribute(attr, i)
    .lerp(new THREE.Vector3().fromBufferAttribute(attr, i + 1), 0.5);
  const base = midpoint(a.geometry.attributes.position, 0);
  const source = mesh.leaves.attributes.position;
  let min = Infinity;
  for (let i = 0; i < source.count; i += 4) min = Math.min(min, midpoint(source, i).distanceTo(base));
  assert.ok(min < 1e-5);
  const shader = { ...THREE.ShaderLib.standard, uniforms: {} };
  a.material.onBeforeCompile(shader);
  assert.match(shader.vertexShader, /bladeUV = uv/);
  assert.match(shader.fragmentShader, /float midrib/);
  assert.match(shader.fragmentShader, /uTransl/);
  a.dispose();
  b.dispose();
  assert.equal(cinematicLeaves(mesh, { ...p, showLeaves: false }, 1), null);
  assert.equal(cinematicLeaves({}, p, 1), null);
});
