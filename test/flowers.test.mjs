import test from 'node:test';
import assert from 'node:assert/strict';
import { PerspectiveCamera, Vector3, Triangle } from 'three';
import { addFlowers, flowerView } from '../src/flowers.js';
import { intersections } from './flower-intersections.mjs';
import { cinematicLeaves } from '../src/cinematic-leaves.js';
import { appearance } from '../src/seasonal-foliage.js';
import { speciesDefaults, sp } from '../src/species.js';
import { SHRUBS } from '../src/plants.js';
import { growTree } from '../src/growth.js';
import { meshTree, detailFromQuality, qualityForTarget } from '../src/mesher.js';

const names = 'mango moringa guava coffee neem jamun litchi tamarind amaltas gulmohar frangipani cherry hibiscus jasmine bougainvillea oleander lantana kadam babool raintree semal palash pungam copperpod jacaranda saraca rhododendron';
for (const name of names.split(' ')) test(name+' has attached spring flowers and a macro view',()=>{
  const shrub = SHRUBS[name];
  const base = shrub ? sp(name,shrub.label,shrub.over) : speciesDefaults(name);
  base.showLeaves = true;
  const seed = shrub ? 3 : 1234;
  const {p,meshSeason} = appearance(base,{season:'spring'});
  const sk = growTree(structuredClone(base),shrub?.age ?? 30,seed);
  const lod = meshTree(sk,p,detailFromQuality(1),{season:meshSeason,seed,foldLeaves:!shrub});
  const {tris,fruitCount} = lod;
  const budget = shrub ? 18000 : 100000;
  const off = appearance(base,{season:'spring',flowers:false});
  addFlowers(lod,off.p,seed,budget);
  assert.equal(lod.flowers,undefined);
  addFlowers(lod,p,seed,budget);
  assert.ok(lod.flowerTargets?.length);
  assert.equal(lod.fruitCount,fruitCount);
  assert.equal(lod.tris,tris+lod.flowers.index.count/3);
  assert.ok(lod.tris-tris<=budget);
  const attr = lod.flowers.attributes;
  for (const a of Object.values(attr)) {
    assert.equal(a.count,attr.position.count);
    assert.ok(a.array.every(Number.isFinite));
  }
  const stem = new Vector3().fromBufferAttribute(attr.position,0);
  assert.ok(stem.distanceTo(lod.flowerTargets[0].root)<.004);
  const shot = flowerView(lod,p,new Vector3(1,1,0).normalize(),new PerspectiveCamera(37,1,.02,100));
  assert.ok(shot.distance>.02 && Math.abs(shot.direction.length()-1)<1e-6);
  const eye=shot.center.clone().addScaledVector(shot.direction,shot.distance);
  const overlay=shrub ? null : cinematicLeaves(lod,p,seed,eye);
  const {petals,...crossings}=intersections({...lod,cinematic:overlay?.geometry});
  overlay?.dispose();
  if (!['kadam','babool','raintree','litchi'].includes(name)) assert.ok(petals>0);
  assert.deepEqual(crossings,{pairs:0,branches:0,leaves:0,fruit:0,cinematic:0,supports:0});
});

test('garden hibiscus petals stay in separate sectors clear of every leaf card',()=>{
  const {label,over,age} = SHRUBS.hibiscus;
  const p=sp('hibiscus',label,over);
  p.showLeaves=true;
  const opts={seed:3,season:'summer'};
  const sk=growTree(p,age,opts.seed);
  const {q}=qualityForTarget(sk,p,40000,opts);
  const lod=meshTree(sk,p,detailFromQuality(q),opts);
  p.leaf.blossom=p.leaf.flowers;
  const blooming=meshTree(sk,p,detailFromQuality(q),opts);
  assert.deepEqual(blooming.leaves.attributes.uv.array,lod.leaves.attributes.uv.array);
  addFlowers(blooming,p,opts.seed,26000);
  const {flowers,flowerTargets,leaves}=blooming;
  assert.ok(flowerTargets.length>=5);
  const tri=new Triangle(), nearest=new Vector3();
  const point=i=>new Vector3().fromBufferAttribute(flowers.attributes.position,i);
  const stride=flowers.attributes.position.count/flowerTargets.length;
  for (const [n,{center}] of flowerTargets.entries()) {
    for(let i=0;i<leaves.index.count;i+=3) {
      tri.setFromAttributeAndIndices(leaves.attributes.position,...leaves.index.array.subarray(i,i+3));
      assert.ok(tri.closestPointToPoint(center,nearest).distanceTo(center)>.117);
    }
    for (const other of flowerTargets.slice(n+1)) assert.ok(center.distanceTo(other.center)>.235);

    // Three stalk tubes precede the throat. Its two poles give the flower axis.
    const throat=n*stride+3*10;
    const axis=point(throat+1).sub(point(throat)).normalize();
    const first=throat+14, rows=8, cols=21;
    for (let k=0;k<5;k++) {
      const start=first+k*rows*cols;
      const mid=point(start+10).sub(center).projectOnPlane(axis);
      for(let i=start;i<start+rows*cols;i++) {
        const v=point(i).sub(center);
        assert.ok(v.length()<.085);
        assert.ok(v.projectOnPlane(axis).angleTo(mid)<Math.PI/5);
      }
    }
  }
});
