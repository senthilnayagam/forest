import test from 'node:test';
import assert from 'node:assert/strict';
import { addFlowers } from '../src/flowers.js';
import { appearance, fallingLeaves, seasons } from '../src/seasonal-foliage.js';
import { speciesDefaults, SPECIES_LIST } from '../src/species.js';
import { growTree } from '../src/growth.js';
import { meshTree, detailFromQuality } from '../src/mesher.js';

function sample(name) {
  const base = speciesDefaults(name);
  base.showLeaves = true;
  const seed = 1234;
  const sk = growTree(structuredClone(base),30,seed);
  return settings => {
    const {p,meshSeason} = appearance(base,settings);
    const lod=meshTree(sk,p,detailFromQuality(1),{season:meshSeason,seed,foldLeaves:true});
    addFlowers(lod,p,seed);
    return lod;
  };
}

test('season changes preserve the source preset across the species library',()=>{
  for (const name of SPECIES_LIST) {
    const base = speciesDefaults(name);
    for (const season of seasons) {
      const {p,fall,bare} = appearance(base,{season});
      if (fall) assert.equal(season,'autumn');
      if (bare) assert.equal(season,'winter');
      assert.ok(p.leaf.density>0);
    }
    assert.deepEqual(base,speciesDefaults(name));
  }
  assert.equal(appearance(speciesDefaults('cherry'),{season:'spring'}).p.leaf.blossom,'#f7c6d6');
  assert.equal(appearance(speciesDefaults('pine'),{season:'autumn'}).fall,false);
});

test('maple changes colour, sheds leaves in autumn and has bare winter branches',()=>{
  const maple = sample('maple');
  const base = speciesDefaults('maple');
  const summer = maple({season:'summer'}), autumn = maple({season:'autumn'});
  assert.ok(autumn.leafCount>0 && autumn.leafCount<summer.leafCount);
  assert.equal(maple({season:'winter'}).leafCount,0);
  assert.ok(sample('banyan')({season:'winter'}).leafCount>0);
  for (const season of ['spring','autumn'])
    assert.notEqual(appearance(base,{season}).p.leaf.color,base.leaf.color);
  const layer = fallingLeaves(autumn,1234,true,base.leaf.size);
  const before = layer.mesh.instanceMatrix.array.slice();
  layer.advance(.05,false);
  assert.notDeepEqual(layer.mesh.instanceMatrix.array,before);
  assert.ok(layer.mesh.instanceMatrix.array.every(Number.isFinite));
  layer.dispose();
});

test('fruit and blossom controls change the corresponding meshes independently',()=>{
  const tree = sample('gulmohar');
  const normal = tree({season:'summer'});
  const noFruit = tree({fruit:false}), noFlowers = tree({flowers:false});
  assert.ok(normal.fruitCount>0);
  assert.equal(noFruit.fruitCount,0);
  assert.equal(normal.fruitCount,noFlowers.fruitCount);
  assert.deepEqual(normal.leaves.attributes.uv.array,noFruit.leaves.attributes.uv.array);
  assert.deepEqual(normal.leaves.attributes.uv.array,noFlowers.leaves.attributes.uv.array);
  assert.ok(normal.flowers && noFruit.flowers);
  assert.equal(noFlowers.flowers,undefined);
});
