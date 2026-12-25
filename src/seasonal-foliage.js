import * as T from 'three';
import { hashSeed, makeRng } from './rng.js';
import { foliage } from './forest-floor.js';

export const seasons = ['spring','summer','autumn','winter'];
// Artistic seasonal groups. Tropical dry-season timing varies by region.
const deciduous = new Set('oak birch poplar willow maple beech cherry kapok teak palash semal shisham amaltas jacaranda badam gulmohar arjuna bael amla mahua sal rubber'.split(' '));
const springFlowers = { neem:'#fff9da', mango:'#f3da99', guava:'#fffef0', coffee:'#ffffff', litchi:'#eedfb4', jamun:'#fff4c4', tamarind:'#f7dc91' };
const neemFruit = {color:'#a4af39',color2:'#deba45',size:.016,shape:'ovoid',chance:.055,cluster:4,hang:.07};

export function appearance(base, settings) {
  const {season='summer',fruit=true,flowers} = settings;
  const leaf = {...base.leaf};
  const p = {...base,leaf};
  const sheds = deciduous.has(p.name);
  const broad = leaf.type==='broad' && !p.form;
  const bare = sheds && season==='winter';
  const fall = broad && season==='autumn';
  const bloom = leaf.flowers || leaf.blossom || springFlowers[p.name];
  const natural = season==='spring' || (season==='summer' && !!leaf.flowers);
  leaf.blossom = !bare && (flowers ?? natural) ? bloom || null : null;
  if (springFlowers[p.name]) leaf.flowerAmount = .12;
  if (p.name==='neem' && settings.fruit===true) p.fruit = neemFruit;
  p.showFruit = !!p.fruit && fruit && !bare;
  if (broad && season==='spring') {
    leaf.color = '#'+new T.Color(leaf.color).lerp(new T.Color('#a8c84a'),.35).getHexString();
    leaf.size *= .85;
  } else if (fall) {
    leaf.density *= sheds ? .57 : .90;
    leaf.color = sheds ? (['maple','badam'].includes(p.name) ? '#d76627' : '#d29a3a')
      : '#'+new T.Color(leaf.color).lerp(new T.Color('#b4a041'),.17).getHexString();
  }
  return {p,canFruit:!bare && (!!base.fruit || p.name==='neem'),canBloom:!bare && !!bloom,
    meshSeason:sheds ? season : 'summer',bare,fall, sheds,
    litter:bare ? 1450 : fall ? (sheds ? 1250 : 720) : 510};
}

// A small instanced layer outside the tree and ground export groups.
export function fallingLeaves(lod, seed, sheds, size) {
  const positions = lod.leaves?.attributes.position;
  if (!positions?.count) return null;
  const rng = makeRng(hashSeed('autumn',seed));
  const count = Math.min(sheds ? 92 : 24, lod.leafCount);
  const mesh = new T.InstancedMesh(foliage(rng,false),
    new T.MeshStandardMaterial({side:T.DoubleSide,vertexColors:true,roughness:.88}),count);
  mesh.frustumCulled = false;
  const pivot = new T.Object3D();
  const palette = [0xc96022,0xe4a62c,0xa34a21,0xe8c35a,0x996231];
  const drops = Array.from({length:count},(_,i)=>{
    mesh.setColorAt(i,new T.Color(palette[rng.int(0,palette.length-1)]));
    const start = new T.Vector3().fromBufferAttribute(positions,rng.int(0,positions.count-1));
    return {start,phase:rng.range(0,Math.PI*2),progress:rng.next(),speed:rng.range(.7,1.5),
      length:T.MathUtils.clamp(size*1.45,.09,.28)*rng.range(.8,1.3)};
  });
  function advance(dt,wind) {
    for (const [i,d] of drops.entries()) {
      const {start,phase,speed,length} = d;
      d.progress = (d.progress+dt*speed/Math.max(1,start.y))%1;
      const t = d.progress, distance = start.y*t, a = distance*3+phase;
      pivot.position.set(start.x+.22*(Math.sin(a)-Math.sin(phase))+distance*(wind ? .32 : .035),
        start.y-distance+.04*Math.sin(distance*6),start.z+.16*(Math.cos(a)-Math.cos(phase)));
      pivot.rotation.set(.6*Math.sin(a),a*.7,.85*Math.cos(a*1.2));
      pivot.scale.setScalar(length*Math.min(1,t*24,(1-t)*36));
      pivot.updateMatrix();
      mesh.setMatrixAt(i,pivot.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  }
  advance(0,false);
  return {mesh,advance,dispose(){mesh.removeFromParent();mesh.dispose();mesh.geometry.dispose();mesh.material.dispose();}};
}
