import test from 'node:test';
import assert from 'node:assert/strict';
import { Box3, Triangle, Vector3 } from 'three';
import { speciesDefaults, SPECIES_LIST } from '../src/species.js';
import { appearance } from '../src/seasonal-foliage.js';
import { growTree } from '../src/growth.js';
import { meshTree, detailFromQuality, attachmentCounts } from '../src/mesher.js';
import { crosses } from './flower-intersections.mjs';

// Check the emitted mesh independently of the placement solver. Only banana
// fingers have intentionally overlapping boxes (alternating tilted hands).
function checkBodies(lod,name) {
  const {position,wind}=lod.fruit.attributes;
  const stride=position.count/lod.fruitCount;
  assert.ok(Number.isInteger(stride));
  const bodies=[], point=new Vector3();
  for(let i=0;i<lod.fruitCount;i++) {
    // Hanging fruit have an indexed stem preceding the body. At LOD0
    // there are six rings of seven stem vertices, including each seam.
    const first=i*stride+(lod.fruit.index ? 42 : 0);
    const end=(i+1)*stride;
    const box=new Box3();
    for(let j=first;j<end;j++) {
      box.expandByPoint(point.fromBufferAttribute(position,j));
      assert.equal(wind.getZ(j),-1);
    }
    assert.ok(box.getSize(point).toArray().every(d=>d>0 && Number.isFinite(d)));
    for (const prev of bodies) {
      if(!prev.box.intersectsBox(box)) continue;
      assert.equal(name,'banana',name+' has overlapping fruit bounds');
      const a=new Triangle(), b=new Triangle();
      for(let j=first;j<end;j+=3) {
        a.setFromAttributeAndIndices(position,j,j+1,j+2);
        if (!prev.box.intersectsTriangle(a)) continue;
        for(let k=prev.first;k<prev.end;k+=3) {
          b.setFromAttributeAndIndices(position,k,k+1,k+2);
          assert.ok(!crosses(a,b),'banana hands crossed');
        }
      }
    }
    bodies.push({box,first,end});
  }
}

for(const name of SPECIES_LIST) {
  const base=speciesDefaults(name);
  base.showLeaves=true;
  const {p,meshSeason:season}=appearance(base,{season:'spring',fruit:true});
  if (!p.showFruit) continue;
  test(name+' keeps its fruit load with separate bodies',()=>{
    const samples=process.env.FOREST_TEST_ALL==='1' ? [[20,17],[60,1234],[80,9876]]
      : name==='moringa' ? [[80,9876]] : [[20,17]];
    for(const [age,seed] of samples) {
      const sk=growTree(structuredClone(base),age,seed);
      const opts={seed,season,foldLeaves:true};
      const lod=meshTree(sk,p,detailFromQuality(1),opts);
      const expected=attachmentCounts(sk,p,seed,season).fruit.reduce((a,b)=>a+b,0);
      assert.ok(lod.fruitCount>0);
      assert.equal(lod.fruitCount,expected);
      assert.equal(lod.branchTris,lod.branches.index.count/3);
      checkBodies(lod,name);
    }
  });
}
