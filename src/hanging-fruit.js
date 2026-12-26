import { fruitSpacing } from './fruit-spacing.js';
import * as T from 'three';
import { hashSeed, makeRng } from './rng.js';

const tau = Math.PI * 2;
export const hasHangingFruit = name => name === 'moringa' || name === 'mango';

// Keep the same seed and bud selection as the growth/load model. Reduce the
// number of sites before tessellation so distant fruit fits the tree budget.
export function hangingFruit(sk, p, quality, ctx, sites) {
  const pod = p.name === 'moringa';
  const fr = p.fruit;
  const [sides, rows, stemSides, stemRows, limit] =
    quality > .8 ? [18, 15, 6, 5, Infinity] :
    quality > .5 ? [9, 7, 4, 2, 64] :
    quality > .22 ? [6, 4, 3, 1, 36] :
    quality > .08 ? [4, 2, 3, 1, 18] : [3, 2, 3, 1, 6];
  const count = Math.min(limit, sites.length);
  // Each body has two poles and rows-1 intermediate rings.
  const tris = count * 2 * (sides*(rows-1) + stemSides*stemRows);
  if (ctx.countOnly) return {count,tris};
  const geometry = new T.BufferGeometry();
  if (!count) return {geometry,count,tris};

  const pos = [], colors = [], uv = [], wind = [], index = [], seams = [];
  const green = new T.Color(fr.color), ripe = new T.Color(fr.color2);
  const blush = new T.Color(0xcb5022), stem = new T.Color(pod ? 0x819339 : 0x807439);
  const color = new T.Color();
  const targets = [];
  const place = fruitSpacing(fr.size);
  const ranked = sites.map((site,i)=>{
    const node = site[3];
    const rank = sk.light[node] + .45*(hashSeed(ctx.seed,i,'pick')%1009)/1009;
    return {site,i,rank};
  });
  if (count<sites.length) ranked.sort((a,b)=>b.rank-a.rank);

  for (const {site,i} of ranked.slice(0,count)) {
    const node = site[3], anchor = site[8];
    const rng = makeRng(hashSeed(ctx.seed,node,i,'skin'));
    const ch = anchor ? anchor.ch : ctx.chainOf[node];
    const along = anchor ? anchor.along : ctx.posAlong[node]+1;
    let bend = ctx.bendAt(ch,ctx.chainLen[ch]*along/ctx.chains[ch].ids.length);
    const phase = ctx.chainPhase[ch];
    const root = new T.Vector3().fromArray(sk.pos,3*node);
    if (anchor) root.set(anchor.x,anchor.y,anchor.z);
    // Project onto the retained branch polyline, including decimated LODs.
    const path = !anchor?.stub && ctx.fruitPaths[ch];
    if (path) {
      let best = Infinity;
      const original = root.clone();
      const a = new T.Vector3(), axis = new T.Vector3(), delta = new T.Vector3();
      for (let k=1;k<path.pts.length;k++) {
        a.fromArray(path.pts[k-1]);
        axis.fromArray(path.pts[k]).sub(a);
        const u = T.MathUtils.clamp(delta.subVectors(original,a).dot(axis)/Math.max(1e-10,axis.lengthSq()),0,1);
        a.addScaledVector(axis,u);
        const distance = a.distanceToSquared(original);
        if (distance<best) {
          best = distance;
          bend = T.MathUtils.lerp(path.bends[k-1],path.bends[k],u);
          root.copy(a);
        }
      }
    }
    const pair = sites[i-1]?.[3]===node ? 1 : sites[i+1]?.[3]===node ? -1 : 0;
    const heading = Math.atan2(root.z,root.x) + pair*.62 + rng.signed()*.28;
    const dx = Math.cos(heading), dz = Math.sin(heading);
    const size = fr.size*rng.range(.88,1.15);
    const length = size*(pod ? fr.length : 1.52);
    const drop = fr.hang*rng.range(.86,1.42);
    const reach = pod ? rng.range(.12,.24) : rng.range(.18,.32);
    const maturity = rng.next();
    const yaw = pod ? heading : heading + 1.06 + .48*Math.sin(i*17);
    const ux = Math.cos(yaw), uz = Math.sin(yaw);
    const twist = rng.range(-.35,.35);
    const curve = rng.signed()*(pod ? .055 : .012);
    const lean = rng.range(-.09,.1);
    const origin = root.clone().add(new T.Vector3(dx*reach,-drop,dz*reach));
    const base = pos.length/3;
    function vertex(x,y,z,u,v,sway) {
      pos.push(x,y,z);
      colors.push(color.r,color.g,color.b);
      uv.push(u,v);
      wind.push(bend + .032*sway,phase,-Math.min(1,sway/.75),0);
    }
    function connect(start,n) {
      for (let j=0;j<n;j++) {
        const b = start+j, a = b-n-1;
        index.push(a,a+1,b, b,a+1,b+1);
      }
    }
    // Pendulous pedicel, widening into the fruit at the calyx.
    for (let k=0;k<=stemRows;k++) {
      const t = k/stemRows;
      const radius = (pod ? .0022 : .0027)*(1.08-.38*t+1.45*t**10);
      const offset = reach*t*(1.55-.55*t);
      const start = pos.length/3;
      for (let j=0;j<=stemSides;j++) {
        const a = tau*j/stemSides;
        color.copy(stem).multiplyScalar(.75+.24*t+.08*Math.cos(a*2));
        vertex(root.x+dx*offset+radius*Math.cos(a), root.y-(drop+.003)*t,
          root.z+dz*offset+radius*Math.sin(a),j/stemSides,t,.75*t);
      }
      seams.push(start,start+stemSides);
      if (k) connect(start,stemSides);
    }
    const pole = pos.length/3;
    color.copy(stem);
    vertex(origin.x,origin.y,origin.z,.5,0,.75);
    for (let k=1;k<rows;k++) {
      const t = .5-.5*Math.cos(Math.PI*k/rows);
      const start = pos.length/3;
      const bow = curve*Math.sin(Math.PI*t)+lean*length*t;
      const shoulder = Math.pow(4*t*(1-t),.49)*(1.22-.50*t);
      const ridge = Math.pow(Math.sin(Math.PI*t),.22)*(1.07-.24*t);
      for (let j=0;j<=sides;j++) {
        const u = j/sides, a = u*tau+twist*t;
        const cs = Math.cos(a), sn = Math.sin(a);
        let x,z;
        if (pod) {
          // Three primary angular ridges and slight swelling over each seed.
          const rib = Math.cos(3*a);
          const seed = Math.sin(22*Math.PI*t+twist);
          const r = size*.53*ridge*(1+.17*rib+.035*seed);
          x = r*cs;
          z = r*sn;
          color.copy(green).lerp(ripe,.28+.43*maturity+.18*t)
            .multiplyScalar(.94+.17*rib+.045*seed);
        } else {
          // Full shoulders, a flattened cheek and a hooked, off-axis beak.
          x = size*(.49*shoulder*cs + .19*t**3 - .06*Math.sin(Math.PI*t));
          z = size*.414*shoulder*sn*(1+.09*cs);
          color.copy(green).lerp(ripe,Math.min(1,.17+.76*maturity+.22*t))
            .lerp(blush,.7*maturity*Math.max(0,cs)*(1-t)**2)
            .multiplyScalar(.84+.15*Math.sin(Math.PI*t)+.04*Math.cos(3*a));
        }
        vertex(origin.x+ux*(x+bow)-uz*z,origin.y-length*t,origin.z+uz*(x+bow)+ux*z,
          u,t,.75+.25*t);
      }
      seams.push(start,start+sides);
      if (k===1) for(let j=0;j<sides;j++) index.push(pole,start+j+1,start+j);
      else connect(start,sides);
    }
    const tip = pos.length/3;
    const end = lean*length+(pod?0:.19*size);
    color.copy(stem).multiplyScalar(.58);
    vertex(origin.x+ux*end,origin.y-length,origin.z+uz*end,.5,1,1);
    for(let j=tip-sides-1;j<tip-1;j++) index.push(j,j+1,tip);
    const shift=place(pos,pole,root);
    origin.add(shift);
    // Blend the move into the pedicel, pinning its first ring to the twig.
    for (let k=1;k<=stemRows;k++) for (let j=0;j<=stemSides;j++) {
      const offset=3*(base+k*(stemSides+1)+j);
      pos[offset]+=shift.x*k/stemRows;
      pos[offset+2]+=shift.z*k/stemRows;
    }
    targets.push({center:origin.clone().add(new T.Vector3(ux*curve,-.46*length,uz*curve)),
      length,base,node});
  }
  for(const [name,data,n] of [['position',pos,3],['color',colors,3],['wind',wind,4],['uv',uv,2]])
    geometry.setAttribute(name,new T.Float32BufferAttribute(data,n));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  const normals = geometry.attributes.normal, a = new T.Vector3(), b = new T.Vector3();
  for(let i=0;i<seams.length;i+=2) {
    const j = seams[i], k = seams[i+1];
    a.fromBufferAttribute(normals,j).add(b.fromBufferAttribute(normals,k)).normalize();
    normals.setXYZ(j,a.x,a.y,a.z);
    normals.setXYZ(k,a.x,a.y,a.z);
  }
  geometry.computeBoundingSphere();
  return {geometry,count,tris,targets};
}

