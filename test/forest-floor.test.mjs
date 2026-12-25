import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createForestFloor } from '../src/forest-floor.js';

const options = { height: 13, radius: 7, seed: 1234, species: 'neem', trunkRadius: 0.3 };

test('forest floor is deterministic, instanced and released on replacement', () => {
  const a = createForestFloor(options), b = createForestFloor(options);
  const c = createForestFloor({ ...options, species: 'coconut' });
  assert.ok(a.getObjectByName('Surface roots'));
  assert.equal(c.getObjectByName('Surface roots'), undefined);
  const stones = a.getObjectByName('Stones');
  assert.deepEqual(stones.instanceMatrix.array, b.getObjectByName('Stones').instanceMatrix.array);
  assert.equal(a.children.filter(obj => obj.isInstancedMesh).length, 4);
  let triangles = 0;
  const disposals = [];
  a.children.forEach(obj => {
    const geom = obj.geometry;
    assert.ok(geom.attributes.position.array.every(Number.isFinite));
    if (obj.material.bumpMap) assert.ok(geom.attributes.uv);
    if (obj.isInstancedMesh) assert.ok(obj.instanceMatrix.array.every(Number.isFinite));
    triangles += (geom.index?.count ?? geom.attributes.position.count) * (obj.count || 1) / 3;
    disposals.push(geom, obj.material);
    if (obj.isInstancedMesh) disposals.push(obj);
  });
  assert.ok(triangles < 175000);
  disposals.push(a.getObjectByName('Soil').material.map);
  let released = 0;
  disposals.forEach(item => item.addEventListener('dispose', () => released++));
  a.dispose();
  a.dispose();
  assert.equal(released, disposals.length);
  assert.equal(a.children.length, 0);
  b.dispose();
  c.dispose();
});

test('the terrain is flat at the tree base and props follow the triangle surface', () => {
  const floor = createForestFloor(options);
  const ground = floor.getObjectByName('Soil');
  const ray = new THREE.Raycaster(new THREE.Vector3(0, 5, 0), new THREE.Vector3(0, -1, 0));
  assert.ok(Math.abs(ray.intersectObject(ground)[0].point.y) < 1e-6);
  const leaf = floor.getObjectByName('Leaf litter'), m = new THREE.Matrix4();
  for (let i = 0; i < leaf.count; i += 53) {
    leaf.getMatrixAt(i, m);
    const [x, y, z] = m.elements.slice(12, 15);
    ray.ray.origin.set(x, 5, z);
    const hit = ray.intersectObject(ground)[0];
    assert.ok(Math.abs(y - hit.point.y - 0.004) < 1e-5);
  }
  floor.dispose();
});
