import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { woodlandTerrain, understory } from '../src/woodland.js';
import { defaults } from '../src/finish.js';
import { barkWeight } from '../src/surfaces.js';

test('woodland placement samples both rendered triangle halves in all quadrants',()=>{
  const {grid,elevation} = woodlandTerrain();
  const mesh = new T.Mesh(grid);
  const ray = new T.Raycaster(new T.Vector3(),new T.Vector3(0,-1,0));
  for (const [x,z] of [[-46.2,18.68],[39.1,-17.88],[-249.9,-.65],[8.83,35.7],[0,0]]) {
    ray.ray.origin.set(x,10,z);
    const hit = ray.intersectObject(mesh)[0];
    assert.ok(Math.abs(hit.point.y-elevation(x,z))<1e-5);
  }
  assert.equal(Math.abs(elevation(0,0)),0);
  const grass = understory(elevation,new T.Vector3(31,0,-31),false);
  const m = new T.Matrix4();
  for(let i=0;i<grass.count;i+=23) {
    grass.getMatrixAt(i,m);
    const [x,y,z] = m.elements.slice(12,15);
    assert.ok(Math.abs(y+.014-elevation(x,z))<1e-5);
  }
});

test('coarse pointer defaults and species without woody fissures',()=>{
  const fx = defaults(true);
  assert.equal(fx.quality,'Low');
  for (const feature of ['cascades','ao','rays','bloom','grade','hdri']) assert.equal(fx[feature],false);
  for (const form of ['palm','bamboo']) assert.equal(barkWeight({form}),0);
  assert.ok(barkWeight({bark:{depth:1}})>0);
});
