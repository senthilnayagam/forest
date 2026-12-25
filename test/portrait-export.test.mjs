import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { createForestFloor } from '../src/forest-floor.js';
import { staticModel } from '../src/portrait-export.js';

test('Lab export keeps detail while isolating the live materials, colours and wind', () => {
  const tree = new T.Group();
  for (const name of ['bark','leaves','fruit','cinematic_leaves']) {
    const geo = new T.PlaneGeometry();
    geo.setAttribute('wind', new T.BufferAttribute(new Float32Array(16),4));
    geo.setAttribute('color', new T.BufferAttribute(new Float32Array(12).fill(1.4),3));
    const mesh = new T.Mesh(geo, new T.MeshStandardMaterial({alphaTest:.48,side:T.DoubleSide}));
    mesh.name = name;
    tree.add(mesh);
  }
  const model = staticModel(tree,null,'sample');
  assert.deepEqual(model.children.map(m=>m.name),tree.children.map(m=>m.name));
  for (const mesh of model.children) {
    const live = tree.getObjectByName(mesh.name);
    assert.notEqual(mesh.material,live.material);
    assert.equal(mesh.material.alphaTest,.48);
    assert.equal(mesh.material.side,T.DoubleSide);
    assert.equal(mesh.geometry.attributes.wind,undefined);
    assert.ok(live.geometry.attributes.wind);
    assert.equal(mesh.geometry.attributes.color.getX(0),1);
    assert.ok(live.geometry.attributes.color.getX(0)>1);
  }
});

test('ground export bakes the hidden scatter and leaves the distant hills behind', () => {
  const floor = createForestFloor({height:12,radius:7,species:'neem',seed:1234});
  floor.visible = false;
  const model = staticModel(new T.Group(),floor,'ground');
  assert.ok(model.getObjectByName('Surface_roots'));
  const bounds = new T.Box3().setFromObject(model.getObjectByName('Soil'));
  assert.ok(bounds.max.x < 50 && bounds.min.x > -50);
  for (const source of floor.children.filter(m=>m.isInstancedMesh)) {
    const mesh = model.getObjectByName(source.name.replaceAll(' ','_'));
    assert.ok(!mesh.isInstancedMesh);
    const {position,color} = mesh.geometry.attributes;
    assert.equal(position.count,source.geometry.attributes.position.count*source.count);
    assert.equal(color.count,position.count);
    assert.ok(color.array.every(v=>v>=0 && v<=1));
    const matrix = new T.Matrix4();
    source.getMatrixAt(0,matrix);
    const expected = new T.Vector3().fromBufferAttribute(source.geometry.attributes.position,0).applyMatrix4(matrix);
    assert.ok(expected.distanceTo(new T.Vector3().fromBufferAttribute(position,0))<1e-5);
  }
  assert.equal(floor.visible,false);
  floor.dispose();
});
