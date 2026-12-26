import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { tree, lod, LOD_TARGETS, SEED } from './helpers.mjs';
import { meshTree, detailFromQuality, attachmentCounts } from '../src/mesher.js';
import { fruitView } from '../src/hanging-fruit.js';

for (const species of ['mango','moringa']) {
  test(species+' has connected stalks, finite surfaces and stable fruit loads',()=>{
    const {p,sk} = tree(species);
    const full = lod(species,0);
    const {position,normal,color,wind,uv} = full.fruit.attributes;
    const counts = attachmentCounts(sk,p,SEED,'summer');
    assert.equal(full.fruitCount,counts.fruit.reduce((a,b)=>a+b,0));
    assert.equal(full.fruitTargets.length,full.fruitCount);
    for (const attr of [position,normal,color,wind,uv]) {
      assert.equal(attr.count,position.count);
      assert.ok(attr.array.every(Number.isFinite));
    }
    const v = new T.Vector3();
    for (let i=0;i<normal.count;i++) assert.ok(v.fromBufferAttribute(normal,i).length()>.99);
    for (const {base,node,length} of full.fruitTargets) {
      const root = new T.Vector3().fromBufferAttribute(position,base);
      assert.ok(root.distanceTo(v.fromArray(sk.pos,3*node)) < .01);
      assert.ok(length > (species==='mango' ? .12 : .38));
      // Check the broadest fruit ring halfway between the two poles.
      const mid = base + 6*7 + 1 + 6*19;
      const diameter = v.fromBufferAttribute(position,mid)
        .distanceTo(new T.Vector3().fromBufferAttribute(position,mid+9));
      assert.ok(species==='moringa' ? diameter>.015 && diameter<.03 : diameter>.065 && diameter<.13);
    }
    const shot = fruitView(full,new T.Vector3(1,1,0).normalize(),new T.PerspectiveCamera(37,1));
    assert.ok(shot.distance>0 && shot.center.toArray().every(Number.isFinite));
  });

  test(species+' retains fruit within each LOD budget and respects visibility',()=>{
    const {p,sk} = tree(species);
    for(let k=0;k<4;k++) {
      const mesh = lod(species,k);
      assert.ok(mesh.fruitCount>0);
      assert.ok(mesh.tris<=LOD_TARGETS[k]*1.15);
      assert.equal(mesh.tris,mesh.branchTris+mesh.leafTris+mesh.fruit.index.count/3);
    }
    for (const quality of [0,.1,.25,.6,1]) {
      const d = detailFromQuality(quality);
      const visible = meshTree(sk,p,d,{seed:SEED});
      assert.equal(meshTree(sk,p,d,{seed:SEED,countOnly:true}).tris,visible.tris);
      assert.equal(meshTree(sk,{...p,showFruit:false},d,{seed:SEED}).fruitCount,0);
      assert.equal(meshTree(sk,p,d,{seed:SEED,season:'winter'}).fruitCount,0);
    }
  });
}
