import test from 'node:test';
import assert from 'node:assert/strict';
import { bendSkeleton, poseTree, physicsOptions } from '../src/tree-physics.js';
import { attachmentCounts, detailFromQuality, meshTree } from '../src/mesher.js';
import { growTree } from '../src/growth.js';
import { SPECIES_LIST, speciesDefaults } from '../src/species.js';

const config = physicsOptions({enabled:true});
const opts = {seed:1234,season:'summer'};
function beam(points,parents) {
  return {count:points.length,pos:new Float64Array(points.flat()),dir:new Float64Array(points.length*3),
    parent:parents,radius:points.map(()=>.05),apical:points.map(()=>1)};
}
test('cantilever deflection matches distributed wood and tip load calculations',()=>{
  const sk = beam([[0,1,0],[2,1,0]],[-1,0]);
  const EI = config.stiffness*1e9*Math.PI*.05**4/4;
  const w = config.density*Math.PI*.05**2*config.gravity;
  for (const kg of [0,10]) {
    const expected = (w*2**4/8+kg*config.gravity*2**3/3)/EI;
    const posed = bendSkeleton(sk,[0,kg],config);
    assert.ok(Math.abs((1-posed.pos[4])/expected-1)<.0001);
  }
});
test('opposite limbs balance on a vertical trunk, asymmetric loads tilt it',()=>{
  const sk = beam([[0,0,0],[0,2,0],[2,2,0],[-2,2,0]],[-1,0,1,1]);
  const balanced = bendSkeleton(sk,[0,0,5,5],config);
  assert.equal(balanced.pos[3],0);
  assert.equal(balanced.pos[4],2);
  assert.ok(bendSkeleton(sk,[0,0,10,0],config).pos[3]>0);
});
test('full-detail attachment counts drive fruit, leaf and rain loads',()=>{
  const p = speciesDefaults('mango'); p.showLeaves = true;
  const sk = growTree(p,35,opts.seed);
  const lod = meshTree(sk,p,detailFromQuality(1),opts);
  const counts = attachmentCounts(sk,p,opts.seed,opts.season);
  const sum = a=>a.reduce((x,y)=>x+y,0);
  assert.equal(sum(counts.leaves),lod.leafCount);
  assert.equal(sum(counts.fruit),lod.fruitCount);
  const pose = changes=>poseTree(sk,p,opts,{...config,...changes});
  const dry = pose({});
  assert.ok(pose({rain:100}).physics.mass>dry.physics.mass);
  assert.ok(pose({leafMass:0}).physics.mass<dry.physics.mass);
  assert.ok(pose({fruitMass:0}).physics.mass<dry.physics.mass);
  assert.deepEqual(pose({}).pos,dry.pos);
  assert.equal(pose({gravity:0}),sk);
  assert.equal(pose({enabled:false}),sk);
});
test('all species keep anchored bases and finite geometry under load',()=>{
  for (const name of SPECIES_LIST) {
    const p = speciesDefaults(name); p.showLeaves=true; p.banyanColumns=true;
    const sk = growTree(p,35,opts.seed);
    const posed = poseTree(sk,p,opts,config);
    assert.deepEqual(posed.pos.slice(0,3),sk.pos.slice(0,3),name);
    assert.ok(posed.pos.every(Number.isFinite) && posed.dir.every(Number.isFinite),name);
    assert.ok(Number.isFinite(posed.physics.mass) && posed.physics.mass>=0,name);
    for (let i=sk.rootStart;i<sk.count;i++) if (sk.pos[3*i+1]<=0)
      assert.deepEqual(posed.pos.slice(3*i,3*i+3),sk.pos.slice(3*i,3*i+3),name);
  }
});

test('a grounded prop supports its fork while a hanging root follows the limb',()=>{
  const sk = beam([[0,1,0],[2,1,0],[4,1,0],[2,0,0],[4,.5,0]],[-1,0,1,1,2]);
  sk.rootStart=3;
  const posed = bendSkeleton(sk,[0,0,5,0,0],config);
  assert.equal(posed.pos[4],1);
  assert.equal(posed.pos[10],0);
  assert.ok(posed.pos[7]<1);
  assert.ok(posed.pos[13]<.5);
});

test('species material defaults respect manual overrides',()=>{
  const mango = physicsOptions({},'mango');
  assert.equal(mango.density,675);
  assert.equal(mango.stiffness,11.53);
  assert.ok(physicsOptions({},'kapok').density < mango.density);
  assert.equal(physicsOptions({stiffness:9},'mango').stiffness,9);
  assert.equal(physicsOptions({reinforcement:200}).reinforcement,100);
});

test('mature loaded branches thicken without modifying the original skeleton',()=>{
  const sk = beam([[0,1,0],[2,1,0]],[-1,0]);
  sk.birth = [0,0];
  sk.seasons = 10;
  const load = [0,1500];
  const base = bendSkeleton(sk,load,{...config,reinforcement:0});
  const grown = bendSkeleton(sk,load,{...config,reinforcement:100});
  assert.ok(grown.radius[1] > base.radius[1]);
  assert.ok(grown.radius[0] >= grown.radius[1]);
  assert.ok(grown.physics.mass > base.physics.mass);
  assert.deepEqual(sk.radius,[.05,.05]);
  sk.birth[1] = sk.seasons;
  assert.deepEqual(bendSkeleton(sk,load,config).radius,sk.radius);
});