// Find a line of sight through the sprays without hiding foliage. Sample
// the outermost fruit in each sector, then penalize nearby intervening cards.
export function fruitView(lod, sun, camera) {
  if (!lod?.fruitTargets?.length) return null;
  const sectors = new Map();
  for (const {center,length,palm} of lod.fruitTargets) {
    const originX=palm?.x ?? 0, originZ=palm?.z ?? 0;
    const angle = Math.atan2(center.z-originZ,center.x-originX);
    const sector = Math.floor(angle*22/Math.PI);
    const radius = Math.hypot(center.x-originX,center.z-originZ);
    if (!sectors.has(sector) || sectors.get(sector).radius<radius)
      sectors.set(sector,{center,length,angle,radius,palm});
  }
  const leaves = lod.leaves.attributes.position;
  const stride = leaves ? leaves.count/lod.leafCount : 0;
  const indices = lod.leaves.index?.array;
  const ray = new T.Ray(), tri = new T.Triangle(), hit = new T.Vector3();
  // The approximate card radius misses narrow leaves that cover the lens.
  // Verify the central line of sight against the actual folded triangles.
  function blocked(j,distance) {
    const n=stride===9 ? 24 : 6;
    const start=j/stride*n;
    for (let i=start;i<start+n;i+=3) {
      tri.setFromAttributeAndIndices(leaves,indices[i],indices[i+1],indices[i+2]);
      if (ray.intersectTriangle(tri.a,tri.b,tri.c,false,hit) &&
          ray.origin.distanceTo(hit)<distance-camera.near) return true;
    }
    return false;
  }
  let best;
  const tan=Math.tan(T.MathUtils.degToRad(camera.fov/2));
  for (const {center,length,angle,radius,palm} of sectors.values()) {
    // Fans and fronds have a different topology from broadleaf cards.
    // Look from below the crown and out along the fruit's radial direction.
    if (palm) {
      const direction=new T.Vector3(Math.cos(angle),-.62,Math.sin(angle)).normalize();
      const score=direction.dot(sun)+radius+.8*(palm.y-center.y);
      const distance=Math.max(.25,(length+.14)*.66/tan);
      if (!best || score>best.score) best={score,center,direction,distance,palm:true};
      continue;
    }
    const distance = Math.max(camera.near*1.8,(length+Math.min(.26,length*3))*.73/tan);
    const nearby = [];
    if (stride) for (let j=0;j<leaves.count;j+=stride) {
      const x = (leaves.getX(j)+leaves.getX(j+2))*.5-center.x;
      const y = (leaves.getY(j)+leaves.getY(j+2))*.5-center.y;
      const z = (leaves.getZ(j)+leaves.getZ(j+2))*.5-center.z;
      if (x*x+y*y+z*z>9) continue;
      const width = Math.hypot(leaves.getX(j)-leaves.getX(j+1),leaves.getY(j)-leaves.getY(j+1),leaves.getZ(j)-leaves.getZ(j+1));
      nearby.push({x,y,z,r:width*.39,j});
    }
    let shade = 0;
    for (const {x,y,z,r} of nearby) {
      const depth = x*sun.x+y*sun.y+z*sun.z;
      if (depth<=0) continue;
      const offset = Math.sqrt(Math.max(0,x*x+y*y+z*z-depth*depth));
      shade += Math.max(0,1-offset/(r+.08));
    }
    for (const a of [angle,angle-.72,angle+.72]) {
      const direction = new T.Vector3(Math.cos(a),-.085,Math.sin(a)).normalize();
      let score = 1.4*direction.dot(sun)+.08*radius+length-.55*shade;
      ray.set(center,direction);
      for (const {x,y,z,r,j} of nearby) {
        const depth = x*direction.x+y*direction.y+z*direction.z;
        if (depth < -.08 || depth > distance+.1) continue;
        const offset = Math.sqrt(Math.max(0,x*x+y*y+z*z-depth*depth));
        if (indices && offset<r*2.2 && blocked(j,distance)) score-=6;
        score -= Math.max(0,1-offset/(r+.12));
      }
      if (!best || score>best.score) best = {score,center,direction,distance};
    }
  }
  return best;
}
