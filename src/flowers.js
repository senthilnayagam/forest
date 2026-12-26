// Three-dimensional flowers on exposed shoots, in metres.
import * as T from 'three';
import { hashSeed, makeRng } from './rng.js';
import { patchWind } from './wind.js';

export const springFlowers = {
  mango:'#f3da99', moringa:'#fff8dd', guava:'#fffef0', coffee:'#ffffff',
  litchi:'#eedfb4', jamun:'#fff4c4', tamarind:'#f7dc91', neem:'#fff9da',
};

// Flower radius, reach of inflorescence, number of sites and petal proportions.
const profiles = {
  mango:      {r:.005, reach:.30, n:42, width:.23, panicle:true, paired:true, stem:0xad6439},
  moringa:    {r:.014, reach:.25, n:17, width:.33, panicle:true, droop:.54},
  neem:       {r:.006, reach:.19, n:24, width:.20, panicle:true},
  litchi:     {r:.005, reach:.26, n:34, width:.19, panicle:true, paired:true, brush:7, petals:0},
  jamun:      {r:.009, reach:.16, n:10, width:.29, petals:4, brush:20},
  coffee:     {r:.014, reach:.095,n:7,  width:.20, twist:.34},
  guava:      {r:.024, reach:.13, n:3,  width:.48, brush:42},
  tamarind:   {r:.016, reach:.18, n:9,  width:.39, petals:3, droop:.58, streak:true},
  cherry:     {r:.019, reach:.15, n:6,  width:.43, brush:13, notch:.12, stem:0x79452e},
  gulmohar:   {r:.056, reach:.26, n:5,  width:.41, brush:9, streak:true},
  frangipani: {r:.043, reach:.23, n:6,  width:.38, twist:.92},
  amaltas:    {r:.024, reach:.48, n:16, width:.35, droop:1.3, brush:6},
  kadam:      {r:.027, reach:.13, n:2, petals:0, globe:true, brush:70},
  babool:     {r:.009, reach:.12, n:6, petals:0, globe:true, brush:38},
  raintree:   {r:.024, reach:.14, n:3, petals:0, brush:54, plume:true},
  semal:      {r:.059, reach:.20, n:3, width:.42, brush:32, cup:.22},
  palash:     {r:.034, reach:.23, n:7, width:.32, petals:3, cup:.48, twist:.35},
  pungam:     {r:.011, reach:.16, n:10, width:.42, petals:3, droop:.53, cup:.25},
  copperpod:  {r:.018, reach:.29, n:14, width:.39, streak:true},
  jacaranda:  {r:.021, reach:.22, n:10, width:.4, cup:.63, droop:.48},
  saraca:     {r:.013, reach:.14, n:13, width:.38, petals:4, brush:8},
  rhododendron:{r:.032, reach:.19, n:6, width:.46, cup:.42, brush:10, streak:true},
  bougainvillea:{r:.026, reach:.15, n:4, width:.57, petals:3, cup:.25, bracts:true},
  oleander:   {r:.023, reach:.15, n:5, width:.34, twist:.54},
  lantana:    {r:.006, reach:.09, n:14, width:.45, petals:4, cup:.41, panicle:true},
  hibiscus:   {r:.062, reach:.12, n:1,  column:true},
  jasmine:    {r:.016, reach:.10, n:4,  width:.31, petals:8, twist:.48, double:true},
};

export const hasFlowerModel = name => Object.hasOwn(profiles,name);

export function flowerColor(p,season,override) {
  const bloom = p.leaf.flowers || p.leaf.blossom || springFlowers[p.name];
  const natural = season==='spring' || (season==='summer' && !!p.leaf.flowers);
  return (override ?? natural) ? bloom || null : null;
}

export function flowerMaterial(treeH) {
  return patchWind(new T.MeshStandardMaterial({
    vertexColors:true, side:T.DoubleSide, roughness:.67, envMapIntensity:.55,
  }),{treeH});
}

