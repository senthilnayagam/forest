import { Vector3 } from 'three';
import { attachmentCounts } from './mesher.js';

// Dry timber benchmarks and visual estimates, see TREE_PHYSICS.md.
// Entries are density (kg/m³) and elastic modulus (GPa).
const materials = {
  mango:[675,11.53], teak:[655,12.28], maple:[705,12.62], oak:[675,10.60],
  pine:[550,10.08], spruce:[405,9.70], birch:[640,13.96], eucalyptus:[820,18.76], beech:[710,14.31],
  // Approximate mechanical groups for species without measured local data.
  bamboo:[680,18], neem:[730,11], banyan:[510,7], raintree:[600,8.5], gulmohar:[570,8],
  kapok:[350,5], semal:[410,6], jackfruit:[620,10], tamarind:[810,13], jamun:[800,12],
  deodar:[540,9], chir:[560,10], poplar:[430,8], willow:[450,7], acacia:[780,12],
  coconut:[560,9], date:[520,8], palmyra:[620,10], areca:[490,7], palm:[530,8],
  cypress:[510,9], cherry:[590,10], olive:[850,12], ficus:[510,7], peepal:[510,7],
  sal:[850,14], ashoka:[600,9], arjuna:[730,11], curry:[660,9], sandalwood:[850,13],
  amla:[720,10], moringa:[340,4], bael:[750,11], kadam:[440,7], palash:[570,8],
  amaltas:[780,12], babool:[820,13], khejri:[800,12], mahua:[780,12], shisham:[790,13],
  casuarina:[850,14], jacaranda:[540,8], frangipani:[400,5], guava:[750,11], litchi:[750,11],
  cashew:[530,8], saraca:[700,10], rhododendron:[660,9], hoak:[720,11], rubber:[610,9],
  tea:[670,9], coffee:[690,10], mangrove:[840,13], pungam:[690,10], badam:[590,9],
  copperpod:[610,9],
  banana:[780,.8], papaya:[650,1.2], fern:[500,.6],
};
export const physicsControls = {
  gravity: ['Gravity (m/s²)', 0, 20, .01, 9.81],
  density: ['Wood density (kg/m³)', 200, 1200, 5, 650],
  stiffness: ['Stiffness (GPa)', .5, 25, .01, 8],
  leafMass: ['Leaf weight ×', 0, 5, .1, 1],
  fruitMass: ['Fruit weight ×', 0, 5, .1, 1],
  reinforcement: ['Growth reinforcement (%)', 0, 100, 1, 70],
  rain: ['Rain saturation (%)', 0, 100, 1, 0],
};
// Approximate kilograms per visible fruit, pod or bunch member.
const fruitKg = {mango:.3,jackfruit:6,coconut:1.4,palmyra:1,banana:.12,papaya:.8,
  guava:.16,bael:.45,jamun:.008,neem:.002,banyan:.003,date:.012,amla:.025};

export function physicsOptions(input = {}, species) {
  const [density,stiffness] = materials[species] ?? [];
  const defaults = {density,stiffness};
  const out = {enabled:input?.enabled===true};
  for (const [key,[,min,max,,fallback]] of Object.entries(physicsControls)) {
    const v = input?.[key];
    out[key] = Number.isFinite(v) ? Math.min(max,Math.max(min,v)) : (defaults[key] ?? fallback);
  }
  return out;
}

export function poseTree(sk,p,{seed,season='summer'}={},options=p.physics) {
  const config = physicsOptions(options,p.name);
  if (!config.enabled || !config.gravity) return sk;
  const {leaves,fruit} = attachmentCounts(sk,p,seed,season);
  // The density multiplier is already included in the full-detail spray count.
  const spray = p.leaf.size ** 2 * (sk.palm ? .18 : .35) * config.leafMass * (1+config.rain/100);
  const unit = (fruitKg[p.name] ?? Math.min(.25, 350*(p.fruit?.size ?? 0)**3)) * config.fruitMass;
  const load = new Float64Array(sk.count);
  for (let i=0;i<sk.count;i++) load[i] = leaves[i]*spray + fruit[i]*unit;
  // Secondary thickening is restricted to woody axes.
  if (p.form) config.reinforcement = 0;
  return bendSkeleton(sk,load,config);
}