const V = T.Vector3, C = T.Color, TAU = Math.PI*2;
const up = new V(0,1,0), right = new V(1,0,0);
function basis(axis) {
  const x = new V().crossVectors(Math.abs(axis.y)>.92 ? right : up,axis).normalize();
  return [x,new V().crossVectors(axis,x)];
}
function radial([x,y],angle) {
  return x.clone().multiplyScalar(Math.cos(angle)).addScaledVector(y,Math.sin(angle));
}

// Sample the same curved cards used by the renderer. The midpoint of the
// lower edge and its bend/phase are the twig attachment, including in wind.
function sites(lod,limit) {
  const {position,wind} = lod.leaves.attributes;
  const stride = position?.count/lod.leafCount;
  if (stride!==4 && stride!==9) return [];
  const sectors = new Map();
  for(let j=0;j<position.count;j+=stride) {
    const root = new V().fromBufferAttribute(position,j).lerp(new V().fromBufferAttribute(position,j+1),.5);
    const sector = Math.floor((Math.atan2(root.z,root.x)+Math.PI)*limit/TAU);
    const score = Math.hypot(root.x,root.z)+.18*root.y;
    if (score <= (sectors.get(sector)?.score ?? -Infinity)) continue;
    sectors.set(sector,{root,score,bend:wind.getX(j),phase:wind.getY(j),j});
  }
  return [...sectors.values()];
}

// Group consecutive triangles (usually the same twig, fruit or leaf card)
// to reject distant surfaces before doing a sphere/triangle distance test.
function flowerClearance(lod) {
  const blocks=[], tri=new T.Triangle(), nearest=new V(), bounds=new T.Box3();
  for (const geometry of [lod.leaves,lod.branches,lod.fruit]) {
    const pos=geometry?.attributes.position;
    if (!pos) continue;
    const index=geometry.index?.array, n=index?.length ?? pos.count;
    for(let start=0;start<n;start+=72) {
      const end=Math.min(start+72,n);
      const box=new T.Box3();
      for(let i=start;i<end;i++) box.expandByPoint(nearest.fromBufferAttribute(pos,index ? index[i] : i));
      blocks.push({start,end,box,index,pos});
    }
  }
  const blooms=[], stems=[], line=new T.Line3();
  function near(origin,reach) {
    bounds.setFromCenterAndSize(origin,new V().setScalar(2*reach));
    const nearby=blocks.filter(b=>bounds.intersectsBox(b.box));
    return (point,radius,sightline=false)=>{
      const rr=radius*radius;
      if (!sightline) for(const b of blooms) if(b.center.distanceToSquared(point)<(radius+b.radius)**2) return false;
      if (!sightline) for (const stem of stems) {
        stem.closestPointToPoint(point,true,nearest);
        if(nearest.distanceToSquared(point)<(radius+.003)**2) return false;
      }
      for(const {start,end,box,index,pos} of nearby) {
        box.clampPoint(point,nearest);
        if(nearest.distanceToSquared(point)>=rr) continue;
        for(let i=start;i<end;i+=3) {
          if(index) tri.setFromAttributeAndIndices(pos,index[i],index[i+1],index[i+2]);
          else tri.setFromAttributeAndIndices(pos,i,i+1,i+2);
          tri.closestPointToPoint(point,nearest);
          if(nearest.distanceToSquared(point)<rr) return false;
        }
      }
      return true;
    };
  }
  function freeStem(a,b) {
    line.set(a,b);
    return blooms.every(ball=>line.closestPointToPoint(ball.center,true,nearest)
      .distanceToSquared(ball.center)>(ball.radius+.003)**2);
  }
  return {near,freeStem,blooms,stems};
}

export function addFlowers(lod,p,seed,budget=100000) {
  const f = profiles[p.name];
  if (!f || !p.leaf.blossom || !lod.leafCount || p.leaf.flowerAmount===0) return;
  const list = sites(lod,32);
  if (!list.length) return;
  const pos=[],col=[],wind=[],uv=[],idx=[],targets=[];
  const {near,freeStem,blooms,stems} = flowerClearance(lod);
  const tint = new C(p.leaf.blossom), leaf = new C(f.stem ?? 0x83a337);
  const pollen = new C(0xffb020), ivory = new C(0xfff6db);
  const throat = new C(({hibiscus:0x770d29, cherry:0xdd6382, gulmohar:0xff9b16,
    frangipani:0xffc119, tamarind:0xa82427, amaltas:0xed8904})[p.name] ?? 0xf6c356);
  let bend, phase, rng;
  function vertex(v,c,u=0,t=0) {
    pos.push(v.x,v.y,v.z);
    col.push(c.r,c.g,c.b);
    wind.push(bend,phase,0,0);
    uv.push(u,t);
    return pos.length/3-1;
  }
  function tube(a,b,r,s,c,n=5) {
    const frame=basis(b.clone().sub(a).normalize());
    const first=pos.length/3;
    for(let k=0;k<n;k++) {
      const d=radial(frame,TAU*k/n);
      vertex(a.clone().addScaledVector(d,r),c);
      vertex(b.clone().addScaledVector(d,s),c);
      const i=first+2*k,j=first+2*((k+1)%n);
      idx.push(i,j,i+1,j,j+1,i+1);
    }
  }
  // A bud or anther is a closed, pointed oval along its own local axis.
  function bud(base,axis,r,length,c,n=6) {
    const frame=basis(axis), start=vertex(base,leaf);
    const end=vertex(base.clone().addScaledVector(axis,length),c);
    for(let k=0;k<n;k++) {
      const v=radial(frame,k*TAU/n);
      for(const t of [.32,.7]) vertex(base.clone().addScaledVector(axis,t*length)
        .addScaledVector(v,r*(t<.5?1:.77)),t<.5?c.clone().multiplyScalar(.72):c);
      const i=start+2+2*k,j=start+2+2*((k+1)%n);
      idx.push(start,j,i, i,j,i+1, j,j+1,i+1, i+1,j+1,end);
    }
  }
  // Five disjoint angular sectors with scalloped outer rims. Every triangle
  // stays inside its convex sector, even where adjacent edges curl upward.
  function hibiscusPetals(centre,axis,frame,r,turn) {
    const rows=7, cols=21;
    for(let k=0;k<5;k++) {
      const angle=turn+TAU*k/5, size=r*rng.range(.96,1.04);
      const cup=rng.range(.12,.23);
      for(let row=0;row<=rows;row++) {
        const t=row/rows;
        for(let j=0;j<cols;j++) {
          const u=2*j/(cols-1)-1;
          const d=radial(frame,angle+u*(Math.PI/5-.006));
          const rim=1-.21*u**4+.018*Math.sin(10*u+k)+.009*Math.cos(22*u+k);
          const radius=size*(.075+t*(rim-.075));
          const depth=size*(.44*t*(1-t)+cup*t+.055*t*u+.035*t*t*Math.sin(9*u+k));
          const v=centre.clone().addScaledVector(d,radius).addScaledVector(axis,depth);
          const c=throat.clone().lerp(tint,T.MathUtils.smoothstep(t,.06,.54));
          c.multiplyScalar(.86+.12*t+.04*Math.cos(u*13));
          const i=vertex(v,c,(u+1)*.5,t);
          if(row && j) idx.push(i-cols-1,i-1,i, i-cols-1,i,i-cols);
        }
      }
    }
  }
  function flower(base,axis,r) {
    const frame=basis(axis), turn=rng.next()*TAU;
    const count=f.column ? 0 : (f.petals??5), rows=f.panicle?4:7, cols=f.panicle?5:9;
    const centre=base.clone().addScaledVector(axis,r*.10);
    bud(base,axis,r*.17,r*.23,f.bracts ? ivory : throat);
    if (f.column) hibiscusPetals(centre,axis,frame,r,turn);
    // A single convex sector per petal bounds the entire triangulation.
    // Twist the midrib inside it. A double corolla has a raised inner tier.
    for(let k=0;k<count*(f.double?2:1);k++) {
      const inner=k>=count;
      const angle=turn+TAU*(k+(inner ? .5 : 0))/count;
      const size=r*rng.range(.90,1.04)*(inner ? .59 : 1)*(p.name==='moringa' && k===0 ? 1.16 : 1);
      const face=f.streak && k===0 ? ivory : tint;
      const curl=rng.range(.08,.23);
      const sector=Math.PI/count*.976;
      for(let row=0;row<=rows;row++) {
        const t=row/rows;
        const arc=sector*Math.min(.99,f.width*2.38)*(.58+.42*Math.sin(Math.PI*t*.88));
        const turnInSector=(sector-arc)*(f.twist??.08)*(2*t-1);
        for(let j=0;j<cols;j++) {
          const u=2*j/(cols-1)-1;
          const d=radial(frame,angle+turnInSector+arc*u);
          const notch=(f.notch??0)*(1-Math.abs(u));
          const rim=1-(f.bracts ? .52*u*u : .23*u**4)-notch+.022*Math.sin(8*u+k);
          const distance=.09+t*(rim-.09);
          const fold=(.095*u*u+.024*Math.sin(9*u+k))*Math.sin(Math.PI*t);
          const depth=t*(.49+curl*t-.50*t*t)+fold+.036*u*t+(f.cup??0)*t;
          const v=centre.clone().addScaledVector(d,size*distance)
            .addScaledVector(axis,size*depth+(inner ? r*(.15+.36*t) : 0));
          const c=(f.bracts ? tint : throat).clone().lerp(face,T.MathUtils.smoothstep(t,.04,p.name==='frangipani' ? .73 : .45));
          if(f.streak && (p.name==='tamarind'||k===0) && t<.8 && j%2===0) c.lerp(new C(0xcf3025),.58);
          c.multiplyScalar(.79+.18*t+.03*Math.cos(u*9));
          const i=vertex(v,c,(u+1)*.5,t);
          if(row && j) idx.push(i-cols-1,i-1,i, i-cols-1,i,i-cols);
        }
      }
    }
    if (f.double) tube(centre,centre.clone().addScaledVector(axis,.30*r),.12*r,.08*r,ivory);
    if (f.globe) {
      const core=base.clone().addScaledVector(axis,r);
      bud(base,axis,r*.67,r*1.68,tint,10);
      for (let i=0;i<f.brush;i++) {
        const h=1-2*(i+.5)/f.brush;
        const normal=radial(frame,i*2.4).multiplyScalar(Math.sqrt(1-h*h)).addScaledVector(axis,h);
        const tip=core.clone().addScaledVector(normal,r*.91);
        tube(core,tip,r*.091,r*.063,tint,4);
        bud(tip,normal,r*.069,r*.11,pollen,4);
      }
      return;
    }
    // Start spreading filaments at the top of the receptacle. Taller
    // petal cups need a more upright brush to keep their rims clear.
    const brush=!!f.brush && count>0;
    const column=centre.clone().addScaledVector(axis,r*(f.column ? .84 : brush ? .10 : 0));
    if(f.column) tube(centre,column,r*.048,r*.032,tint);
    const filaments=f.column?26:(f.brush??(f.panicle?3:5));
    for(let k=0;k<filaments;k++) {
      const d=radial(frame,turn+k*2.4);
      const spray=f.brush ? rng.range(.16,brush ? .66-.46*(f.cup??0) : .84) : .09;
      const stalk=column.clone().addScaledVector(axis,f.column?-r*.32*k/filaments:0);
      const tip=stalk.clone().addScaledVector(d,r*(f.column ? .13 : spray))
        .addScaledVector(axis,r*(f.column ? .07 : rng.range(.27,.48)+(brush ? .38 : f.brush ? .28 : 0)));
      tube(stalk,tip,r*.014,r*.009,f.column || f.plume ? tint : ivory,3);
      bud(tip,axis,r*(f.panicle ? .105 : .033),r*.067,pollen,4);
    }
  }
  const envelope=f.column ? .118 : f.r*(f.globe ? 2.44 : 1.64)+.004;
  const offsets=[[0,0,0],[.06,.04,0],[.04,.13,0],[.09,.02,.11],[.09,.02,-.11],[.14,.06,0],[.08,.21,0]];
  // Distribute shoots around the crown even when the budget runs out.
  list.sort((a,b)=>((Math.atan2(a.root.z,a.root.x)+Math.PI)*8%TAU)-
                   ((Math.atan2(b.root.z,b.root.x)+Math.PI)*8%TAU));
  for(const site of list) {
    const mark=[pos.length,idx.length,stems.length,blooms.length];
    ({bend,phase}=site);
    rng=makeRng(hashSeed(p.name,seed,site.j,'blossom'));
    const origin=site.root;
    const out=new V(origin.x,.01,origin.z).normalize();
    const across=new V().crossVectors(up,out).normalize();
    const reach=f.reach*rng.range(.90,1.12);
    const root=origin.clone().addScaledVector(out,Math.min(p.leaf.size*1.25,.19));
    const tip=root.clone().addScaledVector(out,reach*(f.droop>1 ? .38 : 1))
      .addScaledVector(up,reach*(.38-(f.droop??0))).addScaledVector(across,reach*rng.signed()*.18);
    const clear=near(origin,1+reach*2+envelope);
    // Reorient the entire shoot when its terminal flowers would be buried.
    const open=offsets.map(([x,y,z])=>tip.clone().addScaledVector(out,x)
      .addScaledVector(up,y).addScaledVector(across,z)).find(v=>clear(v,envelope));
    if(!open) continue;
    tip.copy(open);
    const mid=root.clone().lerp(tip,.48).addScaledVector(up,reach*.12);
    const stemR=Math.min(.0028,reach*.013);
    if(!freeStem(origin,root)||!freeStem(root,mid)||!freeStem(mid,tip)) continue;
    tube(origin,root,stemR*1.3,stemR,leaf);
    tube(root,mid,stemR,stemR*.82,leaf);
    tube(mid,tip,stemR*.82,stemR*.32,leaf);
    const shaft=[new T.Line3(origin,root),new T.Line3(root,mid),new T.Line3(mid,tip)];
    const openFlowers=[];
    let count=0;
    for(let k=0;k<f.n;k++) {
      const t=f.n===1 ? 1 : .14+.86*(k+1)/f.n;
      const branch=t<.48 ? root.clone().lerp(mid,t/.48) : mid.clone().lerp(tip,(t-.48)/.52);
      const spread=f.panicle ? Math.max(2.1*f.r,(.31-.17*t)*reach) : f.n===1 ? 0 : f.r*2.35;
      const r=f.r*rng.range(.85,1.12);
      for(let attempt=0;attempt<6;attempt++) {
        const a=k*2.4+attempt*1.08;
        const dir=out.clone().multiplyScalar(.68).addScaledVector(across,Math.cos(a))
          .addScaledVector(up,Math.sin(a)-.25*(f.droop??0)).normalize();
        const base=branch.clone().addScaledVector(dir,spread*(1+attempt*.11));
        if (!clear(base,envelope)||!freeStem(branch,base)) continue;
        if (spread && shaft.some(s=>s.closestPointToPoint(base,true,new V()).distanceTo(base)<1.34*r)) continue;
        if(spread) {
          tube(branch,base,stemR*.46,Math.min(stemR*.32,f.r*.09),leaf,4);
          stems.push(new T.Line3(branch,base));
        }
        const axis=dir.lerp(out,f.column ? .93 : .28).addScaledVector(up,rng.range(-.1,.32)).normalize();
        if(count && (k%6===0 || (f.panicle && t>.91))) bud(base,axis,r*.35,r*.97,tint);
        else {
          flower(base,axis,r);
          openFlowers.push({base,axis});
        }
        blooms.push({center:base,radius:envelope});
        count++;
        if(f.paired && t<.86) {
          const fork=branch.clone().lerp(base,.55);
          const side=axis.clone().addScaledVector(across,k%2 ? 1 : -1).normalize();
          const other=fork.clone().addScaledVector(side,r*3.5);
          if(clear(other,envelope) && freeStem(fork,other)) {
            tube(fork,other,r*.1,r*.065,leaf,4);
            flower(other,side,r*.88);
            stems.push(new T.Line3(fork,other));
            blooms.push({center:other,radius:envelope});
          }
        }
        break;
      }
    }
    if (!count || idx.length>budget*3) {
      // Never trim through a petal or keep an empty stalk.
      const over=idx.length>budget*3;
      pos.length=col.length=mark[0]; wind.length=mark[0]/3*4; uv.length=mark[0]/3*2;
      idx.length=mark[1]; stems.length=mark[2]; blooms.length=mark[3];
      if(over) break;
      continue;
    }
    stems.push(...shaft);
    // Prefer an open, outward-facing bloom with a clear path to the lens.
    let best;
    for (const {base,axis} of openFlowers) {
      const direction=out.clone().lerp(axis,.44).addScaledVector(up,.19).normalize();
      const center=base.clone().addScaledVector(axis,f.r*(f.globe ? 1 : .25));
      const score=axis.dot(direction)+base.distanceTo(origin);
      if(best && best.score>=score) continue;
      const probe=center.clone();
      let visible=true;
      for(let i=1;i<=6;i++) {
        probe.addScaledVector(direction,Math.max(.022,f.r*1.15));
        if(!clear(probe,Math.max(.013,f.r*.54),true)) {visible=false;break;}
      }
      if (!visible && best) continue;
      best={score:visible ? score : -10,center,direction,root:origin};
    }
    targets.push(best);
  }
  if (!targets.length || idx.length/3>budget) return;
  const geometry=new T.BufferGeometry();
  for(const [name,data,n] of [['position',pos,3],['color',col,3],['uv',uv,2],['wind',wind,4]])
    geometry.setAttribute(name,new T.Float32BufferAttribute(data,n));
  geometry.setIndex(idx);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  // Keep whole-tree gust response, with a small allowance for independent
  // flutter. Otherwise the wind shader can move nearby cards through petals.
  for (const part of [lod.branches,lod.leaves,lod.fruit,geometry]) {
    const w=part?.attributes.wind;
    if (!w) continue;
    for (let i=0;i<w.count;i++) {
      w.setX(i,Math.min(w.getX(i),.002));
      if (w.getZ(i)>0) w.setZ(i,w.getZ(i)*.025);
    }
  }
  lod.flowerBounds=blooms;
  lod.flowers=geometry;
  lod.flowerTargets=targets;
  lod.tris+=idx.length/3;
}

export function flowerView(lod,p,sun,camera) {
  if(!lod?.flowerTargets?.length) return null;
  const f=profiles[p.name];
  const span=Math.max(f.r*3.9,Math.min(f.r*11,f.reach*.48));
  const distance=Math.max(camera.near*1.8,.65*span/Math.tan(T.MathUtils.degToRad(camera.fov/2)));
  let best;
  for (const {center,direction,score:visibility} of lod.flowerTargets) {
    const score=visibility+direction.dot(sun)*2 + .25*center.length();
    if (!best || score>best.score) best={score,center,direction,distance};
  }
  return best;
}