// Small-angle cantilever integration. Each node ends a beam with its own
// distributed wood weight plus a distal force and moment from its children.
export function bendSkeleton(sk,load,{gravity,density,stiffness,reinforcement=0}) {
  const {parent,pos,radius,count} = sk;
  const n = sk.rootStart ?? count;
  // Treat paths to ground-reaching prop roots as rigid scaffolding. Hanging
  // roots never provide support. Free branches still flex beyond each fork.
  const supported = new Uint8Array(count);
  for (let i=count-1;i>=n;i--) {
    if (pos[i*3+1]<=0 || supported[i]) supported[parent[i]] = 1;
  }
  for (let i=n-1;i>0;i--) if (supported[i]) supported[parent[i]] = 1;
  const mass = Float64Array.from(load);
  const mx = new Float64Array(n), mz = new Float64Array(n);
  const wood = new Float64Array(n);
  const delta = new Vector3();
  function segment(i) {
    const a = parent[i]*3, b = i*3;
    return delta.set(pos[b]-pos[a],pos[b+1]-pos[a+1],pos[b+2]-pos[a+2]);
  }
  // Moment divided by g, relative to each joint. A vertical force produces
  // torque only around the horizontal axes. The shared bamboo base is fixed.
  for (let i=n-1;i>0;i--) {
    const j = parent[i];
    const d = segment(i);
    const r = radius[i], base = sk.apical[i] ? radius[j] : r;
    wood[i] = density*Math.PI*d.length()*(r*r+r*base+base*base)/3;
    const equivalent = mass[i]+wood[i]/2;
    mx[j] += mx[i]+d.z*equivalent;
    mz[j] += mz[i]-d.x*equivalent;
    mass[j] += mass[i]+wood[i];
  }
  // Estimate long-term growth from the resting bending moment. A circular
  // section needs r³ = 4 M / (π σ). Limit each age-dependent response and
  // recompute the wood mass once, without accumulating growth across edits.
  if (reinforcement && sk.birth) {
    const grown = radius.slice();
    for (let i=n-1;i>0;i--) {
      const d = segment(i), equivalent = mass[i]+wood[i]/2;
      const moment = gravity*Math.hypot(mx[i]+d.z*equivalent,mz[i]-d.x*equivalent);
      const target = Math.cbrt(4*moment/(Math.PI*4e6));
      const age = Math.min(1,(sk.seasons-sk.birth[i])/6);
      const extra = Math.min(radius[i]*.35,Math.max(0,target-radius[i]));
      grown[i] = Math.max(grown[i],radius[i]+extra*age*reinforcement/100);
      grown[parent[i]] = Math.max(grown[parent[i]],grown[i]);
    }
    return bendSkeleton({...sk,radius:grown},load,{gravity,density,stiffness});
  }
  const posed = {...sk,pos:pos.slice(),dir:sk.dir.slice()};
  const rx = new Float64Array(n), rz = new Float64Array(n);
  const axis = new Vector3(), point = new Vector3();
  let height = pos[1], extent = Math.hypot(pos[0],pos[2]), maxDrop = 0;
  for (let i=1;i<n;i++) {
    const j = parent[i], d = segment(i), len = d.length();
    if (!len || pos[i*3+1]<0 || supported[i]) {
      height = Math.max(height,pos[i*3+1]);
      extent = Math.max(extent,Math.hypot(pos[i*3],pos[i*3+2]));
      continue;
    }
    const r = Math.max(.0001,sk.apical[i] ? (radius[i]+radius[j])/2 : radius[i]);
    const scale = gravity*len/(stiffness*1e9*Math.PI*r**4/4);
    // Integrated slope and mean slope differ for end loads and self-weight.
    const end = mass[i]/2 + wood[i]/6, avg = mass[i]/3 + wood[i]/8;
    rx[i] = rx[j]+scale*(mx[i]+d.z*end);
    rz[i] = rz[j]+scale*(mz[i]-d.x*end);
    axis.set(rx[j]+scale*(mx[i]/2+d.z*avg),0,rz[j]+scale*(mz[i]/2-d.x*avg));
    const angle = axis.length();
    // Bound rotations outside the linear regime, preserving segment length.
    if (angle) d.applyAxisAngle(axis.normalize(),angle < .05 ? angle : .05+.09*Math.tanh((angle-.05)/.09));
    point.fromArray(posed.pos,j*3).add(d);
    if (point.y < 0 && pos[i*3+1]>=0) {
      d.y = -posed.pos[j*3+1];
      const ratio = Math.sqrt(Math.max(0,len*len-d.y*d.y))/(Math.hypot(d.x,d.z)||1);
      d.x *= ratio; d.z *= ratio;
      point.fromArray(posed.pos,j*3).add(d);
    }
    point.toArray(posed.pos,i*3);
    d.normalize().toArray(posed.dir,i*3);
    height = Math.max(height,point.y);
    extent = Math.max(extent,Math.hypot(point.x,point.z));
    maxDrop = Math.max(maxDrop,pos[i*3+1]-point.y);
  }
  // Keep appended root feet fixed and follow the displacement at attachment.
  for (let i=n;i<count;i++) {
    const j = parent[i], a = j*3, b = i*3;
    const follow = Math.min(1,Math.max(0,pos[b+1]/Math.max(.001,pos[a+1])));
    for (let k=0;k<3;k++) posed.pos[b+k] += follow*(posed.pos[a+k]-pos[a+k]);
    point.fromArray(posed.pos,b).sub(delta.fromArray(posed.pos,a)).normalize().toArray(posed.dir,b);
    extent = Math.max(extent,Math.hypot(posed.pos[b],posed.pos[b+2]));
  }
  posed.height = height;
  posed.extent = extent + (sk.palm ? Math.max(0,sk.extent-Math.hypot(pos[3*n-3],pos[3*n-1])) : 0);
  posed.physics = {mass:mass[0],maxDrop};
  return posed;
}
